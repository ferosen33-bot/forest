/**
 * Alles rund um Steam. Läuft Steam nicht oder ist keine Nummer eingetragen, spielt man ohne: Jede Funktion hier
 * darf scheitern, ohne dass das Spiel davon etwas merkt.
 */
const { groupCode, lobbyArg } = require('./config.cjs');
/** muss zu STEAM_IDENTITY im Server passen (apps/server/src/steam.ts) */
const IDENTITY = 'project-strike';
const GROUP_KEY = 'gruppe';
const LOBBY_FRIENDS = 1;

function startSteam({ appId, packaged, load = () => require('steamworks.js'), log = console.error }) {
  const none = { client: null, relaunch: false };
  if (!appId) return none;
  let sw;
  try {
    sw = load();
    // Aus dem Ordner statt über Steam gestartet: Steam startet das Spiel selbst neu (dann stimmen Overlay und Anmeldung)
    if (packaged && sw.restartAppIfNecessary(appId)) return { client: null, relaunch: true };
    return { client: sw.init(appId), relaunch: false, sw };
  } catch (e) {
    log('[steam] nicht verfügbar:', e?.message ?? e);
    return none;
  }
}

/** Dienste für die Oberfläche */
class SteamLink {
  constructor({ client, sw, onJoin = () => {}, log = console.error }) {
    this.client = client;
    this.lobby = null;
    this.code = '';
    this.done = new Set();
    this.log = log;
    this.onJoin = onJoin;
    // Freund nimmt eine Einladung an, während das Spiel läuft
    this.try(() => client.callback.register(sw?.SteamCallback?.GameLobbyJoinRequested ?? 8, (v) => void this.join(v?.lobby_steam_id)));
  }
  try(f, or) {
    try {
      return this.client ? f() : or;
    } catch (e) {
      this.log('[steam]', e?.message ?? e);
      return or;
    }
  }
  name() {
    return this.try(() => String(this.client.localplayer.getName()).slice(0, 64), '');
  }
  async ticket() {
    if (!this.client) throw new Error('Steam läuft nicht');
    const t = await this.client.auth.getAuthTicketForWebApi(IDENTITY, 10);
    return Buffer.from(t.getBytes()).toString('hex');
  }
  achieve(ids) {
    for (const id of ids) {
      if (typeof id !== 'string' || !/^[A-Z0-9_]{2,40}$/.test(id) || this.done.has(id)) continue;
      if (this.try(() => this.client.achievement.isActivated(id) || this.client.achievement.activate(id), false)) this.done.add(id);
    }
  }
  /** Was Freunde in ihrer Liste sehen */
  presence(text) {
    const t = String(text ?? '').slice(0, 120);
    this.try(() => {
      this.client.localplayer.setRichPresence('status', t || null);
      this.client.localplayer.setRichPresence('steam_display', t ? '#Status' : null);
      this.client.localplayer.setRichPresence('text', t || null);
    });
  }
  /** Eigene Gruppe als Steam-Lobby: So funktionieren „Spiel beitreten“ und Einladungen aus der Freundesliste */
  async group(raw) {
    const code = groupCode(raw);
    if (code === this.code || !this.client) return;
    this.code = code;
    const old = this.lobby;
    this.lobby = null;
    if (old) this.try(() => old.leave());
    if (!code) return;
    try {
      const l = await this.client.matchmaking.createLobby(LOBBY_FRIENDS, 5);
      if (this.code !== code) return void this.try(() => l.leave()); // inzwischen gewechselt
      l.setData(GROUP_KEY, code);
      this.lobby = l;
    } catch (e) {
      this.log('[steam] Lobby:', e?.message ?? e);
    }
  }
  invite() {
    return this.try(() => (this.lobby ? (this.lobby.openInviteDialog(), true) : false), false);
  }
  /** Lobby eines Freundes: Gruppencode lesen und wieder hinausgehen; die Gruppe selbst liegt auf dem Spielserver */
  async join(id) {
    if (!this.client || id === undefined || id === null || id === '') return;
    try {
      const l = await this.client.matchmaking.joinLobby(BigInt(id));
      const code = groupCode(l.getData(GROUP_KEY));
      l.leave();
      if (code) this.onJoin(code);
    } catch (e) {
      this.log('[steam] Beitritt:', e?.message ?? e);
    }
  }
  joinFromStart(argv) {
    const id = lobbyArg(argv);
    if (id) void this.join(id);
  }
}

module.exports = { startSteam, SteamLink, IDENTITY };
