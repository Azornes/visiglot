import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Prevent Vite from prematurely exiting when spawned by Tauri CLI or background scripts without an active TTY stdin
process.stdin.removeAllListeners('end')
const origStdinOn = process.stdin.on.bind(process.stdin)
process.stdin.on = function (event: string, ...args: unknown[]) {
  if (event === 'end') {
    return this
  }
  return Reflect.apply(origStdinOn, this, [event, ...args])
}

const DEFAULT_LOCAL_PORT = 5173
const AI_STUDIO_PORT = 3000

function parseValidPort(value: string | undefined): number | null {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 65535 ? parsed : null
}

function isAiStudioEnv(): boolean {
  return (
    process.env.DISABLE_HMR === 'true' ||
    Boolean(process.env.APP_URL) ||
    Boolean(process.env.DEFAULT_APP_PORT)
  )
}

function resolveDevPort(): number {
  const explicitVitePort = parseValidPort(process.env.VITE_PORT)
  if (explicitVitePort !== null) {
    return explicitVitePort
  }
  if (isAiStudioEnv()) {
    return parseValidPort(process.env.DEFAULT_APP_PORT) ?? AI_STUDIO_PORT
  }
  const envPort = parseValidPort(process.env.PORT)
  if (envPort !== null) {
    return envPort
  }
  return DEFAULT_LOCAL_PORT
}

const devPort = resolveDevPort()
const isHmrDisabled = process.env.DISABLE_HMR === 'true'

function resolveAppVersion(): string {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'src-tauri/tauri.conf.json'), 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown }
    if (typeof parsed.version === 'string' && parsed.version.trim().length > 0) {
      return parsed.version.trim()
    }
  } catch {
    // Fallback when src-tauri/tauri.conf.json is unavailable
  }
  return '3.1.0'
}

const appVersion = resolveAppVersion()

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __VISIGLOT_APP_VERSION__: JSON.stringify(appVersion),
  },
  server: {
    host: '0.0.0.0',
    port: devPort,
    strictPort: true,
    allowedHosts: true as const,
    hmr: !isHmrDisabled,
    warmup: {
      clientFiles: [
        './src/main.tsx',
        './src/App.tsx',
        './src/components/ocr/OcrView.tsx',
        './src/windows/GameHudWindow.tsx',
        './src/windows/QuickPopupWindow.tsx',
      ],
    },
    watch: isHmrDisabled
      ? null
      : {
          ignored: [
            '**/target/**',
            '**/src-tauri/**',
            '**/crates/**',
            '**/plugins_cache/**',
            '**/plugins/**',
            '**/models/**',
            '**/*.cact',
            '**/*.log',
            '**/*.progress.json',
          ],
        },
  },
  preview: {
    host: '0.0.0.0',
    port: devPort,
    strictPort: true,
    allowedHosts: true as const,
  },
  css: {
    transformer: 'lightningcss',
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-i18n',
              test: /[\\/]node_modules[\\/](i18next|react-i18next)[\\/]/,
              priority: 25,
            },
            {
              name: 'benchmark-data-ocr',
              test: /[\\/]src[\\/]data[\\/]measuredOcrRaw\.json/,
              priority: 20,
            },
            {
              name: 'benchmark-data-translator',
              test: /[\\/]src[\\/]data[\\/]measuredTranslatorRaw\.json/,
              priority: 20,
            },
            {
              name: 'shared-ui',
              test: /[\\/]src[\\/]shared-ui[\\/]/,
              priority: 18,
            },
            {
              name: 'locale-en',
              test: /[\\/]src[\\/]i18n[\\/]locales[\\/]en\.json/,
              priority: 17,
            },
            {
              name: 'vendor-lucide',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 15,
            },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'lucide-react',
      'i18next',
      'react-i18next',
      'clsx',
      '@tauri-apps/api/core',
      '@tauri-apps/api/event',
      '@tauri-apps/api/webviewWindow',
      '@tauri-apps/api/window',
      '@tauri-apps/plugin-dialog',
      '@tauri-apps/plugin-shell',
      '@tauri-apps/plugin-fs',
      '@tauri-apps/plugin-clipboard-manager',
      '@tauri-apps/plugin-global-shortcut',
    ],
  },
})
