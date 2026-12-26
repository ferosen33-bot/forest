/** Programmhülle: Einstellungen, Dateizugriff, Sicherheitsregeln, Steam (mit einem Ersatz für Steam) */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readConfig, fileFor, policy, readPrefs, readSave, lobbyArg, groupCode, typeOf } = require('../app/config.cjs');
const { startSteam, SteamLink, IDENTITY } = require('../app/steam.cjs');

test('strike.json: gültige Angaben, sonst ohne Steam und ohne Server', () => {
  assert.deepEqual(readConfig('{"steamAppId":480,"server":"https://spiel.example/pfad"}'), { steamAppId: 480, server: 'https://spiel.example' });
  assert.deepEqual(readConfig('{"steamAppId":"480","server":"http://127.0.0.1:2567"}'), { steamAppId: 480, server: 'http://127.0.0.1:2567' });
  for (const bad of ['', 'kaputt', 'null', '{}', '{"steamAppId":-1,"server":"http://fremd.example"}', '{"steamAppId":1.5,"server":"file:///c:/"}']) assert.deepEqual(readConfig(bad), { steamAppId: 0, server: '' });
});

test('Dateien nur aus dem Spielordner', () => {
  const root = path.resolve('/spiel/game');
  assert.equal(fileFor(root, 'app://strike/'), path.join(root, 'index.html'));
  assert.equal(fileFor(root, 'app://strike/assets/a%20b.js?v=1#x'), path.join(root, 'assets/a b.js'));
  for (const u of ['app://strike/..%2f..%2fetc/passwd', 'app://strike/%2e%2e%2fstrike.json', 'app://strike/a%00b', 'app://strike/%zz', 'app://strike/..%2fgame2/x']) assert.equal(fileFor(root, u), null, u);
  assert.equal(typeOf('x/Y.JS'), 'text/javascript; charset=utf-8');
  assert.equal(typeOf('x.unbekannt'), 'application/octet-stream');
});

test('Die Seite darf nur mit dem eingetragenen Server sprechen', () => {
  assert.match(policy(''), /connect-src 'self' data: blob:;/);
  assert.match(policy('https://s.example'), /connect-src 'self' data: blob: https:\/\/s\.example wss:\/\/s\.example;/);
  // Nur genau das Skript aus der mitgelieferten Seite, kein „unsafe-inline“
  const eine = policy('', '<head><script>a = 1</script><script type="module" src="/x.js"></script></head>');
  assert.match(eine, /script-src 'self' 'wasm-unsafe-eval' 'sha256-[A-Za-z0-9+/]{43}='; style-src/);
  assert.notEqual(eine, policy('', '<script>a = 2</script>'));
  assert.doesNotMatch(eine, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(policy('https://s.example'), /unsafe-eval'(?<!wasm-unsafe-eval')/);
});

test('Fenster-Einstellungen und Spielstand vertragen kaputte Dateien', () => {
  assert.deepEqual(readPrefs(''), { fullscreen: true, vsync: true, overlay: true });
  assert.deepEqual(readPrefs('{"fullscreen":false,"vsync":"ja","fremd":true}'), { fullscreen: false, vsync: true, overlay: true });
  assert.equal(readSave('{'), null);
  assert.equal(readSave('{"at":"x","data":{}}'), null);
  // die Anmeldung gehört nicht in die Cloud
  assert.deepEqual(readSave(JSON.stringify({ at: 5, data: { 'strike.settings.v1': '{}', 'strike.session.v1': 'geheim', 'strike.items.v1': 7 } })), { at: 5, data: { 'strike.settings.v1': '{}' } });
});

test('Startbefehl und Gruppencode', () => {
  assert.equal(lobbyArg(['spiel.exe', '+connect_lobby', '109775241058']), '109775241058');
  assert.equal(lobbyArg(['spiel.exe', '+connect_lobby', 'x; rm']), '');
  assert.equal(lobbyArg(['spiel.exe']), '');
  assert.equal(groupCode('K7M2QX'), 'K7M2QX');
  assert.equal(groupCode('k7m2qx'), '');
  assert.equal(groupCode(null), '');
});

