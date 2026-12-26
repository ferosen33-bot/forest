/** Reine Hilfen ohne Electron: Einstellungen lesen, Dateien des Spiels finden, Sicherheitsregeln der Seite */
const { createHash } = require('node:crypto');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
};
const typeOf = (file) => TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** strike.json: Steam-Nummer und Spielserver. Unsinn darin darf den Start nicht verhindern. */
function readConfig(raw) {
  let v = {};
  try {
    v = JSON.parse(raw) ?? {};
  } catch {
    /* fehlt oder kaputt: ohne Steam und ohne Server */
  }
  const id = Number(v.steamAppId);
  let server = '';
  try {
    const u = new URL(String(v.server ?? ''));
    if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) server = u.origin;
  } catch {
    /* kein Server eingetragen */
  }
  return { steamAppId: Number.isInteger(id) && id > 0 ? id : 0, server };
}

/** Datei zur Adresse app://strike/…; null = außerhalb des Spielordners */
function fileFor(root, url) {
  let p;
  try {
    p = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (p.includes('\0')) return null;
  const f = path.join(root, p === '/' ? 'index.html' : p);
  return f.startsWith(root + path.sep) ? f : null;
}

/**
 * Die Seite darf nur Eigenes laden und nur mit dem eingetragenen Server sprechen. Skripte im HTML laufen nur, wenn sie genau
 * so in der mitgelieferten index.html stehen (dort trägt der Build das Verzeichnis der Modellpakete ein).
 */
function policy(server, html = '') {
  const net = server ? ` ${server} ${server.replace(/^http/, 'ws')}` : '';
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ` 'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join('');
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${inline}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' data: blob:${net}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const CODE = /^[A-HJKMNP-Z2-9]{6}$/;
const groupCode = (v) => (typeof v === 'string' && CODE.test(v) ? v : '');
/** Startbefehl von Steam nach „Spiel beitreten“: +connect_lobby <Nummer> */
function lobbyArg(argv) {
  const i = argv.indexOf('+connect_lobby');
  const v = i >= 0 ? argv[i + 1] : '';
  return /^\d{1,20}$/.test(v ?? '') ? v : '';
}

const PREFS = { fullscreen: true, vsync: true, overlay: true };
function readPrefs(raw) {
  let v = {};
  try {
    v = JSON.parse(raw) ?? {};
  } catch {
    /* erster Start */
  }
  return Object.fromEntries(Object.entries(PREFS).map(([k, d]) => [k, typeof v[k] === 'boolean' ? v[k] : d]));
}

/** Spielstand für die Steam-Cloud: nur diese Einträge, keine Anmeldung */
const SAVE_KEYS = ['strike.settings.v1', 'strike.items.v1', 'strike.career.v1', 'strike.nades.v1', 'strike.strecke.v1', 'strike.stumm.v1', 'strike.hinweis.v1', 'strike.menu.team'];
const SAVE_MAX = 2_000_000;
function readSave(raw) {
  try {
    const v = JSON.parse(raw);
    if (!Number.isFinite(v.at) || !v.data || typeof v.data !== 'object') return null;
    return { at: v.at, data: Object.fromEntries(SAVE_KEYS.filter((k) => typeof v.data[k] === 'string').map((k) => [k, v.data[k]])) };
  } catch {
    return null;
  }
}

module.exports = { typeOf, readConfig, fileFor, policy, groupCode, lobbyArg, readPrefs, PREFS, readSave, SAVE_KEYS, SAVE_MAX };
