/**
 * Rechenzeit der Grafikkarte je Bild (EXT_disjoint_timer_query_webgl2). Nicht jeder Browser gibt sie her, dann bleibt
 * `ms` null. Das Ergebnis kommt einige Bilder später, gewartet wird nie.
 */
export class GpuTimer {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private free: WebGLQuery[] = [];
  private open: WebGLQuery[] = [];
  private running = false;
  /** zuletzt gemessenes Bild in ms */
  ms: number | null = null;

  constructor(private gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.ext;
  }

  get supported() {
    return this.ext !== null;
  }

  begin() {
    if (!this.ext || this.running || this.open.length > 6) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open.push(q);
    this.running = true;
  }

  end() {
    if (!this.ext || !this.running) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.running = false;
  }

  /** Fertige Messungen abholen; true, wenn `ms` neu ist */
  poll(): boolean {
    if (!this.ext) return false;
    const gl = this.gl;
    let fresh = false;
    while (this.open.length > (this.running ? 1 : 0)) {
      const q = this.open[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.open.shift();
      // „disjoint“: Takt der Karte hat gewechselt, der Wert ist unbrauchbar
      if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
        this.ms = Number(gl.getQueryParameter(q, gl.QUERY_RESULT)) / 1e6;
        fresh = true;
      }
      this.free.push(q);
    }
    return fresh;
  }

  dispose() {
    for (const q of [...this.free, ...this.open]) this.gl.deleteQuery(q);
    this.free = [];
    this.open = [];
  }
}
