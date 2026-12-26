/**
 * PROJECT STRIKE als eigenes Programm (Electron). Zeigt dieselbe Oberfläche wie der Browser, aber aus den mitgelieferten
 * Dateien, und verbindet sie mit Steam. Alles, was ohne Electron prüfbar ist, steht in config.cjs und steam.cjs.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { typeOf, readConfig, fileFor, policy, readPrefs, PREFS, readSave, SAVE_KEYS, SAVE_MAX } = require('./config.cjs');
const { startSteam, SteamLink } = require('./steam.cjs');

const HOME = 'app://strike/';
/** Fertiges Programm: neben den Programmdateien; beim Entwickeln: Web-Build und strike.json im Projekt */
const BASE = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const GAME = app.isPackaged ? path.join(BASE, 'game') : path.resolve(BASE, process.env.STRIKE_WEB ?? '../apps/web/dist');
const read = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};
const config = readConfig((!app.isPackaged && process.env.STRIKE_CONFIG) || read(path.join(BASE, 'strike.json')));
const selfTest = process.argv.find((a) => a.startsWith('--selbsttest='))?.slice(13);
if (selfTest) app.setPath('userData', path.join(path.resolve(selfTest), 'profil'));
const DATA = app.getPath('userData');
const PREF_FILE = path.join(DATA, 'fenster.json');
const SAVE_FILE = path.join(DATA, 'save.json');
const LOG_FILE = path.join(DATA, 'protokoll.txt');
fs.mkdirSync(DATA, { recursive: true });

let prefs = readPrefs(read(PREF_FILE));
/** Erst daneben schreiben, dann umbenennen: Ein Absturz lässt nie eine halbe Datei zurück */
function write(file, text) {
  try {
    fs.writeFileSync(file + '.neu', text);
    fs.renameSync(file + '.neu', file);
  } catch (e) {
    log('Schreiben fehlgeschlagen:', path.basename(file), e.message);
  }
}
let logged = 0;
function log(...a) {
  const line = `${new Date().toISOString()} ${a.join(' ')}\n`;
  if (!app.isPackaged) process.stderr.write(line);
  if (logged++ > 500) return;
  try {
    fs.writeFileSync(LOG_FILE, line, { flag: logged === 1 ? 'w' : 'a' });
  } catch {
    /* ohne Protokoll weiter */
  }
}
process.on('uncaughtException', (e) => log('Fehler:', e.stack ?? e));
process.on('unhandledRejection', (e) => log('Fehler:', e?.stack ?? e));

const steam = selfTest ? { client: null } : startSteam({ appId: config.steamAppId, packaged: app.isPackaged, log });
let win = null;
let pendingJoin = '';
const sendJoin = (code) => {
  pendingJoin = code;
  deliverJoin();
  focus();
};
/** Erst zustellen, wenn die Seite zuhört (strike:ready) */
let listening = false;
const deliverJoin = () => {
  if (!listening || !pendingJoin || !win) return;
  win.webContents.send('strike:join', pendingJoin);
  pendingJoin = '';
};
const link = new SteamLink({ ...steam, onJoin: sendJoin, log });

if (steam.relaunch || !app.requestSingleInstanceLock()) app.quit();
else start();

function focus() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}

function start() {
  // Grafik: Notebooks mit zwei Chips nehmen den schnellen; ältere Treiber werden nicht vorsorglich abgeschaltet
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  if (!prefs.vsync) {
    app.commandLine.appendSwitch('disable-gpu-vsync');
    app.commandLine.appendSwitch('disable-frame-rate-limit');
  }
  if (steam.client && prefs.overlay) steam.sw?.electronEnableSteamOverlay?.(true);
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);
  Menu.setApplicationMenu(null); // sonst schließt Strg+W (Ducken und Vorwärts) das Spiel
  app.on('second-instance', (_e, argv) => {
    focus();
    link.joinFromStart(argv);
  });
  app.on('window-all-closed', () => app.quit());
  app.on('child-process-gone', (_e, d) => log('Prozess beendet:', d.type, d.reason, d.exitCode));
  app.whenReady().then(ready).catch((e) => {
    log('Start fehlgeschlagen:', e.stack ?? e);
    dialog.showErrorBox('PROJECT STRIKE', `Das Spiel konnte nicht starten:\n${e.message}`);
    app.exit(1);
  });
}

