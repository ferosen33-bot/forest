#!/usr/bin/env node
/**
 * Spiel für Freunde hosten – ein Befehl, funktioniert unter Windows, macOS und Linux:
 *
 *   npm run host            (Port 2567)
 *   npm run host -- 3000    (anderer Port)
 *   npm run host -- --open  (öffnet das Spiel zusätzlich im Standardbrowser; so startet es Spiel-starten.bat)
 *
 * Baut den Client, falls noch nicht gebaut (oder mit --build erzwingen), startet den Gameserver ohne Datenbank
 * (Konten und Statistiken gehen beim Beenden verloren) und zeigt die Adressen, die Mitspieler im Browser öffnen.
 * Strg+C beendet den Server.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? process.env.PORT ?? 2567);
const tsx = resolve(root, 'node_modules/tsx/dist/cli.mjs');
const vite = resolve(root, 'node_modules/vite/bin/vite.js');
const dist = resolve(root, 'apps/web/dist/index.html');

if (!existsSync(tsx) || !existsSync(vite)) {
  console.error('Abhängigkeiten fehlen. Bitte zuerst im Ordner "strike" ausführen:  npm ci --include=dev');
  process.exit(1);
}

if (args.includes('--build') || !existsSync(dist)) {
  console.log('Baue den Spiel-Client (dauert etwa eine Minute) …');
  const r = spawnSync(process.execPath, [vite, 'build'], { cwd: resolve(root, 'apps/web'), stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const env = { ...process.env, NODE_ENV: 'production', ALLOW_MEMORY_STORE: '1', PORT: String(port) };
const server = spawn(process.execPath, [tsx, 'src/index.ts'], { cwd: resolve(root, 'apps/server'), env, stdio: 'inherit' });

// Adressen für Mitspieler im selben Netzwerk
setTimeout(() => {
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
  console.log('\n================ PROJECT STRIKE läuft ================');
  console.log(`Du selbst:            http://localhost:${port}`);
  for (const ip of ips) console.log(`Freunde im Netzwerk:  http://${ip}:${port}`);
  console.log('Über das Internet: Port-Weiterleitung am Router oder einen Tunnel einrichten (siehe docs/DEPLOYMENT.md).');
  console.log('Beenden mit Strg+C. Konten und Statistiken werden nicht gespeichert.');
  console.log('======================================================\n');
  if (args.includes('--open')) openBrowser(`http://localhost:${port}`);
}, 2500);

function openBrowser(url) {
  const [cmd, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, a, { stdio: 'ignore', detached: true }).on('error', () => undefined).unref();
  } catch {
    // kein Browser-Öffner vorhanden: Adresse steht oben
  }
}

server.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.kill(sig));
