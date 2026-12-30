/**
 * Lasttest: viele echte WebSocket-Clients (Colyseus-SDK) gegen einen Gameserver.
 *
 *   npm run loadtest -w @strike/server -- [--ranked 10] [--zombie 24] [--hub 0] [--curfew 0] [--shift 0] [--seconds 60] [--warmup 10] [--workers 3] [--url http://host:port] [--json datei.json]
 *
 * --workers: Matches auf so viele Arbeitsprozesse verteilen (Standard 0 = ein Prozess, `auto` = Kerne minus eins).
 * Ohne --url startet das Skript selbst einen Server in einem eigenen Prozess (In-Memory-Speicher,
 * METRICS=1), damit Clients und Server nicht dieselbe Event-Loop teilen. Gegen einen fremden Server
 * muss dieser mit METRICS=1 laufen (sonst fehlen die Tick-Zeiten) und AUTH_BURST hoch genug sein,
 * weil alle Testkonten von einer IP kommen.
 *
 * Jeder Client meldet sich an (Ranked: registriertes Konto über Warteschlange + Ready-Check;
 * Zombie Escape: Gast, alle im selben Raum; Insel, Sperrstunde und Letzte Schicht: Gast, der Server verteilt auf Räume), schickt Eingaben im Takt der Simulation (64 Hz, zwei
 * Kommandos je Paket wie der Browser bei ~32 FPS), läuft, springt, duckt und schießt zufällig und misst
 * Bytes auf der Leitung (nach Kompression der Nachrichten, ohne TCP/IP-Kopf), Snapshots/s und RTT.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, type Room } from '@colyseus/sdk';
import { pack } from 'msgpackr';
import { BTN, MSG, SnapReader, type WireSnap } from '@strike/shared';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const RANKED = Number(arg('ranked', '10'));
const ZOMBIE = Number(arg('zombie', '24'));
const HUB = Number(arg('hub', '0'));
const CURFEW = Number(arg('curfew', '0'));
const SHIFT = Number(arg('shift', '0'));
const SECONDS = Number(arg('seconds', '60'));
const WARMUP = Number(arg('warmup', '10'));
const JSON_OUT = arg('json', '');
const WORKERS = arg('workers', '0');
let URL = arg('url', '');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function api<T = any>(path: string, body?: unknown, tries = 20): Promise<T> {
  const r = await fetch(URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Alle Testkonten kommen von einer IP: die normale Begrenzung des Servers gilt auch hier, also warten statt umgehen
  if (r.status === 429 && tries > 0) return wait(1000).then(() => api<T>(path, body, tries - 1));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}

let child: ChildProcess | null = null;
async function startServer() {
  const port = 23000 + Math.floor(Math.random() * 2000);
  URL = `http://127.0.0.1:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), HOST: '127.0.0.1', METRICS: '1', AUTH_BURST: '1000', NODE_ENV: 'development', WORKERS };
  delete env.DATABASE_URL;
  child = spawn(process.execPath, ['--import', 'tsx', resolve(here, '../src/index.ts')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr?.on('data', (d) => {
    const s = String(d);
    if (!s.includes('In-Memory')) process.stderr.write(`[server] ${s}`);
  });
  for (let i = 0; i < 100; i++) {
    try {
      await api('/api/health');
      return;
    } catch {
      await wait(200);
    }
  }
  throw new Error('Server startet nicht');
}

type OpenMode = 'zombie' | 'hub' | 'curfew' | 'shift';

class Bot {
  room!: Room;
  bytesIn = 0;
  bytesOut = 0;
  /** Empfangene Bytes je Nachrichtenart (neu gepackt, ohne Rahmen) */
  byType: Record<string, number> = {};
  private count(t: string, m: unknown) {
    this.byType[t] = (this.byType[t] ?? 0) + pack(m).length;
  }
  snaps = 0;
  rtts: number[] = [];
  private seq = 0;
  private viewTick = 0;
  private yaw = Math.random() * Math.PI * 2;
  private pitch = 0;
  private buttons = 0;
  private rtt = 0;
  private timers: ReturnType<typeof setInterval>[] = [];
  constructor(readonly mode: 'ranked' | OpenMode) {}

  attach(room: Room) {
    this.room = room;
    const conn = room.connection as unknown as { transport: { ws: { addEventListener(t: string, f: (e: { data: unknown }) => void): void }; send(d: unknown): void } };
    conn.transport.ws.addEventListener('message', (e) => {
      const d = e.data as ArrayBuffer | Buffer | string;
      this.bytesIn += typeof d === 'string' ? Buffer.byteLength(d) : (d as ArrayBuffer).byteLength;
    });
    const send = conn.transport.send.bind(conn.transport);
    conn.transport.send = (d: unknown) => {
      this.bytesOut += (d as ArrayBuffer | Uint8Array).byteLength ?? 0;
      send(d);
    };
    const reader = new SnapReader();
    room.onMessage(MSG.SNAP, (w: WireSnap) => {
      this.count('Snapshots', w);
      const m = reader.read(w);
      if (!m) return;
      this.snaps++;
      this.viewTick = m.t;
    });
    room.onMessage(MSG.PONG, (m: { t: number }) => {
      this.rtt = performance.now() - m.t;
      this.rtts.push(this.rtt);
    });
    room.onMessage(MSG.INFO, (m: unknown) => {
      this.count('Übriges', m);
      room.send(MSG.READY); // sonst warten die Trupp-Modi auf das Laden
    });
    for (const t of [MSG.EVENTS, MSG.ROSTER, MSG.RESULT, MSG.VOICE_CFG, MSG.VOICE_PEERS, MSG.VOICE_SIGNAL, MSG.CHAT, 'kicked', 'notice']) room.onMessage(t, (m: unknown) => this.count(t === MSG.EVENTS ? 'Ereignisse' : t === MSG.ROSTER ? 'Punktetafel' : 'Übriges', m));
    room.onMessage('*', () => {});
    // Eingaben: 64 Hz Simulation, ein Paket mit 2 Kommandos alle 31,25 ms
    this.timers.push(
      setInterval(() => {
        if (Math.random() < 0.03) {
          const dirs = [0, BTN.FORWARD, BTN.FORWARD | BTN.LEFT, BTN.FORWARD | BTN.RIGHT, BTN.BACK, BTN.LEFT, BTN.RIGHT];
          this.buttons = dirs[Math.floor(Math.random() * dirs.length)];
          if (Math.random() < 0.2) this.buttons |= BTN.JUMP;
          if (Math.random() < 0.1) this.buttons |= BTN.CROUCH;
        }
        this.yaw += (Math.random() - 0.5) * 0.15;
        this.pitch = Math.max(-0.4, Math.min(0.4, this.pitch + (Math.random() - 0.5) * 0.05));
        const fire = Math.random() < 0.25 ? BTN.ATTACK : 0;
        const cmds = [0, 1].map(() => ({ seq: this.seq++, buttons: this.buttons | fire, yaw: this.yaw, pitch: this.pitch, viewTick: this.viewTick, sw: 0 }));
        this.room.send(MSG.CMD, cmds);
      }, 1000 / 32),
    );
    this.timers.push(setInterval(() => this.room.send(MSG.PING, { t: performance.now(), rtt: Math.round(this.rtt) }), 1000));
  }

  resetStats() {
    this.bytesIn = this.bytesOut = this.snaps = 0;
    this.byType = {};
    this.rtts = [];
  }

  async stop() {
    for (const t of this.timers) clearInterval(t);
    await this.room?.leave(true).catch(() => {});
  }
}

let nameSeq = 0;
const uniq = () => `${Date.now().toString(36).slice(-4)}${(nameSeq++).toString(36)}`;

async function startRanked(n: number): Promise<Bot[]> {
  if (n <= 0) return [];
  const bots: Bot[] = [];
  const joined: Promise<void>[] = [];
  for (let i = 0; i < n; i++) {
    const reg = await api<{ token: string }>('/api/auth/register', { name: `Last_${uniq()}`, password: 'lasttest-passwort' });
    const c = new Client(URL);
    c.auth.token = reg.token;
    const q = await c.joinOrCreate('ranked_queue');
    const bot = new Bot('ranked');
    bots.push(bot);
    joined.push(
      new Promise<void>((res, rej) => {
        q.onMessage('ready_check', () => q.send('accept'));
        q.onMessage('match', async (m: { reservation: any }) => {
          try {
            const room = await c.consumeSeatReservation(m.reservation);
            bot.attach(room);
            void q.leave(true).catch(() => {});
            res();
          } catch (e) {
            rej(e);
          }
        });
        for (const t of ['queued', 'status', 'ready_status']) q.onMessage(t, () => {});
        q.onMessage('ready_failed', (m) => rej(new Error('Ready-Check fehlgeschlagen: ' + JSON.stringify(m))));
      }),
    );
    // Ausgewertet wird unten; bis dahin darf ein Fehlschlag (z. B. beim Abbruch des Tests) das Skript nicht abstürzen lassen
    joined[i].catch(() => {});
  }
  await Promise.race([Promise.all(joined), wait(30000).then(() => Promise.reject(new Error('Ranked-Match kam nicht zustande (Teamgröße des Servers prüfen: RANKED_TEAM_SIZE)')))]);
  return bots;
}

