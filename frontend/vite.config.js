import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'url'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@voice-pipeline': path.resolve(rootDir, '../voice_pipeline/frontend'),
      'lucide-react': path.resolve(rootDir, 'node_modules/lucide-react'),
      react: path.resolve(rootDir, 'node_modules/react'),
      'react-dom': path.resolve(rootDir, 'node_modules/react-dom'),
    },
    dedupe: ['react', 'react-dom', 'lucide-react'],
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      allow: [rootDir, path.resolve(rootDir, '../voice_pipeline')],
    },
  },
})
