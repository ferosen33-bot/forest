// Mehrspieler-Server für Crew Empire: Solara Bay.
// • liefert das fertige Spiel aus (Ordner ../dist oder STATIC_DIR)
// • WebSocket unter /mp: jeder Spieler hält ein Zustandsobjekt (Position, Aussehen, Auto, Chat …),
//   der Server führt es zusammen, schickt Änderungen an alle im selben Raum und neuen Spielern den
//   aktuellen Stand. Spiel-Logik läuft in den Clients – der Server ist bewusst ein schlankes Relais.
//
// Start:  cd server && npm install && npm start      (PORT=8080, MAX_PLAYERS=64)
import { createServer } from 'node:http';
import { readFile, stat, writeFile, rename } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = Number(process.env.PORT ?? 8080);
const MAX_PER_ROOM = Number(process.env.MAX_PLAYERS ?? 64);
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? fileURLToPath(new URL('../dist', import.meta.url)));
/** Komma-getrennte erlaubte Herkünfte (leer = alle), z. B. https://meinspiel.de */
const ORIGINS = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_MSG = 8 * 1024;
/** Admin-Schlüssel (leer = kein Admin möglich). Im Spiel: ?admin=SCHLÜSSEL oder Handy → Einstellungen */
const ADMIN_KEY = process.env.ADMIN_KEY ?? '';
/** Bewerbungen und vergebene Rollen (Polizei, Sanitäter) */
const DATA_FILE = resolve(process.env.DATA_FILE ?? fileURLToPath(new URL('./staff.json', import.meta.url)));
const MAX_STATE = 6 * 1024;
const RATE = 40; // Nachrichten pro Sekunde
const BURST = 80;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

/** @type {Map<string, Map<string, Client>>} Raumname → Spieler */
const rooms = new Map();

/**
 * @typedef {{ id: string, ws: import('ws').WebSocket, room: string, state: Record<string, unknown>,
 *   tokens: number, last: number, drops: number, alive: boolean, uid: string | null, admin: boolean }} Client
 */

const log = (...a) => console.log(new Date().toISOString(), ...a);
const playerCount = () => [...rooms.values()].reduce((n, r) => n + r.size, 0);

// ---------------------------------------------------------------- HTTP

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname.endsWith('/mp/info')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify({ crewEmpire: true, players: playerCount(), rooms: rooms.size, max: MAX_PER_ROOM }));
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  let file = normalize(join(STATIC_DIR, path));
  if (file !== STATIC_DIR && !file.startsWith(STATIC_DIR + sep)) { res.writeHead(403).end(); return; }
  try {
    let st = await stat(file).catch(() => null);
    if (st?.isDirectory()) { file = join(file, 'index.html'); st = await stat(file).catch(() => null); }
    if (!st) { file = join(STATIC_DIR, 'index.html'); st = await stat(file).catch(() => null); }
    if (!st) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Spiel nicht gebaut: im Hauptordner "npm run build" ausführen.'); return; }
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const immutable = /[.-][A-Za-z0-9_-]{8,}\.(js|css|glb|webp|png|jpg)$/.test(file);
    res.writeHead(200, {
      'content-type': type,
      'content-length': st.size,
      'cache-control': file.endsWith('.html') || file.endsWith('sw.js') ? 'no-cache' : immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    res.end(await readFile(file));
  } catch (e) {
    log('Fehler beim Ausliefern', e);
    res.writeHead(500).end();
  }
});

// ---------------------------------------------------------------- Personal (Bewerbungen, Rollen)