async function startZombie(n: number): Promise<Bot[]> {
  if (n <= 0) return [];
  const bots: Bot[] = [];
  let roomId = '';
  for (let i = 0; i < n; i++) {
    const g = await api<{ token: string }>('/api/auth/guest', { name: `Last${i}` });
    const c = new Client(URL);
    c.auth.token = g.token;
    const room = roomId ? await c.joinById(roomId) : await c.create('zombie', { maxClients: Math.max(20, n) });
    roomId = room.roomId;
    const bot = new Bot('zombie');
    bot.attach(room);
    bots.push(bot);
  }
  return bots;
}

async function startOpen(mode: OpenMode, n: number): Promise<Bot[]> {
  const bots: Bot[] = [];
  for (let i = 0; i < n; i++) {
    const g = await api<{ token: string }>('/api/auth/guest', { name: `${mode}${i}` });
    const c = new Client(URL);
    c.auth.token = g.token;
    const bot = new Bot(mode);
    bot.attach(await c.joinOrCreate(mode));
    bots.push(bot);
  }
  return bots;
}

function stats(bots: Bot[], secs: number) {
  if (!bots.length) return null;
  const rtts = bots.flatMap((b) => b.rtts).sort((a, b) => a - b);
  const q = (p: number) => (rtts.length ? +rtts[Math.min(rtts.length - 1, Math.floor(rtts.length * p))].toFixed(1) : 0);
  const down = bots.map((b) => (b.bytesIn * 8) / 1000 / secs);
  const up = bots.map((b) => (b.bytesOut * 8) / 1000 / secs);
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return {
    clients: bots.length,
    downKbitAvg: +avg(down).toFixed(1),
    downKbitMax: +Math.max(...down).toFixed(1),
    upKbitAvg: +avg(up).toFixed(1),
    serverOutMbit: +((bots.reduce((s, b) => s + b.bytesIn, 0) * 8) / 1e6 / secs).toFixed(2),
    /** kbit/s je Nachrichtenart */
    byType: Object.fromEntries(Object.keys(bots[0].byType).map((t) => [t, +avg(bots.map((b) => ((b.byType[t] ?? 0) * 8) / 1000 / secs)).toFixed(1)])),
    snapsPerSec: +avg(bots.map((b) => b.snaps / secs)).toFixed(1),
    rttP50: q(0.5),
    rttP99: q(0.99),
  };
}

