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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    warmup: {
      clientFiles: [
        './src/main.tsx',
        './src/App.tsx',
        './src/components/ocr/OcrView.tsx',
        './src/windows/GameHudWindow.tsx',
        './src/windows/QuickPopupWindow.tsx',
      ],
    },
    watch: {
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
              name: 'benchmark-data',
              test: /[\\/]src[\\/]data[\\/]measured(Ocr|Translator)Raw\.json/,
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
