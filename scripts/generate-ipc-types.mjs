import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const LIB_RS_PATH = path.join(ROOT, 'src-tauri', 'src', 'lib.rs');
const COMMANDS_DIR = path.join(ROOT, 'src-tauri', 'src', 'commands');
const TAURI_TS_PATH = path.join(ROOT, 'src', 'api', 'tauri.ts');
const TYPES_TS_PATH = path.join(ROOT, 'src', 'types', 'index.ts');
const OUT_FILE = path.join(ROOT, 'src', 'api', 'generated', 'ipcCommands.ts');
const CHECK_MODE = process.argv.includes('--check');

function stripRustComments(src) {
  let out = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  out = out.replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
  return out;
}

function collectRustFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectRustFiles(full, out);
    } else if (entry.name.endsWith('.rs')) {
      out.push(full);
    }
  }
  return out.sort();
}

function snakeToCamel(name) {
  return name.replace(/_([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function splitTopLevel(str, sep = ',') {
  const parts = [];
  let depthAngle = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (c === '<') depthAngle++;
    else if (c === '>') depthAngle = Math.max(0, depthAngle - 1);
    else if (c === '(') depthParen++;
    else if (c === ')') depthParen = Math.max(0, depthParen - 1);
    else if (c === '[') depthBracket++;
    else if (c === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (c === '{') depthBrace++;
    else if (c === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (
      c === sep &&
      depthAngle === 0 &&
      depthParen === 0 &&
      depthBracket === 0 &&
      depthBrace === 0
    ) {
      parts.push(str.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(str.slice(start));
  return parts;
}

function collectExportedTsTypes(typesSrc) {
  const set = new Set();
  const re = /^export\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)/gm;
  let m;
  while ((m = re.exec(typesSrc)) !== null) {
    set.add(m[1]);
  }
  return set;
}

// Explicit aliases where Rust struct names differ from TS interface names in src/types/index.ts
const RUST_TO_TS_ALIASES = new Map([
  ['PythonModelCatalogItem', 'RuntimeModelCatalogItem'],
  ['PythonModelInventoryItem', 'RuntimeModelInventoryItem'],
  ['PythonModelCacheSummary', 'RuntimeModelCacheSummary'],
  ['PythonModelOperationResult', 'RuntimeModelOperationResult'],
  ['PythonBackendJobStart', 'RuntimeBackendJobStart'],
  ['PythonBackendJobStatus', 'RuntimeBackendJobStatus'],
  ['TextHookProcess', 'HookProcessInfo'],
  ['TextHookStatus', 'HookStatus'],
]);

function isInjectedTauriType(rustType) {
  const clean = rustType.replace(/\s+/g, '');
  return (
    /(?:^|::)State</.test(clean) ||
    /(?:^|::)AppHandle(?:<|$)/.test(clean) ||
    /(?:^|::)Window(?:<|$)/.test(clean) ||
    /(?:^|::)WebviewWindow(?:<|$)/.test(clean) ||
    /(?:^|::)Webview(?:<|$)/.test(clean)
  );
}

function rustTypeToTs(rawType, exportedTsTypes, usedImports) {
  const t = rawType.trim().replace(/^&\s*(?:mut\s+)?/, '').replace(/\s+/g, ' ');
  if (!t || t === '()') return 'void';
  if (t === 'String' || t === 'str' || t === 'PathBuf' || t === 'Path') return 'string';
  if (t === 'bool') return 'boolean';
  if (/^(?:u|i)(?:8|16|32|64|128|size)$|^f(?:32|64)$/.test(t)) return 'number';
  if (t === 'serde_json::Value' || t === 'Value') return 'unknown';

  const optMatch = t.match(/^Option<([\s\S]+)>$/);
  if (optMatch) {
    return `${rustTypeToTs(optMatch[1], exportedTsTypes, usedImports)} | null`;
  }

  const vecMatch = t.match(/^Vec<([\s\S]+)>$/);
  if (vecMatch) {
    const inner = rustTypeToTs(vecMatch[1], exportedTsTypes, usedImports);
    return inner.includes('|') ? `Array<${inner}>` : `${inner}[]`;
  }

  const mapMatch = t.match(/^(?:std::collections::)?(?:HashMap|BTreeMap)<([\s\S]+)>$/);
  if (mapMatch) {
    const kv = splitTopLevel(mapMatch[1], ',');
    if (kv.length === 2) {
      return `Record<${rustTypeToTs(kv[0], exportedTsTypes, usedImports)}, ${rustTypeToTs(
        kv[1],
        exportedTsTypes,
        usedImports
      )}>`;
    }
  }

  const leaf = t.split('::').pop().trim();
  const mapped = RUST_TO_TS_ALIASES.get(leaf) || leaf;
  if (exportedTsTypes.has(mapped)) {
    usedImports.add(mapped);
    return mapped;
  }

  return 'unknown';
}

function unwrapResultReturn(rawReturn, exportedTsTypes, usedImports) {
  if (!rawReturn) return 'void';
  const trimmed = rawReturn.trim();
  const resMatch = trimmed.match(/^(?:std::result::)?Result<([\s\S]+)>$/);
  if (resMatch) {
    const parts = splitTopLevel(resMatch[1], ',');
    if (parts.length >= 1) return rustTypeToTs(parts[0], exportedTsTypes, usedImports);
  }
  return rustTypeToTs(trimmed, exportedTsTypes, usedImports);
}

function parseRegisteredHandlers(libSrc) {
  const clean = stripRustComments(libSrc);
  const startMatch = clean.match(/tauri::generate_handler!\s*\[/);
  if (!startMatch) {
    throw new Error('Could not find tauri::generate_handler![...] in src-tauri/src/lib.rs');
  }
  const openIdx = startMatch.index + startMatch[0].length;
  const closeIdx = clean.indexOf(']', openIdx);
  if (closeIdx === -1) {
    throw new Error('Unterminated tauri::generate_handler![...] block in src-tauri/src/lib.rs');
  }
  const body = clean.slice(openIdx, closeIdx);
  const entries = body
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set();
  const duplicates = [];
  const handlers = [];
  for (const fullPath of entries) {
    const name = fullPath.split('::').pop().trim();
    if (seen.has(name)) duplicates.push(name);
    seen.add(name);
    handlers.push({ name, fullPath });
  }
  if (duplicates.length > 0) {
    throw new Error(`Duplicate command(s) in generate_handler!: ${duplicates.join(', ')}`);
  }
  return handlers;
}

function parseCommandDefinitions(files, exportedTsTypes, usedImports) {
  const defs = new Map();
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const clean = stripRustComments(raw);
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');

    let idx = 0;
    while (idx < clean.length) {
      const attrIdx = clean.indexOf('#[tauri::command', idx);
      if (attrIdx === -1) break;

      const attrEnd = clean.indexOf(']', attrIdx);
      if (attrEnd === -1) break;
      const attrText = clean.slice(attrIdx, attrEnd + 1);
      const renameMatch = attrText.match(/rename_all\s*=\s*"([^"]+)"/);
      const renameAll = renameMatch ? renameMatch[1] : 'camelCase';

      const afterAttr = clean.slice(attrEnd + 1);
      const fnMatch = afterAttr.match(
        /^(?:\s*#\[[^\]]*\])*\s*pub(?:\s*\([^)]*\))?\s+(async\s+)?fn\s+([a-zA-Z0-9_]+)\s*(?:<[^>]*>)?\s*\(/
      );
      if (!fnMatch) {
        idx = attrEnd + 1;
        continue;
      }

      const isAsync = Boolean(fnMatch[1]);
      const fnName = fnMatch[2];
      const parenStart = attrEnd + 1 + fnMatch[0].length - 1;
      let depth = 0;
      let parenEnd = -1;
      for (let i = parenStart; i < clean.length; i++) {
        if (clean[i] === '(') depth++;
        else if (clean[i] === ')') {
          depth--;
          if (depth === 0) {
            parenEnd = i;
            break;
          }
        }
      }
      if (parenEnd === -1) {
        idx = attrEnd + 1;
        continue;
      }

      const paramsRaw = clean.slice(parenStart + 1, parenEnd);
      const afterParams = clean.slice(parenEnd + 1);
      const braceIdx = afterParams.indexOf('{');
      const sigTail = braceIdx === -1 ? '' : afterParams.slice(0, braceIdx);
      const retMatch = sigTail.match(/->\s*([\s\S]+?)(?:\s+where\b|$)/);
      const rawReturn = retMatch ? retMatch[1].trim() : '()';

      const args = [];
      for (const rawParam of splitTopLevel(paramsRaw, ',')) {
        const param = rawParam.trim();
        if (!param) continue;
        const colonIdx = param.indexOf(':');
        if (colonIdx === -1) continue;
        const rustName = param.slice(0, colonIdx).trim().replace(/^mut\s+/, '');
        const rustType = param.slice(colonIdx + 1).trim();
        if (isInjectedTauriType(rustType)) continue;
        const jsName = renameAll === 'snake_case' ? rustName : snakeToCamel(rustName);
        const tsType = rustTypeToTs(rustType, exportedTsTypes, usedImports);
        const optional = rustType.trim().startsWith('Option<');
        args.push({ rustName, jsName, rustType, tsType, optional });
      }

      defs.set(fnName, {
        name: fnName,
        isAsync,
        renameAll,
        args,
        returnTs: unwrapResultReturn(rawReturn, exportedTsTypes, usedImports),
        file: rel,
      });

      idx = parenEnd + 1;
    }
  }
  return defs;
}

function generateTs(handlers, defs, usedImports) {
  const sortedImports = Array.from(usedImports).sort();
  const lines = [
    '// AUTO-GENERATED by scripts/generate-ipc-types.mjs — DO NOT EDIT MANUALLY.',
    '// Run `npm run generate:ipc` after adding, removing, or renaming Tauri commands.',
    "import { invoke } from '@tauri-apps/api/core';",
  ];

  if (sortedImports.length > 0) {
    lines.push('import type {');
    for (const imp of sortedImports) {
      lines.push(`  ${imp},`);
    }
    lines.push("} from '../../types';");
  }

  lines.push('');
  lines.push(`export const IPC_COMMAND_COUNT = ${handlers.length} as const;`);
  lines.push('');
  lines.push('export interface IpcCommandMap {');

  for (const h of handlers) {
    const def = defs.get(h.name);
    if (!def) continue;
    if (def.args.length === 0) {
      lines.push(`  ${def.name}: { args: Record<string, never>; return: ${def.returnTs} };`);
    } else {
      const argFields = def.args
        .map((a) => `${a.jsName}${a.optional ? '?' : ''}: ${a.tsType}`)
        .join('; ');
      lines.push(`  ${def.name}: { args: { ${argFields} }; return: ${def.returnTs} };`);
    }
  }

  lines.push('}');
  lines.push('');
  lines.push('export type IpcCommandName = keyof IpcCommandMap;');
  lines.push("export type IpcCommandArgs<K extends IpcCommandName> = IpcCommandMap[K]['args'];");
  lines.push("export type IpcCommandReturn<K extends IpcCommandName> = IpcCommandMap[K]['return'];");
  lines.push('');
  lines.push('export const IPC_COMMAND_NAMES: readonly IpcCommandName[] = [');
  for (const h of handlers) {
    lines.push(`  '${h.name}',`);
  }
  lines.push('];');
  lines.push('');
  lines.push(
    'export async function invokeTyped<K extends IpcCommandName>(',
    '  command: K,',
    '  args?: IpcCommandArgs<K>',
    '): Promise<IpcCommandReturn<K>> {',
    '  return await invoke<IpcCommandReturn<K>>(command, args as Record<string, unknown> | undefined);',
    '}',
    ''
  );

  return lines.join('\n');
}

function skipBalanced(src, startIdx, openCh, closeCh) {
  let depth = 0;
  for (let i = startIdx; i < src.length; i++) {
    if (src[i] === openCh) depth++;
    else if (src[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function verifyTauriTsCalls(tauriSrc, handlerSet, defs) {
  const errors = [];
  const startRe = /\binvoke(?:Typed)?\s*(?=[<(])/g;
  let match;
  let callCount = 0;

  while ((match = startRe.exec(tauriSrc)) !== null) {
    // Ignore import statement
    const lineStart = tauriSrc.lastIndexOf('\n', match.index) + 1;
    if (tauriSrc.slice(lineStart, match.index).includes('import ')) continue;

    let pos = match.index + match[0].length;
    if (tauriSrc[pos] === '<') {
      const gtEnd = skipBalanced(tauriSrc, pos, '<', '>');
      if (gtEnd === -1) continue;
      pos = gtEnd + 1;
      while (pos < tauriSrc.length && /\s/.test(tauriSrc[pos])) pos++;
    }
    if (tauriSrc[pos] !== '(') continue;
    pos++;
    while (pos < tauriSrc.length && /\s/.test(tauriSrc[pos])) pos++;

    const cmdMatch = tauriSrc.slice(pos).match(/^'([a-zA-Z0-9_]+)'/);
    if (!cmdMatch) continue;

    const cmd = cmdMatch[1];
    callCount++;
    const line = tauriSrc.slice(0, match.index).split('\n').length;

    if (!handlerSet.has(cmd)) {
      errors.push(`src/api/tauri.ts:${line}: invokes unregistered command '${cmd}'`);
      continue;
    }

    const def = defs.get(cmd);
    if (!def) continue;

    let argPos = pos + cmdMatch[0].length;
    while (argPos < tauriSrc.length && /\s/.test(tauriSrc[argPos])) argPos++;
    if (tauriSrc[argPos] !== ',') continue;
    argPos++;
    while (argPos < tauriSrc.length && /\s/.test(tauriSrc[argPos])) argPos++;
    if (tauriSrc[argPos] !== '{') continue;

    const braceEnd = skipBalanced(tauriSrc, argPos, '{', '}');
    if (braceEnd === -1) continue;
    const objBody = tauriSrc.slice(argPos + 1, braceEnd);
    const props = splitTopLevel(objBody, ',');
    const allowedKeys = new Set(def.args.map((a) => a.jsName));

    for (const rawProp of props) {
      const prop = rawProp.trim();
      if (!prop || prop.startsWith('...')) continue;
      const keyMatch = prop.match(/^([a-zA-Z0-9_]+)(?:\s*:|$)/);
      if (!keyMatch) continue;
      const key = keyMatch[1];
      if (!allowedKeys.has(key)) {
        errors.push(
          `src/api/tauri.ts:${line}: command '${cmd}' passed unknown arg '${key}' (expected: ${
            Array.from(allowedKeys).join(', ') || 'none'
          })`
        );
      }
    }
  }
  return { callCount, errors };
}

function main() {
  const libSrc = fs.readFileSync(LIB_RS_PATH, 'utf8');
  const handlers = parseRegisteredHandlers(libSrc);
  const handlerSet = new Set(handlers.map((h) => h.name));

  const typesSrc = fs.readFileSync(TYPES_TS_PATH, 'utf8');
  const exportedTsTypes = collectExportedTsTypes(typesSrc);
  const usedImports = new Set();

  const rsFiles = collectRustFiles(COMMANDS_DIR);
  const defs = parseCommandDefinitions(rsFiles, exportedTsTypes, usedImports);

  const missingDefs = handlers.filter((h) => !defs.has(h.name));
  if (missingDefs.length > 0) {
    console.error(
      `❌ Missing #[tauri::command] definition(s) for: ${missingDefs.map((m) => m.fullPath).join(', ')}`
    );
    process.exit(1);
  }

  const generated = generateTs(handlers, defs, usedImports);
  const tauriSrc = fs.readFileSync(TAURI_TS_PATH, 'utf8');
  const { callCount, errors: callErrors } = verifyTauriTsCalls(tauriSrc, handlerSet, defs);

  if (CHECK_MODE) {
    const failures = [...callErrors];
    if (!fs.existsSync(OUT_FILE)) {
      failures.push('Missing src/api/generated/ipcCommands.ts — run `npm run generate:ipc`');
    } else {
      const existing = fs.readFileSync(OUT_FILE, 'utf8').replace(/\r\n/g, '\n');
      if (existing !== generated) {
        failures.push(
          'src/api/generated/ipcCommands.ts is out of sync with Rust commands — run `npm run generate:ipc`'
        );
      }
    }
    if (failures.length > 0) {
      console.error('❌ IPC contract check FAILED:');
      for (const f of failures) console.error(`   - ${f}`);
      process.exit(1);
    }
    console.log(
      `✅ IPC contract check passed (${handlers.length} Rust commands, ${callCount} invoke() calls verified, 0 drift)`
    );
    return;
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, generated, 'utf8');
  if (callErrors.length > 0) {
    console.error('⚠️ Generated IPC types, but found invoke() contract mismatches:');
    for (const e of callErrors) console.error(`   - ${e}`);
    process.exit(1);
  }
  console.log(
    `✅ Generated src/api/generated/ipcCommands.ts (${handlers.length} commands, ${usedImports.size} DTO types imported, ${callCount} invoke() calls verified)`
  );
}

main();