const JOBS = ['police', 'medic'];
const QUESTION_COUNT = 4;
/** @type {{ apps: Record<string, any>, roles: Record<string, any> }} */
let staff = { apps: {}, roles: {} };
try { const d = JSON.parse(readFileSync(DATA_FILE, 'utf8')); staff = { apps: d.apps ?? {}, roles: d.roles ?? {} }; } catch { /* neu */ }
let saving = Promise.resolve();
function saveStaff() {
  saving = saving.then(async () => {
    const tmp = DATA_FILE + '.tmp';
    await writeFile(tmp, JSON.stringify(staff));
    await rename(tmp, DATA_FILE);
  }).catch((e) => log('Speichern fehlgeschlagen', e));
}
const txt = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
const validUid = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(v);
function keyOk(k) {
  if (!ADMIN_KEY || typeof k !== 'string' || !k) return false;
  const a = Buffer.from(k), b = Buffer.from(ADMIN_KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}
let adminUid = null;
function staffMsg(c, initial = false) {
  return { t: 'staff', initial, admin: !!c.admin, adminUid, roles: staff.roles, my: c.uid ? staff.apps[c.uid] ?? null : null, apps: c.admin ? staff.apps : undefined };
}
function broadcastStaff() {
  for (const room of rooms.values()) for (const o of room.values()) if (o.uid) send(o.ws, staffMsg(o));
}
/** Steuer-Nachrichten (alles außer Zustand) */
function control(c, m) {
  const ack = (err) => { if (typeof m.n === 'number') send(c.ws, { t: 'ack', n: m.n, err: err ?? undefined }); };
  if (m.t === 'id') {
    if (!validUid(m.uid)) return;
    c.uid = m.uid;
    c.admin = keyOk(m.key);
    // geprüfte Kennung im Zustand (Clients können „u“ nicht selbst setzen)
    c.state = { ...c.state, u: c.uid };
    const room = rooms.get(c.room);
    const out = JSON.stringify({ t: 's', id: c.id, d: { u: c.uid } });
    if (room) for (const o of room.values()) if (o !== c) send(o.ws, out);
    if (c.admin) { adminUid = c.uid; log(`Admin angemeldet (${c.id})`); broadcastStaff(); }
    send(c.ws, staffMsg(c, true));
    return;
  }
  if (!c.uid) return ack('Nicht angemeldet');
  if (m.t === 'apply') {
    if (!JOBS.includes(m.job)) return ack('Ungültig');
    const answers = Array.from({ length: QUESTION_COUNT }, (_, i) => txt(Array.isArray(m.answers) ? m.answers[i] : '', 300));
    staff.apps[c.uid] = { name: txt(m.name, 20) || 'Unbekannt', job: m.job, answers, status: 'open', at: Date.now() };
    saveStaff();
    ack();
    for (const room of rooms.values()) for (const o of room.values()) if (o.admin) send(o.ws, { t: 'staffNew', name: staff.apps[c.uid].name, job: m.job });
    broadcastStaff();
    return;
  }
  if (!c.admin) return ack('Nur der Admin');
  if (m.t === 'decide') {
    const a = staff.apps[m.uid];
    if (!a) return ack('Bewerbung nicht gefunden');
    a.status = m.ok ? 'accepted' : 'rejected';
    if (m.ok) staff.roles[m.uid] = { name: a.name, job: a.job, at: Date.now() };
  } else if (m.t === 'grant') {
    if (!validUid(m.uid) || !JOBS.includes(m.job)) return ack('Ungültig');
    staff.roles[m.uid] = { name: txt(m.name, 20) || 'Unbekannt', job: m.job, at: Date.now() };
  } else if (m.t === 'revoke') {
    delete staff.roles[m.uid];
  } else return ack('Unbekannt');
  saveStaff();
  ack();
  broadcastStaff();
}

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG, perMessageDeflate: false });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.endsWith('/mp')) { socket.destroy(); return; }
  const origin = req.headers.origin;
  if (ORIGINS.length && origin && !ORIGINS.includes(origin)) { socket.destroy(); return; }
  const room = /^[a-z0-9-]{1,32}$/.test(url.searchParams.get('room') ?? '') ? url.searchParams.get('room') : 'solara';
  wss.handleUpgrade(req, socket, head, (ws) => joinRoom(ws, room));
});

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

function joinRoom(ws, roomName) {
  let room = rooms.get(roomName);
  if (!room) { room = new Map(); rooms.set(roomName, room); }
  if (room.size >= MAX_PER_ROOM) {
    send(ws, { t: 'full' });
    ws.close(1013, 'voll');
    return;
  }
  /** @type {Client} */
  const c = { id: randomBytes(6).toString('base64url'), ws, room: roomName, state: {}, tokens: BURST, last: Date.now(), drops: 0, alive: true, uid: null, admin: false };
  const peers = {};
  for (const o of room.values()) peers[o.id] = o.state;
  room.set(c.id, c);
  send(ws, { t: 'hi', id: c.id, peers });
  log(`+ ${c.id} in „${roomName}“ (${room.size} im Raum, ${playerCount()} gesamt)`);

  ws.on('pong', () => { c.alive = true; });
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    // Ratenbegrenzung (Token-Bucket)
    const now = Date.now();
    c.tokens = Math.min(BURST, c.tokens + ((now - c.last) / 1000) * RATE);
    c.last = now;
    if (c.tokens < 1) {
      if (++c.drops > 400) ws.close(1008, 'zu viele Nachrichten');
      return;
    }
    c.tokens -= 1;
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t !== 'p') { control(c, m); return; }
    if (!m.d || typeof m.d !== 'object' || Array.isArray(m.d)) return;
    const next = { ...c.state };
    const patch = {};
    for (const [k, v] of Object.entries(m.d)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype' || k === 'u') continue;
      if (v === null) delete next[k];
      else next[k] = v;
      patch[k] = v;
    }
    if (JSON.stringify(next).length > MAX_STATE) return;
    c.state = next;
    const out = JSON.stringify({ t: 's', id: c.id, d: patch });
    for (const o of room.values()) if (o !== c) send(o.ws, out);
  });
  ws.on('close', () => {
    room.delete(c.id);
    if (!room.size) rooms.delete(roomName);
    const out = JSON.stringify({ t: 'x', id: c.id });
    for (const o of room.values()) send(o.ws, out);
    log(`- ${c.id} aus „${roomName}“ (${playerCount()} gesamt)`);
  });
  ws.on('error', () => ws.terminate());
}

// tote Verbindungen aufräumen
setInterval(() => {
  for (const room of rooms.values()) {
    for (const c of room.values()) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      c.ws.ping();
    }
  }
}, 25000).unref();

server.listen(PORT, () => log(`Crew Empire Server läuft auf Port ${PORT} · Spiel aus ${STATIC_DIR} · max. ${MAX_PER_ROOM} pro Raum · ${ADMIN_KEY ? 'Admin-Schlüssel gesetzt' : 'kein ADMIN_KEY (Bewerbungen kann niemand annehmen)'}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { log('Beende …'); wss.clients.forEach((ws) => ws.close(1001)); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });
