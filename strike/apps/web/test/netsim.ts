import { BTN, CollisionWorld, GAME, PF, Simulation, anglesFromDir, eyeHeight, getMap, type Snapshot, type UserCmd } from '@strike/shared';
import { Predictor } from '../src/game/predict';
import { SnapClock } from '../src/game/snapClock';

/** Eigenschaften einer Internetleitung */
export interface LinkProfile {
  /** Hin- und Rückweg zusammen (ms) */
  rtt: number;
  /** zufällige zusätzliche Verzögerung je Paket (ms) */
  jitter: number;
  /** Anteil verlorener Pakete (0…1) */
  loss: number;
}

/**
 * Eine Richtung einer WebSocket-Verbindung. TCP liefert in der richtigen Reihenfolge: Geht ein Paket verloren, wartet
 * alles Folgende, bis die Wiederholung da ist (rund ein Umlauf plus drei weitere Pakete bis zur Erkennung).
 */
export class Link<T> {
  private queue: { at: number; m: T }[] = [];
  private lastAt = 0;
  lost = 0;
  constructor(
    private p: LinkProfile,
    private rnd: () => number,
    private spacing: number,
  ) {}
  send(m: T, now: number) {
    let at = now + this.p.rtt / 2 + this.rnd() * this.p.jitter;
    if (this.rnd() < this.p.loss) {
      this.lost++;
      at += this.p.rtt + 3 * this.spacing;
    }
    this.lastAt = Math.max(this.lastAt, at);
    this.queue.push({ at: this.lastAt, m });
  }
  take(now: number): T[] {
    let n = 0;
    while (n < this.queue.length && this.queue[n].at <= now) n++;
    return this.queue.splice(0, n).map((q) => q.m);
  }
}

export const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export interface DuelResult {
  shots: number;
  hits: number;
  /** Bildschirm-Abstand zwischen gezeichnetem Ziel und seiner wahren Position beim Schuss (m, Mittel) */
  behind: number;
  /** Vorhersage des laufenden Schützen: Korrekturen über 5 cm je Minute und größte Abweichung (m) */
  corrections: number;
  maxError: number;
  /** Bilder, in denen kein neuerer Zustand vorlag: Der Gegner stand kurz still (Anteil) */
  starved: number;
  /** Kommandos, die nie ausgeführt wurden (Anteil) */
  dropped: number;
}

/**
 * Zwei Spieler mit eigener Leitung auf der echten Simulation: B läuft ständig hin und her, A zielt genau auf die Brust
 * des GEZEICHNETEN Gegners (verzögert und interpoliert wie im Spiel) und schießt. Zählt, wie viele dieser Schüsse der
 * Server als Treffer wertet. A läuft zwischen den Schüssen, damit auch die Vorhersage geprüft wird.
 * `naive`: Server spult nicht zurück (zum Vergleich).
 */
