import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Im Entwicklungsmodus leitet Vite REST- und Matchmaking-Aufrufe an den Gameserver weiter (Standard: Port 2567).
const target = process.env.STRIKE_SERVER ?? 'http://127.0.0.1:2567';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target, changeOrigin: false },
      // Colyseus (Matchmaking per HTTP + Raum-WebSockets) läuft im Dev-Modus unter /colyseus
      '/colyseus': { target, changeOrigin: false, ws: true, rewrite: (p) => p.replace(/^\/colyseus/, '') },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 2500,
  },
});
