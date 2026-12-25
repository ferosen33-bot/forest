import { anglesFromDir, type CollisionWorld, type MapDef, type NavGrid, type Vec3 } from '@strike/shared';

/**
 * Leistungstest: feste Kamerafahrt über begehbare Wege (Angreifer-Spawn → alle Bombenplätze → Verteidiger-Spawn),
 * während ein Bot-Match läuft. Gemessen werden die Bildzeiten der eigentlichen Fahrt (nach kurzer Aufwärmphase,
 * in der Shader kompiliert und Texturen hochgeladen werden).
 */

export interface BenchResult {
  map: string;
  seconds: number;
  frames: number;
  avgFps: number;
  /** Bildrate des langsamsten Prozents der Bilder („1 % low“) */
  low1Fps: number;
  p99Ms: number;
  maxMs: number;
  avgCalls: number;
  avgTris: number;
  avgScale: number;
  /** Arbeit im Browser je Bild (Spielcode, ohne Warten) */
  cpuAvgMs: number;
  cpuP99Ms: number;
  /** Arbeit der Grafikkarte je Bild; null, wenn der Browser sie nicht verrät */
  gpuAvgMs: number | null;
  gpuP99Ms: number | null;
  /** erkannte Bildwiederholrate des Bildschirms */
  hz: number;
  /** Laden bis zum Spielbeginn; fehlt in älteren Ergebnissen */
  load?: LoadStats;
  /** die auffälligsten Aussetzer mit Hinweis auf die Ursache */
  stalls: Stall[];
  stallCount: number;
  gpu: string;
  viewport: string;
  profile: string;
  when: string;
}

export interface LoadStats {
  /** Dauer des Ladebildschirms (s) */
  seconds: number;
  /** seit dem Öffnen der Seite geladen: Dateien, Umfang und der Anteil aus dem Zwischenspeicher des Browsers (MB) */
  files: number;
  mb: number;
  cachedMb: number;
}

/** Ladevorgänge der Seite auswerten; ohne übertragene Bytes kam eine Datei aus dem Zwischenspeicher */
export function loadStats(ms: number, list: readonly Pick<PerformanceResourceTiming, 'transferSize' | 'encodedBodySize'>[]): LoadStats {
  const mb = (l: typeof list) => +(l.reduce((a, e) => a + e.encodedBodySize, 0) / 1e6).toFixed(1), real = list.filter((e) => e.encodedBodySize > 0);
  return { seconds: +(ms / 1000).toFixed(1), files: real.length, mb: mb(real), cachedMb: mb(real.filter((e) => !e.transferSize)) };
}
export const loadText = (l: LoadStats) => `Laden ${l.seconds} s · ${l.files} Dateien, ${l.mb} MB, davon ${l.cachedMb} MB aus dem Zwischenspeicher`;

/** Zustand während eines Bildes, um Aussetzer einordnen zu können */
export interface FrameNote {
  /** Rechenzeit gesamt, davon Bots/Spielregeln und Zeichnen */
  cpu: number;
  sim: number;
  draw: number;
  gpu: number | null;
  /** Bestand an Shadern, Texturen, Netzen und belegtem Speicher (Bytes) */
  programs: number;
  textures: number;
  geometries: number;
  heap: number;
}

export interface Stall {
  at: number;
  ms: number;
  why: string;
}

/** Aussetzer: mehr als das 2,5-Fache des üblichen Bildes und mindestens 20 ms */
export function findStalls(frames: number[], notes: FrameNote[]): Stall[] {
  if (!frames.length) return [];
  const mid = [...frames].sort((a, b) => a - b)[frames.length >> 1];
  const out: Stall[] = [];
  let t = 0;
  frames.forEach((ms, i) => {
    t += ms;
    if (ms < Math.max(20, mid * 2.5)) return;
    // der Abstand zum vorigen Bild enthält dessen Arbeit
    const n = notes[Math.max(0, i - 1)],
      p = notes[Math.max(0, i - 2)];
    const why: string[] = [];
    if (n && p) {
      if (n.cpu > ms * 0.5) why.push(n.sim > n.cpu * 0.5 ? `Spielregeln ${n.sim.toFixed(0)} ms` : n.draw > n.cpu * 0.5 ? `Zeichnen ${n.draw.toFixed(0)} ms` : `Spielcode ${n.cpu.toFixed(0)} ms`);
      if (n.gpu !== null && n.gpu > ms * 0.5) why.push(`Grafikkarte ${n.gpu.toFixed(0)} ms`);
      if (n.programs > p.programs) why.push(`${n.programs - p.programs} neue Shader`);
      if (n.textures > p.textures) why.push(`${n.textures - p.textures} neue Texturen`);
      if (n.geometries > p.geometries) why.push(`${n.geometries - p.geometries} neue Netze`);
      if (p.heap - n.heap > 2e6 || (notes[i] && n.heap - notes[i].heap > 2e6)) why.push('Speicher aufgeräumt');
    }
    out.push({ at: +(t / 1000).toFixed(1), ms: +ms.toFixed(0), why: why.join(', ') || 'außerhalb des Spiels' });
  });
  return out;
}