/** Steht für steamworks.js: Lobbys liegen im Speicher */
function fakeSteam() {
  const lobbies = new Map();
  const seen = { achieved: [], presence: {}, left: 0, invites: 0, handler: null, identity: '' };
  const lobby = (id) => ({ id, leave: () => seen.left++, setData: (k, v) => ((lobbies.get(id)[k] = v), true), getData: (k) => lobbies.get(id)[k] ?? null, openInviteDialog: () => seen.invites++ });
  const client = {
    localplayer: { getName: () => 'Nachteule', setRichPresence: (k, v) => (seen.presence[k] = v) },
    auth: { getAuthTicketForWebApi: async (i) => ((seen.identity = i), { getBytes: () => Buffer.from([1, 171, 255]) }) },
    achievement: { isActivated: (id) => seen.achieved.includes(id), activate: (id) => (seen.achieved.push(id), true) },
    callback: { register: (_t, f) => (seen.handler = f) },
    matchmaking: {
      createLobby: async () => {
        const id = BigInt(lobbies.size + 1);
        lobbies.set(id, {});
        return lobby(id);
      },
      joinLobby: async (id) => {
        if (!lobbies.has(id)) throw new Error('gibt es nicht');
        return lobby(id);
      },
    },
  };
  return { client, seen, lobbies };
}

test('Ohne Steam läuft alles weiter', async () => {
  assert.deepEqual(startSteam({ appId: 0 }), { client: null, relaunch: false });
  const log = [];
  const broken = startSteam({ appId: 480, load: () => ({ init: () => { throw new Error('Steam läuft nicht'); } }), log: (...a) => log.push(a.join(' ')) });
  assert.equal(broken.client, null);
  assert.match(log[0], /Steam läuft nicht/);
  const l = new SteamLink({ client: null });
  l.achieve(['MATCH_1']);
  l.presence('x');
  await l.group('K7M2QX');
  await l.join('1');
  assert.equal(l.invite(), false);
  assert.equal(l.name(), '');
  await assert.rejects(l.ticket());
});

test('Aus dem Ordner gestartet: Steam startet das Spiel neu', () => {
  const sw = { restartAppIfNecessary: () => true, init: () => assert.fail('darf nicht mehr starten') };
  assert.equal(startSteam({ appId: 480, packaged: true, load: () => sw }).relaunch, true);
});

test('Schein, Erfolge und Freundesliste', async () => {
  const f = fakeSteam();
  const l = new SteamLink(f);
  assert.equal(l.name(), 'Nachteule');
  assert.equal(await l.ticket(), '01abff');
  assert.equal(f.seen.identity, IDENTITY);
  l.achieve(['MATCH_1', 'MATCH_1', 'böse; id', 5]);
  l.achieve(['MATCH_1', 'WIN_1']);
  assert.deepEqual(f.seen.achieved, ['MATCH_1', 'WIN_1']);
  l.presence('Auf der Insel');
  assert.deepEqual(f.seen.presence, { status: 'Auf der Insel', steam_display: '#Status', text: 'Auf der Insel' });
});

test('Gruppe als Lobby: Ein Freund nimmt die Einladung an und bekommt den Code', async () => {
  const f = fakeSteam();
  const joined = [];
  const host = new SteamLink({ ...f });
  const friend = new SteamLink({ ...f, onJoin: (c) => joined.push(c), log: () => {} });
  assert.equal(host.invite(), false); // noch keine Gruppe
  await host.group('K7M2QX');
  await host.group('K7M2QX'); // unverändert: keine zweite Lobby
  assert.equal(f.lobbies.size, 1);
  assert.equal(host.invite(), true);
  f.seen.handler({ lobby_steam_id: 1n });
  await new Promise((r) => setImmediate(r));
  friend.joinFromStart(['spiel.exe', '+connect_lobby', '1']);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(joined, ['K7M2QX', 'K7M2QX']);
  await friend.join('99'); // gibt es nicht: kein Absturz
  const left = f.seen.left;
  await host.group('');
  assert.equal(f.seen.left, left + 1);
  assert.equal(host.invite(), false);
});

test('Die Kennung im Schein passt zum Server', () => {
  const server = require('node:fs').readFileSync(path.join(__dirname, '../../apps/server/src/steam.ts'), 'utf8');
  assert.ok(server.includes(`STEAM_IDENTITY = '${IDENTITY}'`));
});

test('Programm und Spiel tragen dieselbe Version', () => {
  const root = path.join(__dirname, '../..');
  const game = /version: '([\d.]+)'/.exec(fs.readFileSync(path.join(root, 'packages/shared/src/config.ts'), 'utf8'))[1];
  assert.equal(require('../package.json').version, game);
});
