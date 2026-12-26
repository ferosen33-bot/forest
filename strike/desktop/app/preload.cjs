/** Schmale Brücke zwischen Seite und Programm: nur diese Aufrufe, keine Node-Funktionen in der Seite */
const { contextBridge, ipcRenderer } = require('electron');

const boot = ipcRenderer.sendSync('strike:boot');
if (boot)
  contextBridge.exposeInMainWorld('strikeDesktop', {
    version: boot.version,
    server: boot.server,
    /** null = Steam läuft nicht oder ist nicht eingerichtet */
    steam: boot.steam,
    prefs: boot.prefs,
    /** Spielstand aus der Datei (Steam-Cloud) */
    saved: boot.saved,
    saveKeys: boot.saveKeys,
    setPref: (key, on) => ipcRenderer.send('strike:pref', String(key), !!on),
    save: (data) => ipcRenderer.send('strike:save', data),
    ticket: () => ipcRenderer.invoke('strike:ticket'),
    achieve: (ids) => ipcRenderer.send('strike:achieve', [...ids]),
    presence: (text, code) => ipcRenderer.send('strike:presence', String(text ?? ''), String(code ?? '')),
    invite: () => ipcRenderer.invoke('strike:invite'),
    onJoin: (f) => {
      ipcRenderer.on('strike:join', (_e, code) => f(String(code)));
      ipcRenderer.send('strike:ready');
    },
    onFullscreen: (f) => void ipcRenderer.on('strike:fullscreen', (_e, on) => f(!!on)),
    quit: () => ipcRenderer.send('strike:quit'),
  });
