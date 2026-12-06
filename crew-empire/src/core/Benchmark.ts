// Leistungstest: eine feste Strecke (Innenstadt im Auto, Strandpromenade bei Sonnenuntergang,
// Kreuzung bei Nacht zu Fuß) mit Messung von Bildrate, CPU-Zeit, GPU-Zeit (falls das Gerät es
// unterstützt), Draw Calls und Dreiecken. Danach gibt es eine Empfehlung für die Grafikstufe.
import { QUALITY_LABEL, QUALITY_ORDER, type QualityLevel } from '../config';

/** GPU-Zeit pro Bild über EXT_disjoint_timer_query_webgl2 (nicht auf allen Geräten verfügbar) */
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private pending: WebGLQuery[] = [];
  private active: WebGLQuery | null = null;
  /** zuletzt gemessene GPU-Zeit in ms (oder -1) */
  last = -1;

  constructor(private gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  get supported(): boolean {
    return !!this.ext;
  }

  begin(): void {
    if (!this.ext || this.active || this.pending.length > 4) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.active = q;
  }

  end(): void {
    if (!this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.active);
    this.active = null;
    this.poll();
  }

  private poll(): void {
    const gl = this.gl;
    while (this.pending.length) {
      const q = this.pending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(this.ext!.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      if (!disjoint) this.last = ns / 1e6;
      gl.deleteQuery(q);
      this.pending.shift();
    }
  }
}

export interface BenchPhase {
  name: string;
  /** Dauer in Sekunden */
  dur: number;
  /** wird einmal beim Start der Phase aufgerufen */
  enter(): void;
  /** jedes Bild: t = 0..1 innerhalb der Phase */
  step(t: number, dt: number): void;
}

export interface BenchResult {
  quality: QualityLevel;
  fps: number;
  /** Bildrate der langsamsten 1 % der Bilder */
  low1: number;
  cpuMs: number;
  gpuMs: number | null;
  calls: number;
  triangles: number;
  frames: number;
  phases: { name: string; fps: number; cpuMs: number }[];
  recommend: QualityLevel;
}

interface Sample { dt: number; cpu: number; gpu: number; calls: number; tris: number }

export class Benchmark {
  private phase = -1;
  private t = 0;
  private samples: Sample[][] = [];
  private banner: HTMLDivElement;

  constructor(private phases: BenchPhase[], private quality: QualityLevel, private onDone: (r: BenchResult) => void) {
    this.banner = document.createElement('div');
    this.banner.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:60;padding:8px 16px;border-radius:12px;'
      + 'background:rgba(10,10,16,.82);color:#fff;font:600 14px system-ui,sans-serif;pointer-events:none';
    document.body.appendChild(this.banner);
    this.next();
  }

  private next(): void {
    this.phase++;
    this.t = 0;
    if (this.phase >= this.phases.length) return this.finish();
    this.samples.push([]);
    this.phases[this.phase].enter();
  }

  /** vor der Spiellogik: Kamera/Auto auf der Strecke bewegen */
  step(dt: number): void {
    if (this.phase >= this.phases.length) return;
    const p = this.phases[this.phase];
    this.t += dt;
    p.step(Math.min(1, this.t / p.dur), dt);
    const left = this.phases.slice(this.phase).reduce((a, q) => a + q.dur, 0) - this.t;
    this.banner.textContent = `Leistungstest läuft … ${p.name} · noch ${Math.max(0, Math.ceil(left))} s`;
  }

  /** nach dem Rendern: Messwerte des Bildes */
  sample(dt: number, cpu: number, gpu: number, calls: number, tris: number): void {
    if (this.phase < 0 || this.phase >= this.phases.length) return;
    // erste Sekunde jeder Phase verwerfen (Teleport, Nachladen von Shadern)
    if (this.t > 1) this.samples[this.phase].push({ dt, cpu, gpu, calls, tris });
    if (this.t >= this.phases[this.phase].dur) this.next();
  }

  get running(): boolean {
    return this.phase < this.phases.length;
  }

  private finish(): void {
    this.banner.remove();
    const all = this.samples.flat();
    const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    const dts = all.map((s) => s.dt).sort((a, b) => a - b);
    const fps = 1 / Math.max(1e-4, avg(dts));
    const p99 = dts[Math.min(dts.length - 1, Math.floor(dts.length * 0.99))] ?? 0;
    const gpus = all.map((s) => s.gpu).filter((g) => g >= 0);
    const idx = QUALITY_ORDER.indexOf(this.quality);
    const low1 = 1 / Math.max(1e-4, p99);
    let rec = this.quality;
    if ((fps < 28 || low1 < 18) && idx > 0) rec = QUALITY_ORDER[idx - 1];
    else if (fps > 57 && low1 > 42 && idx < QUALITY_ORDER.length - 1) rec = QUALITY_ORDER[idx + 1];
    const r: BenchResult = {
      quality: this.quality,
      fps,
      low1,
      cpuMs: avg(all.map((s) => s.cpu)),
      gpuMs: gpus.length ? avg(gpus) : null,
      calls: Math.round(avg(all.map((s) => s.calls))),
      triangles: Math.round(avg(all.map((s) => s.tris))),
      frames: all.length,
      phases: this.samples.map((list, i) => ({ name: this.phases[i].name, fps: 1 / Math.max(1e-4, avg(list.map((s) => s.dt))), cpuMs: avg(list.map((s) => s.cpu)) })),
      recommend: rec,
    };
    this.onDone(r);
  }
}

/** Ergebnis-Fenster (deutsch). `apply` wird mit der empfohlenen Stufe aufgerufen. */
export function showBenchResult(r: BenchResult, apply: (q: QualityLevel) => void): void {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.55);'
    + 'font:15px system-ui,sans-serif;color:#fff';
  const f = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
  const verdict = r.fps >= 55 ? 'Läuft sehr flüssig.' : r.fps >= 40 ? 'Läuft flüssig.' : r.fps >= 28 ? 'Spielbar, aber nicht ganz flüssig.' : r.quality === 'low' ? 'Ruckelt – das Gerät ist für dieses Spiel sehr knapp.' : 'Ruckelt – eine niedrigere Stufe ist besser.';
  const bound = r.gpuMs !== null ? (r.gpuMs > r.cpuMs * 1.2 ? 'Die Grafikkarte bremst (Auflösung, Schatten, Effekte).' : r.cpuMs > r.gpuMs * 1.2 ? 'Der Prozessor bremst (Figuren, Verkehr, Logik).' : 'Prozessor und Grafik sind ähnlich ausgelastet.') : '';
  el.innerHTML = `<div style="background:#14141c;border-radius:18px;padding:20px 24px;max-width:440px;width:90%;box-shadow:0 10px 40px rgba(0,0,0,.5)">
    <h3 style="margin:0 0 4px;font-size:19px">Leistungstest – Ergebnis</h3>
    <p style="margin:0 0 12px;opacity:.75">Grafikstufe „${QUALITY_LABEL[r.quality]}“ · ${r.frames} Bilder gemessen</p>
    <div style="display:grid;grid-template-columns:1fr auto;gap:4px 16px">
      <span>Bildrate (Durchschnitt)</span><b>${f(r.fps)} FPS</b>
      <span>Langsamste 1 %</span><b>${f(r.low1)} FPS</b>
      <span>CPU-Zeit pro Bild</span><b>${f(r.cpuMs, 1)} ms</b>
      <span>GPU-Zeit pro Bild</span><b>${r.gpuMs !== null ? f(r.gpuMs, 1) + ' ms' : 'vom Gerät nicht messbar'}</b>
      <span>Draw Calls / Dreiecke</span><b>${f(r.calls)} / ${f(r.triangles / 1000)} Tsd.</b>
      ${r.phases.map((p) => `<span style="opacity:.7">· ${p.name}</span><span style="opacity:.7">${f(p.fps)} FPS · ${f(p.cpuMs, 1)} ms</span>`).join('')}
    </div>
    <p style="margin:12px 0 0">${verdict} ${bound}</p>
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
      ${r.recommend !== r.quality ? `<button data-b="apply" style="flex:1;padding:10px;border:0;border-radius:10px;background:#ff3d8b;color:#fff;font-weight:700">Auf „${QUALITY_LABEL[r.recommend]}“ stellen</button>` : ''}
      <button data-b="close" style="flex:1;padding:10px;border:0;border-radius:10px;background:#2a2a36;color:#fff;font-weight:700">Schließen</button>
    </div></div>`;
  document.body.appendChild(el);
  el.querySelector('[data-b="apply"]')?.addEventListener('click', () => { apply(r.recommend); el.remove(); });
  el.querySelector('[data-b="close"]')?.addEventListener('click', () => el.remove());
}
