/**
 * Berechnet die Bergkette hinter einer Karte voraus: npx tsx tools/backdrop/mountains.ts [frostline|terrarium]
 * (python3 mit Pillow für das JPEG; VORSCHAU=1 rechnet klein und schnell)
 *
 * 1. Gebirge heben und vom Wasser zerschneiden lassen (Fluss-Erosion nach Braun und Willett, vom groben zum feinen
 *    Gitter): Jede Stelle entwässert zur tiefsten Nachbarin, je mehr Fläche dahinter liegt, desto tiefer die Rinne.
 *    So entstehen Grate, Rinnen und Täler wie in echt statt Rauschhügeln.
 * 2. Schnee nach Hangneigung, Mulden und Gesteinsbändern, darunter Fels; auf Terrarium Wald und Almwiesen, Schnee nur oben.
 * 3. Sonne mit Schattenwurf, Himmelslicht mit Verdeckung fest einrechnen (die Sonne steht auf der Map still).
 * Ergebnis: Höhengitter und Bild in Polarkoordinaten um die Map (Format: mountains.ts im Web-Paket).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { getMap, hash32 } from '../../packages/shared/src/index';
import { landmarkPlacement } from '../../apps/web/src/game/render/landmarks';
import { makeNoise, MOUNTAIN_LIGHT, MOUNTAIN_RING, type MountainFile } from '../../apps/web/src/game/render/mountains';
import { lightSetup, themeFor } from '../../apps/web/src/game/render/themes';

const SMALL = process.env.VORSCHAU === '1';
const MAP = isMainThread ? (process.argv[2] ?? 'frostline') : (workerData as { map: string }).map;
/** Sommerliche Berge: Wald unten, Wiesen darüber, Fels, Schnee erst nahe den Gipfeln */
const GREEN = MAP === 'terrarium';
const map = getMap(MAP);
const T = themeFor(map),
  L = lightSetup(map);
const { min, max } = map.bounds;
const cx = (min.x + max.x) / 2,
  cz = (min.z + max.z) / 2,
  half = Math.max(max.x - min.x, max.z - min.z) / 2;
const R0 = half + MOUNTAIN_RING.inner,
  R1 = half + MOUNTAIN_RING.outer;
const HEIGHT = GREEN ? 215 : 260,
  BASE = -6;
const SIDE = 2 * (R1 + 16);
const lm = landmarkPlacement(map.theme, cx, cz);
const OPEN = lm ? Math.atan2(lm.z - cz, lm.x - cx) : undefined;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const seed = hash32(MAP.length, 4242);
const nA = makeNoise(seed),
  nB = makeNoise(seed * 7 + 3),
  nC = makeNoise(seed * 13 + 5);

/** Hebung 0 … 1: innen null, Gipfelband in der Mitte des Rings, zum Wahrzeichen hin niedrig */
function uplift(x: number, z: number) {
  const r = Math.hypot(x, z),
    a = Math.atan2(z, x);
  const w = R1 - R0;
  // Der Fuß springt vor und zurück, sonst steht die Kette wie eine Mauer da
  const foot = R0 + w * (0.06 + 0.12 * (nA(Math.cos(a) * 2.3, Math.sin(a) * 2.3) + 0.6));
  let env = smooth(foot, foot + w * 0.16, r) * (1 - 0.6 * smooth(R0 + w * 0.8, R1, r));
  if (OPEN !== undefined) {
    let d = Math.abs(a - OPEN);
    if (d > Math.PI) d = Math.PI * 2 - d;
    env *= 0.1 + 0.9 * smooth(0.3, 0.75, d);
  }
  const mass = 0.62 + 0.6 * nB(x / 170, z / 170) + 0.22 * nC(x / 60, z / 60);
  return env * Math.max(0.12, mass);
}

