import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Im Entwicklungsmodus leitet Vite REST- und Matchmaking-Aufrufe an den Gameserver weiter (Standard: Port 2567).
const target = process.env.STRIKE_SERVER ?? 'http://127.0.0.1:2567';

const SEARCH_META =
  '<meta name="claude:search" content="Taktischer Browser-Shooter in 3D aus der Ich-Perspektive. Man trainiert in einer Trainingsarena, spielt 5v5-Bombenrunden gegen gekennzeichnete Bots flieht im Koop-Modus Zombie Escape vor einer Horde, raubt in der Sperrstunde bei Stromausfall eine Stadt aus oder verteidigt in Letzte Schicht eine sinkende Bohrinsel mit wählbaren Verbesserungen. Über „Mit Freunden“ hostet einer ein Spiel und andere treten bei. Dunkle Menüs, prozedurale Maps, Kaufmenü und HUD wie in taktischen Team-Shootern." />';

export default defineConfig(({ mode }) => ({
  // Offline-Build: relative Pfade, damit die Seite unter beliebigem Pfad (z. B. als statische Datei) läuft
  base: mode === 'offline' ? './' : '/',
  plugins: [
    react(),
    {
      // Offline-Fassung: Der Ablageort nimmt höchstens 512 Dateien an. Alle unterstützten Browser (WebGL 2) laden .woff2,
      // die älteren .woff-Dateien derselben Schriften entfallen.
      name: 'strike-offline-fonts',
      enforce: 'pre',
      transform: (css: string, id: string) => (mode === 'offline' && id.includes('@fontsource') ? css.replace(/,\s*url\([^)]*\.woff\) format\('woff'\)/g, '') : null),
    },
    {
      name: 'strike-offline-meta',
      transformIndexHtml: (html: string) => (mode === 'offline' ? html.replace('</title>', '</title>\n    ' + SEARCH_META) : html),
    },
  ],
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
    // Nur für den Server: Er übersetzt damit gemeldete Fehlerstellen (server/errors.ts) und liefert die Dateien nicht aus
    sourcemap: mode !== 'offline' && 'hidden',
    outDir: mode === 'offline' ? 'dist-offline' : 'dist',
    // Offline: kleine Waffensymbole und die Schrift der Anzeigen einbetten (spart Dateien, siehe oben)
    assetsInlineLimit: mode === 'offline' ? 10240 : 4096,
    chunkSizeWarningLimit: 2500,
    // Lizenztexte der eingebauten Bibliotheken (MIT, ISC, Zlib verlangen, dass sie mitgeliefert werden); verlinkt in den Credits
    license: { fileName: 'assets/bibliotheken.txt' },
  },
}));
