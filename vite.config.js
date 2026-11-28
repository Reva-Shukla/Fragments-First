import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  if (command === 'build' && process.env.VERCEL === '1') {
    const value = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL || '';
    const api = URL.parse(value);
    if (
      !api || api.protocol !== 'https:' || !/^\/api\/?$/.test(api.pathname)
      || api.username || api.password || api.search || api.hash
      || ['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)
    ) {
      throw new Error('Set VITE_API_URL to the HTTPS Render origin followed by /api.');
    }
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
  };
})
