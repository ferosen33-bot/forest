// Sammelt viele Quader/Flächen in EINER Geometrie → ein einziger Draw Call pro Material.
// Das ist der wichtigste Performance-Trick für eine große Stadt auf dem Handy.
import * as THREE from 'three';

export class GeometryBucket {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  private col: number[] = [];
  private color: [number, number, number] = [1, 1, 1];
  private hasColor = false;

  /** Farbe für alle folgenden Flächen (Vertex-Farbe, multipliziert mit der Textur). */
  setColor(c: THREE.Color | null): void {
    if (c) {
      this.color = [c.r, c.g, c.b];
      this.hasColor = true;
    } else this.color = [1, 1, 1];
  }

  /** Viereck a→b→c→d gegen den Uhrzeigersinn (von vorne gesehen). */
  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    n: [number, number, number],
    u0: number, v0: number, u1: number, v1: number,
  ): void {
    const base = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) {
      this.nor.push(...n);
      this.col.push(...this.color);
    }
    this.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * Senkrechte Wand von (x0,z0) nach (x1,z1), von außen gesehen links→rechts.
   * UVs in Metern / Kachelgröße, damit Fenster auf jeder Wand gleich groß sind.
   */
  wall(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number,
    tileW: number, tileH: number, uOffset = 0, vOffset = 0): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    // Normale zeigt nach außen (zur Vorderseite der Dreiecke, also zum Betrachter)
    const nx = -(z1 - z0) / len;
    const nz = (x1 - x0) / len;
    this.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], [nx, 0, nz],
      uOffset, vOffset, uOffset + len / tileW, vOffset + (y1 - y0) / tileH);
  }

  /** Waagerechte Fläche nach oben (Dach, Boden). */
  top(cx: number, cz: number, w: number, d: number, y: number, tile: number): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0],
      x0 / tile, -z1 / tile, x1 / tile, -z0 / tile);
  }

  /**
   * Fläche, die einem Höhenverlauf folgt (Landstraße über Hügel): Raster aus Vierecken mit
   * höchstens `step` Metern Kantenlänge, Höhe und Normale aus `y(x, z)`.
   */
  drape(x0: number, z0: number, x1: number, z1: number, tile: number, y: (x: number, z: number) => number, step = 4, lift = 0): void {
    const nx = Math.max(1, Math.ceil((x1 - x0) / step)), nz = Math.max(1, Math.ceil((z1 - z0) / step));
    const P = (x: number, z: number): [number, number, number] => [x, y(x, z) + lift, z];
    const N = (x: number, z: number): [number, number, number] => {
      const e = 1.5;
      const dx = (y(x + e, z) - y(x - e, z)) / (2 * e), dz = (y(x, z + e) - y(x, z - e)) / (2 * e);
      const l = Math.hypot(dx, 1, dz);
      return [-dx / l, 1 / l, -dz / l];
    };
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const xa = x0 + ((x1 - x0) * a) / nx, xb = x0 + ((x1 - x0) * (a + 1)) / nx;
      const za = z0 + ((z1 - z0) * b) / nz, zb = z0 + ((z1 - z0) * (b + 1)) / nz;
      this.quad(P(xa, zb), P(xb, zb), P(xb, za), P(xa, za), N((xa + xb) / 2, (za + zb) / 2),
        xa / tile, -zb / tile, xb / tile, -za / tile);
    }
  }

  /** Waagerechte Fläche nach unten (Unterseite auskragender Platten). */
  bottom(cx: number, cz: number, w: number, d: number, y: number): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, -1, 0], 0, 0, w / 4, d / 4);
  }

  /** Quader ohne Unterseite. */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, tile = 4): void {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.wall(x0, z1, x1, z1, y0, y1, tile, tile);
    this.wall(x1, z1, x1, z0, y0, y1, tile, tile);
    this.wall(x1, z0, x0, z0, y0, y1, tile, tile);
    this.wall(x0, z0, x0, z1, y0, y1, tile, tile);
    this.top(cx, cz, w, d, y1, tile);
  }

  get colored(): boolean {
    return this.hasColor;
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.hasColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}