/** Hebung und Fluss-Erosion auf einem n×n-Gitter, `it` Schritte */
function erode(h: Float32Array, n: number, it: number) {
  const N = n * n,
    cell = SIDE / n;
  const K = 0.09,
    LIFT = 8;
  const U = new Float32Array(N),
    tan = new Float32Array(N);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell - SIDE / 2,
        z = (j + 0.5) * cell - SIDE / 2;
      const edge = i < 2 || j < 2 || i > n - 3 || j > n - 3;
      U[j * n + i] = edge || Math.hypot(x, z) < R0 ? 0 : uplift(x, z);
      // Härte des Gesteins: flachere und steilere Partien (51° … 69°)
      tan[j * n + i] = (GREEN ? 0.72 : 1.25) + 1.3 * smooth(-0.5, 0.6, nC(x / 38 + 9, z / 38 + 9) * 0.7 + nA(x / 11, z / 11) * 0.3);
    }
  const rcv = new Int32Array(N),
    len = new Float32Array(N),
    first = new Int32Array(N + 1),
    don = new Int32Array(N),
    order = new Int32Array(N),
    todo = new Int32Array(N),
    area = new Float32Array(N);
  const D = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1],
    DL = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2].map((v) => v * cell);
  let s = 12345;
  for (let step = 0; step < it; step++) {
    for (let p = 0; p < N; p++) {
      rcv[p] = p;
      if (U[p] === 0) continue;
      let best = 0;
      for (let k = 0; k < 8; k++) {
        // etwas Zufall gegen die acht Vorzugsrichtungen des Gitters
        s = (Math.imul(s, 1664525) + 1013904223) | 0;
        const g = ((h[p] - h[p + D[k]]) / DL[k]) * (0.75 + 0.5 * ((s >>> 8) / 16777216));
        if (g > best) {
          best = g;
          rcv[p] = p + D[k];
          len[p] = DL[k];
        }
      }
    }
    // Reihenfolge von den Mündungen aufwärts
    first.fill(0);
    for (let p = 0; p < N; p++) if (rcv[p] !== p) first[rcv[p] + 1]++;
    for (let p = 0; p < N; p++) first[p + 1] += first[p];
    const at = first.slice(0, N);
    for (let p = 0; p < N; p++) if (rcv[p] !== p) don[at[rcv[p]]++] = p;
    let m = 0;
    for (let p = 0; p < N; p++) {
      if (rcv[p] !== p) continue;
      let q = 0;
      todo[q++] = p;
      while (q) {
        const c = todo[--q];
        order[m++] = c;
        for (let k = first[c]; k < first[c + 1]; k++) todo[q++] = don[k];
      }
    }
    area.fill(cell * cell);
    for (let k = N - 1; k >= 0; k--) {
      const p = order[k];
      if (rcv[p] !== p) area[rcv[p]] += area[p];
    }
    for (let k = 0; k < N; k++) {
      const p = order[k];
      if (U[p] === 0) {
        h[p] = BASE;
        continue;
      }
      const up = h[p] + U[p] * LIFT;
      if (rcv[p] === p) {
        h[p] = up;
        continue;
      }
      const f = (K * Math.sqrt(area[p])) / len[p],
        hr = h[rcv[p]];
      h[p] = Math.min((up + f * hr) / (1 + f), hr + tan[p] * len[p]);
    }
    // Hangkriechen: rundet Kanten von einer Zelle Breite
    if (step % 2 === 0 || step === it - 1) {
      let prev = h.slice(0, n);
      for (let j = 1; j < n - 1; j++) {
        const row = h.slice(j * n, j * n + n);
        for (let i = 1; i < n - 1; i++) {
          const p = j * n + i;
          if (U[p]) h[p] += 0.12 * (prev[i] + h[p + n] + row[i - 1] + row[i + 1] - 4 * row[i]);
        }
        prev = row;
      }
    }
  }
  return area;
}

function resample(h: Float32Array, n: number) {
  const o = new Float32Array(n * n * 4),
    m = n * 2;
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) o[j * m + i] = bil(h, n, (i + 0.5) / 2 - 0.5, (j + 0.5) / 2 - 0.5);
  return o;
}
function bil(g: Float32Array, n: number, x: number, y: number) {
  x = Math.min(n - 1.001, Math.max(0, x));
  y = Math.min(n - 1.001, Math.max(0, y));
  const i = x | 0,
    j = y | 0,
    u = x - i,
    v = y - j,
    p = j * n + i;
  return (g[p] * (1 - u) + g[p + 1] * u) * (1 - v) + (g[p + n] * (1 - u) + g[p + n + 1] * u) * v;
}

const SUN = L.sunDir;
const lin = (hex: number) => [16, 8, 0].map((s) => Math.pow(((hex >> s) & 255) / 255, 2.2));

interface Job {
  map: string;
  n: number;
  h: SharedArrayBuffer;
  area: SharedArrayBuffer;
  sun: SharedArrayBuffer;
  sky: SharedArrayBuffer;
  img: SharedArrayBuffer;
  next: SharedArrayBuffer;
  W: number;
  H: number;
}