export function duel(p: LinkProfile, o: { seconds: number; seed: number; weapon: string; naive?: boolean; walk?: boolean }): DuelResult {
  const rnd = random(o.seed);
  const sim = new Simulation({ mode: 'practice', mapId: 'training', seed: o.seed, botSkill: 0.5, skipWarmup: true });
  const a = sim.addPlayer({ name: 'A', team: 1 }),
    b = sim.addPlayer({ name: 'B', team: 2 });
  while (!a.alive || !b.alive) sim.step();
  for (let i = 0; i < 2 * GAME.tickRate; i++) sim.step(); // Schutz nach dem Einstieg abwarten
  const start = { a: { ...a.move.pos } };
  // freie Bahn: B 14 m vor A
  const world = new CollisionWorld(getMap('training'));
  const ray = (x0: number, z0: number, x1: number, z1: number, y: number) => world.raycastAll({ x: x0, y: start.a.y + y, z: z0 }, norm(x1 - x0, 0, z1 - z0), Math.hypot(x1 - x0, z1 - z0)).length === 0;
  const free = (x: number, z: number) => {
    const d = norm(z - start.a.z, 0, start.a.x - x); // quer zur Schusslinie
    for (const y of [0.15, 0.6, 1.2, 1.7])
      for (const e of [-0.5, 0, 0.5]) {
        const q = norm(x - start.a.x, 0, z - start.a.z);
        if (!ray(x + q.x * e - d.x * 5, z + q.z * e - d.z * 5, x + q.x * e + d.x * 5, z + q.z * e + d.z * 5, y)) return false;
        for (let k = -4; k <= 4; k += 1) if (!ray(start.a.x, start.a.z, x + d.x * k, z + d.z * k, y)) return false;
      }
    return true;
  };
  let place = 0;
  for (; place < 64; place++) {
    const w = (place / 64) * Math.PI * 2;
    if (free(start.a.x + Math.sin(w) * 14, start.a.z + Math.cos(w) * 14)) break;
  }
  if (place === 64) throw new Error('keine freie Bahn auf der Trainingsmap');
  const w0 = (place / 64) * Math.PI * 2;
  b.move.pos = { x: start.a.x + Math.sin(w0) * 14, y: start.a.y, z: start.a.z + Math.cos(w0) * 14 };
  a.gun.slots[1] = { id: o.weapon, mag: 999, reserve: 0 };
  a.gun.active = 1;
  a.gun.drawEnd = 0;

  const up = { a: new Link<UserCmd[]>(p, rnd, 31), b: new Link<UserCmd[]>(p, rnd, 31) };
  const down = new Link<Snapshot>(p, rnd, 31);
  const pred = new Predictor(world);
  pred.pid = a.id;
  pred.reconcile(sim.snapshotFor(a.id, sim.sharedSnapshot()).me, -1);
  const clock = new SnapClock();
  const buf: { t: number; x: number; y: number; z: number; duck: number }[] = [];
  const res: DuelResult = { shots: 0, hits: 0, behind: 0, corrections: 0, maxError: 0, starved: 0, dropped: 0 };
  const DT = 1000 / GAME.tickRate;
  let seqA = 0,
    seqB = 0,
    frames = 0,
    starved = 0,
    batchA: UserCmd[] = [],
    batchB: UserCmd[] = [];
  const ticks = o.seconds * GAME.tickRate;
  const drain = 2 * GAME.tickRate;
  const phase = DT * 0.4; // Client und Server ticken nicht gleichzeitig
  const t0 = a.stats.shots;
  for (let t = 0; t < ticks + drain; t++) {
    const now = t * DT;
    // Server
    for (const m of up.a.take(now)) for (const c of m) sim.queueCmd(a.id, c);
    for (const m of up.b.take(now)) for (const c of m) sim.queueCmd(b.id, c);
    b.hp = b.maxHp;
    sim.step();
    if (sim.tick % GAME.snapshotEvery === 0) down.send(sim.snapshotFor(a.id, sim.sharedSnapshot()), now);
    // Clients
    const cn = now + phase;
    for (const s of down.take(cn)) {
      clock.arrive(s.t, cn);
      const q = s.pl.find((x) => x[0] === b.id);
      if (q && q[7] & PF.ALIVE) buf.push({ t: s.t, x: q[1], y: q[2], z: q[3], duck: q[6] });
      if (buf.length > 40) buf.shift();
      const before = pred.corrections;
      pred.reconcile(s.me, s.ack);
      if (t > GAME.tickRate) {
        if (pred.corrections > before && pred.lastError > 0.05) res.corrections++;
        res.maxError = Math.max(res.maxError, pred.lastError);
      }
    }
    if (t >= ticks) continue;
    const view = clock.ready ? clock.view(cn) : 0;
    // B: seitlich hin und her, wechselt alle 0,3–0,9 s
    batchB.push({ seq: seqB++, buttons: Math.sin(t / 13) + 0.6 * Math.sin(t / 7.3) > 0 ? BTN.LEFT : BTN.RIGHT, yaw: w0 + Math.PI, pitch: 0, viewTick: 0, sw: 0 });
    // A: zwischen den Schüssen hin und her, zum Schießen steht er
    const cycle = t % 96;
    const cmd: UserCmd = { seq: seqA++, buttons: 0, yaw: w0, pitch: 0, viewTick: 0, sw: 0 };
    if (o.walk && cycle < 40) cmd.buttons = Math.floor(t / 96) % 2 ? BTN.LEFT : BTN.RIGHT;
    if (buf.length > 1 && t > 2 * GAME.tickRate) {
      let i = buf.length - 2;
      while (i > 0 && buf[i].t > view) i--;
      const A = buf[i],
        B = buf[i + 1];
      frames++;
      if (view >= B.t && clock.serverTick(cn) - clock.delay() > B.t) starved++;
      const f = Math.max(0, Math.min(1, (view - A.t) / (B.t - A.t)));
      const x = A.x + (B.x - A.x) * f,
        z = A.z + (B.z - A.z) * f;
      const eye = { x: pred.move.pos.x, y: pred.move.pos.y + eyeHeight(pred.move.duck), z: pred.move.pos.z };
      const aim = anglesFromDir(norm(x - eye.x, A.y + 1.15 - eye.y, z - eye.z));
      cmd.yaw = aim.yaw;
      cmd.pitch = aim.pitch;
      if (cycle === 90) {
        cmd.buttons |= BTN.ATTACK;
        res.shots++;
        res.behind += Math.hypot(b.move.pos.x - x, b.move.pos.z - z);
      }
    }
    cmd.viewTick = o.naive ? 1e9 : Math.max(0, view);
    pred.step(cmd);
    batchA.push(cmd);
    if (t % 2) {
      up.a.send(batchA, cn);
      up.b.send(batchB, cn);
      batchA = [];
      batchB = [];
    }
  }
  res.hits = a.stats.hits;
  res.behind /= Math.max(1, res.shots);
  res.corrections /= o.seconds / 60;
  res.starved = starved / Math.max(1, frames);
  res.dropped = 1 - (a.stats.shots - t0) / Math.max(1, res.shots);
  return res;
}

function norm(x: number, y: number, z: number) {
  const l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
}
