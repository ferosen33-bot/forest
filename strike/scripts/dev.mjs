#!/usr/bin/env node
// Startet Gameserver (Port 2567) und Vite-Dev-Server (Port 5173) gemeinsam. Strg+C beendet beide.
import { spawn } from 'node:child_process';

const procs = [
  { name: 'server', color: 36, args: ['run', 'dev', '-w', '@strike/server'] },
  { name: 'web', color: 35, args: ['run', 'dev', '-w', '@strike/web'] },
];

const children = procs.map((p) => {
  // Windows: npm.cmd lässt sich seit Node 20.12 nur noch über eine Shell starten
  const win = process.platform === 'win32';
  const c = spawn(win ? 'npm.cmd' : 'npm', p.args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, shell: win });
  const tag = `\x1b[${p.color}m[${p.name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const l of lines) out.write(tag + l + '\n');
    });
  };
  pipe(c.stdout, process.stdout);
  pipe(c.stderr, process.stderr);
  c.on('exit', (code) => {
    process.stdout.write(`${tag}beendet (Code ${code})\n`);
    shutdown(code ?? 0);
  });
  return c;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