/** Schatten und Himmelslicht je Gitterzelle (Zeile) */
function lightRow(J: Job, j: number) {
  const { n } = J,
    cell = SIDE / n;
  const h = new Float32Array(J.h),
    sun = new Float32Array(J.sun),
    sky = new Float32Array(J.sky);
  const sl = Math.hypot(SUN[0], SUN[2]),
    sx = SUN[0] / sl,
    sz = SUN[2] / sl,
    st = SUN[1] / sl;
  for (let i = 0; i < n; i++) {
    const p = j * n + i,
      y = h[p];
    let v = 1;
    for (let d = 1.5; d < 420 / cell && v > 0; d *= 1.06, d += 0.4) {
      const x = i + sx * d,
        z = j + sz * d;
      if (x < 0 || z < 0 || x > n - 1 || z > n - 1) break;
      const up = y + st * d * cell;
      if (up > HEIGHT * 1.3) break;
      v = Math.min(v, 0.5 + (up - bil(h, n, x, z)) / (0.05 * d * cell + 0.6));
    }
    sun[p] = Math.max(0, v);
    // Himmel: Horizontwinkel in 12 Richtungen
    let o = 0;
    for (let k = 0; k < 12; k++) {
      const a = ((k + 0.5) / 12) * Math.PI * 2,
        dx = Math.cos(a),
        dz = Math.sin(a);
      let t = 0;
      for (let d = 2; d * cell < 130; d *= 1.55) {
        const x = i + dx * d,
          z = j + dz * d;
        if (x < 0 || z < 0 || x > n - 1 || z > n - 1) break;
        t = Math.max(t, (bil(h, n, x, z) - y) / (d * cell));
      }
      o += 1 - t / Math.sqrt(1 + t * t);
    }
    sky[p] = o / 12;
  }
}

const n3 = (() => {
  // räumliches Rauschen aus drei ebenen Schnitten: reicht für Körnung und spart Rechenzeit
  const a = makeNoise(seed + 71),
    b = makeNoise(seed + 72),
    c = makeNoise(seed + 73);
  return (x: number, y: number, z: number) => (a(x + 3.1, y) + b(z + 7.7, y + 5.2) + c(x - 2.3, z + 1.9)) * 0.62;
})();

const SNOW = [0.84, 0.88, 0.93],
  GRASS = [0.125, 0.165, 0.045],
  FOREST = [0.028, 0.052, 0.018],
  ROCK_A = [0.095, 0.095, 0.1],
  ROCK_B = [0.25, 0.235, 0.225];
const SUNC = lin(T.sunColor).map((v) => v * L.sunIntensity),
  SKYC = lin(T.hemiSky).map((v, k) => v * T.hemiIntensity * [0.92, 1.02, 1.2][k]),
  GNDC = lin(T.hemiGround).map((v) => v * T.hemiIntensity * 0.55);