export const BENCH_MAPS = ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium'] as const;
const EYE = 1.7;

/** Wegpunkte als dichte Linie in Augenhöhe (Navigationsraster, geglättet). Deterministisch je Map. */
export function benchPath(map: MapDef, nav: NavGrid, world?: CollisionWorld): Vec3[] {
  const stops: Vec3[] = [];
  const t = map.spawns[1]?.[0]?.pos;
  if (t) stops.push(t);
  for (const s of map.bombsites) stops.push({ x: (s.zone.min.x + s.zone.max.x) / 2, y: s.zone.min.y, z: (s.zone.min.z + s.zone.max.z) / 2 });
  const ct = map.spawns[2]?.[0]?.pos;
  if (ct) stops.push(ct);
  const raw: Vec3[] = [];
  for (let i = 0; i + 1 < stops.length; i++) {
    const a = nav.nearest(stops[i], 6),
      b = nav.nearest(stops[i + 1], 6);
    if (a < 0 || b < 0) continue;
    const p = nav.path(a, b);
    if (!p) continue;
    for (const n of p) raw.push(nav.pos(n));
  }
  if (raw.length < 2) return raw.map((p) => ({ x: p.x, y: p.y + EYE, z: p.z }));
  // Gleitender Mittelwert rundet Ecken ab (Kamera fährt nicht ruckartig um Kanten)
  const W = 4;
  const out: Vec3[] = [];
  for (let i = 0; i < raw.length; i++) {
    let x = 0,
      y = 0,
      z = 0,
      n = 0;
    for (let k = Math.max(0, i - W); k <= Math.min(raw.length - 1, i + W); k++) {
      x += raw[k].x;
      y += raw[k].y;
      z += raw[k].z;
      n++;
    }
    out.push({ x: x / n, y: y / n + EYE, z: z / n });
  }
  // Wo die Glättung eine Ecke durch eine Wand abschneidet, den ungeglätteten Punkt nehmen
  if (world)
    for (let pass = 0; pass < 3; pass++)
      for (let i = 1; i < out.length; i++) {
        if (world.lineOfSight(out[i - 1], out[i])) continue;
        out[i] = { x: raw[i].x, y: raw[i].y + EYE, z: raw[i].z };
        out[i - 1] = { x: raw[i - 1].x, y: raw[i - 1].y + EYE, z: raw[i - 1].z };
      }
  return out;
}

export class Benchmark {
  phase: 'warmup' | 'run' | 'done' = 'warmup';
  private cum: number[] = [0];
  private t = 0;
  private dist = 0;
  readonly length: number;
  readonly duration: number;
  private frames: number[] = [];
  private calls = 0;
  private tris = 0;
  private scale = 0;
  private notes: FrameNote[] = [];

