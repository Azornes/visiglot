export interface DroppedPluginDescriptor {
  fileName: string;
  localPath?: string;
  readText: () => Promise<string>;
  readBytes?: () => Promise<number[] | undefined>;
}

export interface PluginDropProcessDeps {
  applyConfigJsonText: (fileName: string, text: string, errors: string[]) => number;
  installPluginFile: (
    fileName: string,
    fileBytes?: number[],
    localPath?: string
  ) => Promise<{ file_name: string; destination_path: string }>;
  unsupportedExtensionError: (fileName: string) => string;
  logInfo: (msg: string) => void;
  logError: (msg: string, details: string) => void;
}

export interface PluginDropProcessResult {
  installedNames: string[];
  importedConfigsCount: number;
  errors: string[];
}

/**
 * Processes dropped or selected plugin files (.json config backups, .dll native plugins, .js extensions)
 * through a single shared pipeline regardless of browser File or Tauri path source.
 */
export async function processPluginDropEntries(
  entries: readonly DroppedPluginDescriptor[],
  deps: PluginDropProcessDeps
): Promise<PluginDropProcessResult> {
  const installedNames: string[] = [];
  let importedConfigsCount = 0;
  const errors: string[] = [];

  for (const entry of entries) {
    const lowerName = entry.fileName.toLowerCase();

    if (lowerName.endsWith('.json')) {
      try {
        const text = await entry.readText();
        importedConfigsCount += deps.applyConfigJsonText(entry.fileName, text, errors);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${entry.fileName}: ${msg}`);
      }
      continue;
    }

    if (lowerName.endsWith('.dll') || lowerName.endsWith('.js')) {
      try {
        const fileBytes = entry.readBytes ? await entry.readBytes() : undefined;
        const res = await deps.installPluginFile(entry.fileName, fileBytes, entry.localPath);
        installedNames.push(res.file_name);
        deps.logInfo(`Installed plugin: ${res.file_name} -> ${res.destination_path}`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${entry.fileName}: ${msg}`);
        deps.logError(`Plugin installation failed: ${entry.fileName}`, msg);
      }
    } else {
      errors.push(deps.unsupportedExtensionError(entry.fileName));
    }
  }

  return { installedNames, importedConfigsCount, errors };
}