async function main() {
  if (!URL) await startServer();
  console.log(`Lasttest gegen ${URL}: ${RANKED} Ranked-Clients, ${ZOMBIE} Zombie-Escape-Clients, ${HUB} auf der Insel, ${CURFEW} in der Sperrstunde, ${SHIFT} in der Letzten Schicht, ${WARMUP} s Aufwärmen + ${SECONDS} s Messung`);
  const ranked = await startRanked(RANKED);
  if (RANKED) console.log(`Ranked: ${ranked.length} Clients im Match`);
  const zombie = await startZombie(ZOMBIE);
  if (ZOMBIE) console.log(`Zombie Escape: ${zombie.length} Clients im Raum`);
  const open: Record<string, Bot[]> = {};
  for (const [name, mode, n] of [['Insel', 'hub', HUB], ['Sperrstunde', 'curfew', CURFEW], ['Letzte Schicht', 'shift', SHIFT]] as const) {
    if (!n) continue;
    const bots = (open[name] = await startOpen(mode, n));
    console.log(`${name}: ${n} Clients in ${new Set(bots.map((b) => b.room.roomId)).size} Räumen`);
  }
  await wait(WARMUP * 1000);
  const all = [...ranked, ...zombie, ...Object.values(open).flat()];
  for (const b of all) b.resetStats();
  await api('/api/metrics?reset=1').catch(() => null);
  const t0 = performance.now();
  await wait(SECONDS * 1000);
  const secs = (performance.now() - t0) / 1000;
  const m = await api<{ rooms: any[]; cpu: number; rssMb: number; heapMb: number; budgetMs: number; processes: { rooms: number; cpu: number; rssMb: number }[] }>('/api/metrics').catch(() => null);
  const res = { when: new Date().toISOString(), seconds: +secs.toFixed(1), ranked: stats(ranked, secs), zombie: stats(zombie, secs), open: Object.fromEntries(Object.entries(open).map(([k, b]) => [k, stats(b, secs)])), server: m };
  console.log('\nClients (je Client, Nutzdaten auf der WebSocket-Leitung):');
  for (const [k, s] of [['Ranked', res.ranked], ['Zombie Escape', res.zombie], ...Object.entries(res.open)] as const) {
    if (!s) continue;
    console.log(`  ${k}: ${s.clients} Clients · ↓ Ø ${s.downKbitAvg} kbit/s (max ${s.downKbitMax}) · ↑ Ø ${s.upKbitAvg} kbit/s · Server-Ausgang gesamt ${s.serverOutMbit} Mbit/s · ${s.snapsPerSec} Snapshots/s · RTT p50 ${s.rttP50} ms / p99 ${s.rttP99} ms`);
    console.log(`    davon ${Object.entries(s.byType).map(([t, v]) => `${t} ${v}`).join(' · ')} kbit/s`);
  }
  if (m) {
    console.log(`\nServer: CPU ${(m.cpu * 100).toFixed(0)} % eines Kerns · RSS ${m.rssMb} MB · Heap ${m.heapMb} MB · Tick-Budget ${m.budgetMs.toFixed(2)} ms`);
    if (m.processes.length > 1) console.log(`  je Prozess: ${m.processes.map((p, i) => `${i ? `Matches ${i}` : 'Haupt'} ${(p.cpu * 100).toFixed(0)} % · ${p.rssMb} MB · ${p.rooms} Räume`).join('  |  ')}`);
    const busy = m.rooms.filter((r) => r.ticks > 0);
    if (busy.length > 6) {
      const top = (k: string) => Math.max(...busy.map((r) => r[k]));
      console.log(`  ${busy.length} Räume: Tick Ø ${(busy.reduce((a, r) => a + r.avgMs, 0) / busy.length).toFixed(2)} ms · schlechtester Raum p99 ${top('p99Ms')} ms, max ${top('maxMs')} ms · über Budget ${busy.reduce((a, r) => a + r.overBudget, 0)}/${busy.reduce((a, r) => a + r.ticks, 0)}`);
    } else for (const r of busy) {
      console.log(`  ${r.mode.padEnd(7)} ${r.mapId.padEnd(10)} ${String(r.humans).padStart(2)} Menschen + ${String(r.bots).padStart(2)} Bots · Tick Ø ${r.avgMs} ms · p50 ${r.p50Ms} · p99 ${r.p99Ms} · max ${r.maxMs} ms · über Budget ${r.overBudget}/${r.ticks}`);
    }
  } else console.log('\nServer-Metriken nicht verfügbar (Server mit METRICS=1 starten).');
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(res, null, 2));
  await Promise.all(all.map((b) => b.stop()));
}

main()
  .catch((e) => {
    console.error('Lasttest fehlgeschlagen:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => {
    child?.kill('SIGTERM');
    setTimeout(() => process.exit(), 500).unref();
  });
