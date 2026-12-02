import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En desarrollo el portal llama al API Gateway local (npm run dev en la raíz).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080' } },
});
