/**
 * Laufzeitmessung je Raum: Dauer eines Simulationsticks (inkl. Anti-Cheat-Probe und Snapshot-Versand)
 * und gesendete Nachrichten. Immer aktiv (Kosten: zwei performance.now() je Tick); abrufbar über
 * GET /api/metrics nur, wenn der Server mit METRICS=1 gestartet wurde.
 */
const WINDOW = 64 * 30; // letzte ~30 s bei 64 Hz

export interface RoomStats {
  roomId: string;
  mode: string;
  mapId: string;
  humans: number;
  bots: number;
  ticks: number;
  avgMs: number;
  p50Ms: number;
  p99Ms: number;
  maxMs: number;
  /** Ticks über dem Budget (1000/64 ms) */
  overBudget: number;
}

/** CPU-Anteil und Speicher dieses Prozesses */
export class ProcessUsage {
  private cpu0 = process.cpuUsage();
  private t0 = performance.now();

  /** cpu: Anteil seit Start bzw. letztem Zurücksetzen (1 = ein Kern voll) */
  read(reset: boolean) {
    const now = performance.now();
    const cpu = process.cpuUsage(this.cpu0);
    const mem = process.memoryUsage();
    const out = { cpu: +((cpu.user + cpu.system) / 1000 / Math.max(1, now - this.t0)).toFixed(3), rssMb: Math.round(mem.rss / 2 ** 20), heapMb: Math.round(mem.heapUsed / 2 ** 20) };
    if (reset) {
      this.cpu0 = process.cpuUsage();
      this.t0 = now;
    }
    return out;
  }
}

class RoomWindow {
  readonly buf = new Float64Array(WINDOW);
  n = 0;
  total = 0;
  over = 0;
  max = 0;
  constructor(
    public mode: string,
    public mapId: string,
  ) {}
}

export class TickMetrics {
  private rooms = new Map<string, RoomWindow>();
  private players = new Map<string, { humans: number; bots: number }>();
  readonly budgetMs = 1000 / 64;

  record(roomId: string, mode: string, mapId: string, ms: number) {
    let w = this.rooms.get(roomId);
    if (!w) this.rooms.set(roomId, (w = new RoomWindow(mode, mapId)));
    w.mapId = mapId;
    w.buf[w.n % WINDOW] = ms;
    w.n++;
    w.total++;
    if (ms > this.budgetMs) w.over++;
    if (ms > w.max) w.max = ms;
  }

  setPlayers(roomId: string, humans: number, bots: number) {
    this.players.set(roomId, { humans, bots });
  }

  drop(roomId: string) {
    this.rooms.delete(roomId);
    this.players.delete(roomId);
  }

  /** Zähler zurücksetzen (z. B. nach der Aufwärmphase eines Lasttests) */
  reset() {
    for (const w of this.rooms.values()) {
      w.n = 0;
      w.total = 0;
      w.over = 0;
      w.max = 0;
    }
  }

  snapshot(): RoomStats[] {
    const out: RoomStats[] = [];
    for (const [roomId, w] of this.rooms) {
      const len = Math.min(w.n, WINDOW);
      const arr = Array.from(w.buf.subarray(0, len)).sort((a, b) => a - b);
      const sum = arr.reduce((a, b) => a + b, 0);
      const p = (q: number) => (len ? arr[Math.min(len - 1, Math.floor(len * q))] : 0);
      const pl = this.players.get(roomId) ?? { humans: 0, bots: 0 };
      out.push({
        roomId,
        mode: w.mode,
        mapId: w.mapId,
        humans: pl.humans,
        bots: pl.bots,
        ticks: w.total,
        avgMs: len ? +(sum / len).toFixed(3) : 0,
        p50Ms: +p(0.5).toFixed(3),
        p99Ms: +p(0.99).toFixed(3),
        maxMs: +w.max.toFixed(3),
        overBudget: w.over,
      });
    }
    return out;
  }
}
