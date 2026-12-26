import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './client',
  testMatch: 'health.spec.js',
  use: { baseURL: 'http://localhost:5173', channel: process.env.BROWSER_CHANNEL || 'msedge' },
  webServer: {
    command: 'npm run dev:http',
    url: 'http://localhost:5173/api/v1/health',
    timeout: 30000,
    env: { PORT: '4000', CLIENT_ORIGIN: 'http://localhost:5173', VITE_API_BASE_URL: '/api/v1' },
  },
})
