import * as THREE from 'three';

/**
 * Bergkette als Kulisse (Frostline): ringförmiges Höhenfeld um die Map statt einzelner Kegel.
 * - Gratrauschen (ridged fBm) für scharfe Kämme und Rinnen, Hüllkurve: innen flach auslaufend, Gipfel im mittleren Band.
 * - Farbe je Ecke nach Hangneigung und Höhe: flache Hänge verschneit, steile Flanken und Grate felsig.
 * - Reine Kulisse ohne Kollision und Schatten; Nebel wird wie bei den Wahrzeichen abgeschwächt, damit die Kette
 *   im Dunst steht statt ganz zu verschwinden.
 */

export interface MountainOptions {
  cx: number;
  cz: number;
  /** innerer und äußerer Radius des Rings */
  r0: number;
  r1: number;
  /** höchste Gipfelhöhe */
  height: number;
  fogDensity: number;
  seed: number;
  /** Richtung (Winkel im Bogenmaß, atan2(z, x)), in der die Kette niedrig bleibt (z. B. Blick auf ein Wahrzeichen) */
  openAt?: number;
  openWidth?: number;
  segments?: number;
  rings?: number;
}

// ---- 2D-Gradientenrauschen (Perlin), deterministisch je Seed
function makeNoise(seed: number) {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0 || 1;
  for (let i = 255; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h: number, x: number, y: number) => {
    switch (h & 7) {
      case 0:
        return x + y;
      case 1:
        return x - y;
      case 2:
        return -x + y;
      case 3:
        return -x - y;
      case 4:
        return x;
      case 5:
        return -x;
      case 6:
        return y;
      default:
        return -y;
    }
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x: number, y: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    const xf = x - xi,
      yf = y - yi;
    const X = xi & 255,
      Y = yi & 255;
    const u = fade(xf),
      v = fade(yf);
    const aa = perm[perm[X] + Y],
      ab = perm[perm[X] + Y + 1],
      ba = perm[perm[X + 1] + Y],
      bb = perm[perm[X + 1] + Y + 1];
    const l1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
    const l2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
    return (l1 + v * (l2 - l1)) * 0.7; // etwa −1..1
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Höhe am Punkt (x, z) relativ zur Mitte – auch für Tests nutzbar. */
export function mountainHeightFn(o: MountainOptions) {
  const n = makeNoise(o.seed);
  const n2 = makeNoise(o.seed * 7 + 3);
  return (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    // Hüllkurve: am Innenrand unter dem Boden, Gipfelband ab ~35 % der Ringbreite
    const w = o.r1 - o.r0;
    let env = smooth(o.r0, o.r0 + w * 0.35, r) * (1 - 0.35 * smooth(o.r0 + w * 0.7, o.r1, r));
    if (o.openAt !== undefined) {
      let d = Math.abs(a - o.openAt);
      if (d > Math.PI) d = Math.PI * 2 - d;
      env *= 0.22 + 0.78 * smooth((o.openWidth ?? 0.45) * 0.5, o.openWidth ?? 0.45, d);
    }
    // großräumige Massive + Gratrauschen
    const mass = 0.55 + 0.45 * n2(x / 260, z / 260);
    let ridge = 0,
      amp = 1,
      f = 1 / 150,
      norm = 0;
    for (let k = 0; k < 5; k++) {
      const v = 1 - Math.abs(n(x * f + k * 17.3, z * f - k * 9.1));
      ridge += v * v * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    ridge /= norm;
    return env * mass * (ridge * 1.25 - 0.08) * o.height - 6;
  };
}

export function buildMountains(o: MountainOptions): { mesh: THREE.Mesh; dispose(): void } {
  const N = o.segments ?? 320,
    M = o.rings ?? 56;
  const h = mountainHeightFn(o);
  const pos = new Float32Array((N + 1) * (M + 1) * 3);
  for (let j = 0; j <= M; j++) {
    // Ringe zum Rand hin weiter auseinander (Nähe = feiner)
    const t = j / M;
    const r = o.r0 + (o.r1 - o.r0) * Math.pow(t, 1.35);
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const k = (j * (N + 1) + i) * 3;
      pos[k] = x;
      pos[k + 1] = h(x, z);
      pos[k + 2] = z;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < M; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i,
        b = a + 1,
        c = a + N + 1,
        d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Naht bei 0/2π: Normalen beider Enden mitteln
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j <= M; j++) {
    const a = j * (N + 1),
      b = a + N;
    const v = new THREE.Vector3(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), nrm.getZ(a) + nrm.getZ(b)).normalize();
    nrm.setXYZ(a, v.x, v.y, v.z);
    nrm.setXYZ(b, v.x, v.y, v.z);
  }
  // Farbe: Schnee auf flachen Hängen, Fels an steilen Flanken; leichte Variation gegen Gleichförmigkeit
  const nz = makeNoise(o.seed * 13 + 5);
  const col = new Float32Array(pos.length);
  const snow = new THREE.Color(0xf1f5fa),
    snowShade = new THREE.Color(0xc9d6e4),
    rock = new THREE.Color(0x4d5560),
    rockLight = new THREE.Color(0x7a828c);
  const c = new THREE.Color();
  for (let v = 0; v < pos.length / 3; v++) {
    const x = pos[v * 3],
      y = pos[v * 3 + 1],
      z = pos[v * 3 + 2];
    const ny = nrm.getY(v);
    const jitter = nz(x / 18, z / 18) * 0.12;
    // je höher, desto mehr Schnee hält auch an steileren Hängen
    const limit = 0.5 + jitter + Math.min(0.12, Math.max(0, y) / 900);
    const s = smooth(limit - 0.05, limit + 0.06, ny);
    c.copy(rock).lerp(rockLight, 0.5 + nz(x / 6, z / 6) * 0.5);
    const sn = snow.clone().lerp(snowShade, 0.5 - nz(x / 40, z / 40) * 0.5);
    c.lerp(sn, s);
    col[v * 3] = c.r;
    col[v * 3 + 1] = c.g;
    col[v * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(o.cx, 0, o.cz);
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  // Nebel abschwächen: aus ~450 m etwa zur Hälfte im Dunst
  const k = Math.min(1, 0.8 / (450 * Math.max(1e-4, o.fogDensity))).toFixed(3);
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', `#ifdef USE_FOG\n  vFogDepth = - mvPosition.z * ${k};\n#endif`);
  };
  mat.customProgramCacheKey = () => 'mountains' + k;
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'backdrop:mountains';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.matrixAutoUpdate = false;
  return {
    mesh,
    dispose() {
      g.dispose();
      mat.dispose();
    },
  };
}
