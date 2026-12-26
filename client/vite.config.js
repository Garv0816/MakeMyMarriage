import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd())
  if (
    command === 'build' &&
    (env.VITE_AUTH_EMULATOR === 'true' || env.VITE_FIREBASE_PROJECT_ID?.startsWith('demo-'))
  )
    throw new Error('Emulator builds are prohibited')
  return {
    define: {
      __LOCAL_AUTH__: JSON.stringify(
        command === 'serve' && mode !== 'production' && process.env.NODE_ENV !== 'production',
      ),
    },
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:4000' } },
  }
})