async function ready() {
  const csp = policy(config.server, read(path.join(GAME, 'index.html')));
  protocol.handle('app', async (req) => {
    const f = new URL(req.url).host === 'strike' ? fileFor(GAME, req.url) : null;
    try {
      if (!f || req.method !== 'GET') throw new Error('gesperrt');
      const body = await fs.promises.readFile(f);
      return new Response(body, { headers: { 'Content-Type': typeOf(f), 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' } });
    } catch {
      return new Response('Nicht gefunden', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  });
  // Nur was das Spiel braucht: Mikrofon (Sprachchat), Mausfang, Vollbild, Zwischenablage beim Kopieren des Codes
  const ALLOWED = new Set(['media', 'pointerLock', 'fullscreen', 'clipboard-sanitized-write', 'keyboardLock']);
  const ours = (url) => String(url ?? '').startsWith('app://strike');
  session.defaultSession.setPermissionRequestHandler((wc, p, done, d) => done(ours(d.requestingUrl ?? wc.getURL()) && ALLOWED.has(p) && !(p === 'media' && d.mediaTypes?.includes('video'))));
  session.defaultSession.setPermissionCheckHandler((_wc, p, origin) => ours(origin) && ALLOWED.has(p));

  win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    show: false,
    fullscreen: prefs.fullscreen && !selfTest,
    backgroundColor: '#05070a',
    title: 'PROJECT STRIKE',
    icon: process.platform === 'linux' ? path.join(__dirname, 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      spellcheck: false,
      v8CacheOptions: 'bypassHeatCheck',
    },
  });
  const wc = win.webContents;
  win.once('ready-to-show', () => win.show());
  const external = (url) => /^(https|mailto):/.test(url) && void shell.openExternal(url);
  wc.setWindowOpenHandler(({ url }) => (external(url), { action: 'deny' }));
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith(HOME)) return;
    e.preventDefault();
    external(url);
  });
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown' || k.isAutoRepeat || !(k.key === 'F11' || (k.alt && k.key === 'Enter'))) return;
    e.preventDefault();
    win.setFullScreen(!win.isFullScreen());
  });
  for (const ev of ['enter-full-screen', 'leave-full-screen'])
    win.on(ev, () => {
      setPref('fullscreen', win.isFullScreen());
      wc.send('strike:fullscreen', win.isFullScreen());
    });
  wc.on('render-process-gone', (_e, d) => {
    log('Seite abgestürzt:', d.reason, d.exitCode);
    if (d.reason === 'clean-exit' || selfTest) return;
    const again = dialog.showMessageBoxSync(win, { type: 'error', title: 'PROJECT STRIKE', message: 'Das Spiel ist abgestürzt.', detail: `Grund: ${d.reason}`, buttons: ['Neu laden', 'Beenden'], defaultId: 0, cancelId: 1 });
    if (again === 0) wc.reload();
    else app.quit();
  });
  wc.on('did-start-loading', () => (listening = false));
  link.joinFromStart(process.argv);
  await win.loadURL(HOME);
  if (selfTest) await require('./selftest.cjs').run({ app, win, dir: path.resolve(selfTest), log });
}

function setPref(key, on) {
  if (!Object.hasOwn(PREFS, key) || prefs[key] === on || selfTest) return;
  prefs = { ...prefs, [key]: on };
  write(PREF_FILE, JSON.stringify(prefs, null, 2));
}

/** Aufrufe nur von der eigenen Seite annehmen */
const from = (e) => !!e.senderFrame && e.senderFrame.url.startsWith(HOME);
ipcMain.on('strike:boot', (e) => {
  e.returnValue = from(e)
    ? { version: app.getVersion(), server: config.server, steam: steam.client ? { name: link.name() } : null, prefs, saved: readSave(read(SAVE_FILE)), saveKeys: SAVE_KEYS }
    : null;
});
ipcMain.on('strike:pref', (e, key, on) => {
  if (!from(e)) return;
  setPref(key, on === true);
  if (key === 'fullscreen' && win && win.isFullScreen() !== on) win.setFullScreen(on === true);
});
ipcMain.on('strike:save', (e, data) => {
  if (!from(e)) return;
  const text = JSON.stringify({ at: Number(data?.at), data: data?.data });
  if (text.length > SAVE_MAX || !readSave(text)) return;
  write(SAVE_FILE, JSON.stringify(readSave(text)));
});
ipcMain.handle('strike:ticket', (e) => (from(e) ? link.ticket() : Promise.reject(new Error('gesperrt'))));
ipcMain.on('strike:achieve', (e, ids) => from(e) && Array.isArray(ids) && link.achieve(ids.slice(0, 100)));
ipcMain.on('strike:presence', (e, text, code) => {
  if (!from(e)) return;
  link.presence(text);
  void link.group(code);
});
ipcMain.handle('strike:invite', (e) => from(e) && link.invite());
ipcMain.on('strike:ready', (e) => {
  if (!from(e)) return;
  listening = true;
  deliverJoin();
});
ipcMain.on('strike:quit', (e) => from(e) && app.quit());