/** Farbe einer Bildzeile (r wächst mit der Zeile, Winkel mit der Spalte) */
function paintRow(J: Job, row: number) {
  const { n, W, H } = J,
    cell = SIDE / n;
  const h = new Float32Array(J.h),
    area = new Float32Array(J.area),
    sun = new Float32Array(J.sun),
    sky = new Float32Array(J.sky),
    img = new Uint8Array(J.img);
  const r = R0 + (R1 - R0) * ((row + 0.5) / H);
  const e = 0.9;
  for (let i = 0; i < W; i++) {
    const a = ((i + 0.5) / W) * Math.PI * 2;
    const x = Math.cos(a) * r,
      z = Math.sin(a) * r;
    const gx = (x + SIDE / 2) / cell - 0.5,
      gz = (z + SIDE / 2) / cell - 0.5;
    const s = e / cell;
    const y = bil(h, n, gx, gz),
      hx0 = bil(h, n, gx - s, gz),
      hx1 = bil(h, n, gx + s, gz),
      hz0 = bil(h, n, gx, gz - s),
      hz1 = bil(h, n, gx, gz + s);
    let nx = (hx0 - hx1) / (2 * e),
      nz = (hz0 - hz1) / (2 * e);
    const steep = Math.hypot(nx, nz);
    // Mulde (+) oder Grat (−) aus dem Mittel der weiteren Umgebung
    const w = 5 / cell;
    const bowl = (bil(h, n, gx - w, gz) + bil(h, n, gx + w, gz) + bil(h, n, gx, gz - w) + bil(h, n, gx, gz + w)) / 4 - y;
    // Gesteinsbänder: schräg gelagert, leicht gewellt
    const lay = y + 0.22 * x - 0.12 * z + 5 * nB(x / 45, z / 45);
    const band = nA(lay * 0.16, 3.3) * 0.6 + nA(lay * 0.55, x / 60) * 0.4,
      bandF = nC(lay * 1.35, x / 25);
    const c0 = n3(x / 5.5, y / 5.5, z / 5.5),
      c1 = n3(x / 1.9, y / 1.9, z / 1.9),
      c2 = n3(x / 0.75, y / 0.75, z / 0.75);
    const flow = Math.log10(Math.max(1, bil(area, n, gx, gz) / 6));
    // Schnee hält auf flachen Hängen, in Mulden, Rinnen und auf den Absätzen der Bänder
    const hold = 1.55 + 0.3 * c0 + 0.16 * c1 + 0.09 * c2 + 0.16 * Math.max(-1.5, Math.min(1.5, bowl)) + 0.1 * flow + 0.34 * bandF + 0.16 * band + 0.0009 * Math.max(0, y);
    const line = GREEN ? smooth(120, 165, y + 16 * c0 + 14 * bowl) : 1;
    const snow = smooth(-0.07, 0.07, hold - steep) * line;
    // Wiese hält auf mäßig steilen Hängen, Wald darunter in Gruppen und entlang der Rinnen
    const meadow = GREEN ? smooth(-0.14, 0.14, 1.32 + 0.26 * c0 + 0.12 * c1 + 0.12 * bowl - steep) * (1 - smooth(95, 150, y + 14 * c0)) : 0;
    const wood = GREEN ? smooth(-0.08, 0.1, 1.62 + 0.3 * c0 + 0.1 * flow - steep) * (1 - smooth(62, 112, y + 26 * nB(x / 34, z / 34) + 8 * c0)) * smooth(-0.42, -0.12, nC(x / 26, z / 26) + 0.12 * flow + 0.25 * c0) : 0;
    const crown = GREEN ? nA(x / 2.3 + 40 + 0.4 * y, z / 2.3) * 0.65 + nC(x / 1.1, z / 1.1 + 0.6 * y) * 0.45 : 0;
    // Fels ist rau, Schnee fast glatt
    const rough = (1 - snow) * (0.75 - 0.5 * meadow * (1 - wood) + 0.55 * wood) + 0.07;
    nx += rough * (0.9 * n3(x / 2.6 + 11, y / 2.6, z / 2.6) + 0.8 * n3(x / 0.95 + 5, y / 0.95, z / 0.95) + 0.25 * bandF);
    nz += rough * (0.9 * n3(x / 2.6, y / 2.6 + 23, z / 2.6) + 0.8 * n3(x / 0.95, y / 0.95 + 9, z / 0.95) + 0.25 * bandF);
    const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz),
      ny = l;
    nx *= l;
    nz *= l;
    const dot = nx * SUN[0] + ny * SUN[1] + nz * SUN[2];
    const lit = Math.max(0, snow > 0.5 || wood > 0.5 ? (dot + 0.08) / 1.08 : dot) * bil(sun, n, gx, gz);
    const open = bil(sky, n, gx, gz) * (1 - 0.35 * (1 - snow) * smooth(0, 0.7, -c1 - 0.4 * c2));
    const tone = Math.min(1, Math.max(0, 0.42 + 0.55 * band + 0.25 * c0 + 0.18 * c2));
    for (let k = 0; k < 3; k++) {
      const rock = ROCK_A[k] + (ROCK_B[k] - ROCK_A[k]) * tone;
      let ground = rock + (GRASS[k] * (0.85 + 0.35 * c0 + 0.2 * c2) - rock) * meadow;
      ground += (FOREST[k] * Math.max(0.25, 0.95 + 0.9 * crown + 0.3 * c0) - ground) * wood;
      const alb = ground + (SNOW[k] * (0.97 + 0.05 * c0) - ground) * snow;
      const E = SUNC[k] * lit + (GNDC[k] + (SKYC[k] - GNDC[k]) * (ny * 0.5 + 0.5)) * open + 0.12 * GNDC[k];
      img[(row * W + i) * 3 + k] = Math.round(255 * Math.pow(Math.min(1, (alb * E) / Math.PI / MOUNTAIN_LIGHT), 1 / 2.2));
    }
  }
}