  constructor(
    private path: Vec3[],
    private warmup = 3,
    /** Fahrtdauer: Länge / Geschwindigkeit, auf 30–60 s begrenzt */
    speed = 7,
  ) {
    for (let i = 1; i < path.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y, path[i].z - path[i - 1].z));
    this.length = this.cum[this.cum.length - 1] ?? 0;
    this.duration = Math.min(60, Math.max(30, this.length / speed));
  }

  /** Punkt bei Weglänge s */
  private at(s: number): Vec3 {
    const p = this.path;
    if (p.length === 0) return { x: 0, y: EYE, z: 0 };
    if (s <= 0) return p[0];
    if (s >= this.length) return p[p.length - 1];
    let lo = 0,
      hi = this.cum.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.cum[m] <= s) lo = m;
      else hi = m;
    }
    const f = (s - this.cum[lo]) / Math.max(1e-6, this.cum[hi] - this.cum[lo]);
    return { x: p[lo].x + (p[hi].x - p[lo].x) * f, y: p[lo].y + (p[hi].y - p[lo].y) * f, z: p[lo].z + (p[hi].z - p[lo].z) * f };
  }

  /** Kamerastellung für diesen Frame (dt in s). */
  pose(dt: number): { pos: Vec3; yaw: number; pitch: number } {
    if (this.phase === 'warmup') {
      this.t += dt;
      if (this.t >= this.warmup) {
        this.phase = 'run';
        this.t = 0;
      }
    } else if (this.phase === 'run') {
      this.t += dt;
      this.dist = Math.min(this.length, (this.t / this.duration) * this.length);
      if (this.t >= this.duration) this.phase = 'done';
    }
    const pos = this.at(this.dist);
    const ahead = this.at(this.dist + 5);
    const d = { x: ahead.x - pos.x, y: 0, z: ahead.z - pos.z };
    const yaw = Math.hypot(d.x, d.z) > 0.05 ? anglesFromDir(d).yaw : 0;
    return { pos, yaw, pitch: -0.06 };
  }

  progress() {
    return this.phase === 'warmup' ? 0 : this.phase === 'done' ? 1 : Math.min(1, this.t / this.duration);
  }

  record(dtMs: number, calls: number, tris: number, scale: number, note?: FrameNote) {
    if (this.phase !== 'run') return;
    this.frames.push(dtMs);
    if (note) this.notes.push(note);
    this.calls += calls;
    this.tris += tris;
    this.scale += scale;
  }

  result(meta: { map: string; gpu: string; viewport: string; profile: string; hz?: number; load?: LoadStats }): BenchResult {
    const n = Math.max(1, this.frames.length);
    const sorted = [...this.frames].sort((a, b) => a - b);
    const total = this.frames.reduce((a, b) => a + b, 0);
    // 1 % low: mittlere Bildrate der langsamsten 1 % Bilder
    const worst = sorted.slice(Math.floor(sorted.length * 0.99));
    const worstAvg = worst.length ? worst.reduce((a, b) => a + b, 0) / worst.length : 0;
    const stat = (a: number[]) => {
      const s = [...a].sort((x, y) => x - y);
      return { avg: +(s.reduce((x, y) => x + y, 0) / Math.max(1, s.length)).toFixed(1), p99: +(s[Math.floor(s.length * 0.99)] ?? 0).toFixed(1) };
    };
    const cpu = stat(this.notes.map((x) => x.cpu));
    const gpuMs = this.notes.flatMap((x) => (x.gpu === null ? [] : [x.gpu]));
    const gpu = gpuMs.length ? stat(gpuMs) : null;
    const stalls = findStalls(this.frames, this.notes);
    return {
      ...meta,
      hz: meta.hz ?? 60,
      cpuAvgMs: cpu.avg,
      cpuP99Ms: cpu.p99,
      gpuAvgMs: gpu?.avg ?? null,
      gpuP99Ms: gpu?.p99 ?? null,
      stalls: [...stalls].sort((a, b) => b.ms - a.ms).slice(0, 6),
      stallCount: stalls.length,
      seconds: +(total / 1000).toFixed(1),
      frames: this.frames.length,
      avgFps: total > 0 ? +((this.frames.length * 1000) / total).toFixed(1) : 0,
      low1Fps: worstAvg > 0 ? +(1000 / worstAvg).toFixed(1) : 0,
      p99Ms: +(sorted[Math.floor(sorted.length * 0.99)] ?? 0).toFixed(1),
      maxMs: +(sorted[sorted.length - 1] ?? 0).toFixed(1),
      avgCalls: Math.round(this.calls / n),
      avgTris: Math.round(this.tris / n),
      avgScale: +(this.scale / n).toFixed(2),
      when: new Date().toISOString(),
    };
  }
}

/** Ergebnis als Text zum Kopieren/Teilen */
export function benchText(r: BenchResult) {
  return [
    `PROJECT STRIKE Leistungstest – ${r.map}`,
    `Ø ${r.avgFps} FPS · 1 % low ${r.low1Fps} FPS · p99 ${r.p99Ms} ms · max ${r.maxMs} ms`,
    `${r.frames} Bilder in ${r.seconds} s · Ø ${r.avgCalls} Draw Calls · Ø ${(r.avgTris / 1000).toFixed(0)}k Dreiecke · Auflösung Ø ${Math.round(r.avgScale * 100)} %`,
    `Spielcode Ø ${r.cpuAvgMs} ms (p99 ${r.cpuP99Ms}) · Grafikkarte ${r.gpuAvgMs === null ? 'nicht messbar' : `Ø ${r.gpuAvgMs} ms (p99 ${r.gpuP99Ms})`} · Bildschirm ${r.hz} Hz`,
    r.stallCount ? `Aussetzer: ${r.stallCount} – ${r.stalls.map((s) => `${s.ms} ms bei ${s.at} s (${s.why})`).join('; ')}` : 'Aussetzer: keine',
    ...(r.load ? [loadText(r.load)] : []),
    `Grafik: ${r.gpu} · Fenster ${r.viewport} · Profil ${r.profile}`,
    `Zeitpunkt: ${r.when}`,
  ].join('\n');
}
