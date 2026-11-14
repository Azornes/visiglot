import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type PluginOption } from 'vite'

const preventStdinClosePlugin = (): PluginOption => ({
  name: 'prevent-stdin-close',
  configureServer() {
    process.stdin.resume()
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [preventStdinClosePlugin(), react(), tailwindcss()],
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