if (!isMainThread) {
  const J = workerData as Job & { phase: 'light' | 'paint' };
  const next = new Int32Array(J.next),
    rows = J.phase === 'light' ? J.n : J.H;
  for (let k = Atomics.add(next, 0, 1); k < rows; k = Atomics.add(next, 0, 1)) (J.phase === 'light' ? lightRow : paintRow)(J, k);
  parentPort!.postMessage('fertig');
} else void main();

async function parallel(J: Job, phase: 'light' | 'paint') {
  new Int32Array(J.next)[0] = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(4, availableParallelism()) },
      () =>
        new Promise<void>((res, rej) => {
          const w = new Worker(new URL(import.meta.url), { workerData: { ...J, phase }, execArgv: ['--import', 'tsx'] });
          w.once('message', () => res());
          w.once('error', rej);
        }),
    ),
  );
}

async function main() {
  const t0 = Date.now(),
    say = (m: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)} s  ${m}`);
  let n = 256;
  let h: Float32Array = new Float32Array(n * n).map((_, p) => BASE + 0.5 * (hash32(p, 5) / 4294967296));
  let area: Float32Array = erode(h, n, 260);
  for (const it of SMALL ? [90, 30] : [90, 40, 14]) {
    h = resample(h, n);
    n *= 2;
    area = erode(h, n, it);
    say(`Gitter ${n}², höchster Gipfel ${h.reduce((a, b) => Math.max(a, b), -99).toFixed(0)} m`);
  }
  // auf die vorgesehene Höhe bringen (ändert auch die Hangneigung, deshalb nur wenig)
  const top = h.reduce((a, b) => Math.max(a, b), -99),
    k = Math.min(1.25, Math.max(0.8, HEIGHT / top));
  for (let p = 0; p < h.length; p++) h[p] = BASE + (h[p] - BASE) * k;
  say(`Faktor ${k.toFixed(2)}`);

  const [W, H] = SMALL ? [4096, 768] : [8192, 1536];
  const share = (a: Float32Array) => {
    const b = new SharedArrayBuffer(a.byteLength);
    new Float32Array(b).set(a);
    return b;
  };
  const J: Job = { map: MAP, n, h: share(h), area: share(area), sun: new SharedArrayBuffer(h.byteLength), sky: new SharedArrayBuffer(h.byteLength), img: new SharedArrayBuffer(W * H * 3), next: new SharedArrayBuffer(4), W, H };
  await parallel(J, 'light');
  say('Licht');
  await parallel(J, 'paint');
  say('Bild');

  const { segments, rings } = MOUNTAIN_RING;
  const grid = new Int16Array((segments + 1) * (rings + 1));
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= segments; i++) {
      const a = ((i % segments) / segments) * Math.PI * 2,
        r = R0 + ((R1 - R0) * j) / rings;
      grid[j * (segments + 1) + i] = Math.round(100 * bil(h, n, (Math.cos(a) * r + SIDE / 2) / (SIDE / n) - 0.5, (Math.sin(a) * r + SIDE / 2) / (SIDE / n) - 0.5));
    }
  const py = spawnSync('python3', ['-I', '-c', `import sys\nfrom PIL import Image\nImage.MAX_IMAGE_PIXELS=None\nim=Image.frombytes('RGB',(${W},${H}),sys.stdin.buffer.read())\nim.save(sys.stdout.buffer,'JPEG',quality=84,optimize=True,subsampling=2)`], { input: Buffer.from(J.img), maxBuffer: 1 << 28 });
  if (py.status !== 0) throw new Error(py.stderr.toString());
  const file: MountainFile = { v: 1, segments, rings, r0: R0, r1: R1, open: OPEN === undefined ? null : +OPEN.toFixed(3), heights: Buffer.from(grid.buffer).toString('base64') };
  const dir = process.env.ZIEL ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../apps/web/public/assets/backdrop');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${MAP}.json`), JSON.stringify(file));
  writeFileSync(path.join(dir, `${MAP}.jpg`), py.stdout);
  if (process.env.BILD) writeFileSync(process.env.BILD, py.stdout);
  say(`${MAP}.json ${((JSON.stringify(file).length + py.stdout.length) / 1e6).toFixed(2)} MB`);
}
