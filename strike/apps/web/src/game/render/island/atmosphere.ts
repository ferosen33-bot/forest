/**
 * Farbe des Himmels, gerechnet aus der Luft selbst: Streuung an Luftteilchen (blau), an Dunst (weißer Hof um die Sonne),
 * Ozon (tiefes Blau in der Dämmerung) und mehrfach gestreutes Licht. Verfahren: S. Hillaire, „A Scalable and Production
 * Ready Sky and Atmosphere Rendering Technique“ (2020), hier als Tabelle über den Sonnenstand, einmal beim Laden gerechnet.
 *
 * Alles in km. Die Tabelle gilt für jede Himmelsrichtung, gemessen ab der Sonne; die Helligkeit jeder Ebene ist auf
 * Einstrahlung 1 gebracht, wie hell der Himmel wirklich ist, legt der Tageslauf fest (dayCycle.ts).
 */
const RG = 6360,
  RT = 6460;
const RAY = [0.005802, 0.013558, 0.0331],
  MIE_S = 0.0062,
  MIE_A = 0.0009,
  OZONE = [0.00065, 0.001881, 0.000085];
const HR = 8,
  HM = 1.2;
const ALBEDO = 0.12;
const PI = Math.PI;

/** Sonnenstände der Tabelle in Grad: um den Horizont herum dicht. Tiefer bleibt nur ein roter Strich am Horizont, der mit der letzten Ebene verblasst */
export const SUN_ELS = [-10.5, -9, -7.5, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4.5, 6, 8, 10.5, 13.5, 17, 21, 26, 32, 39, 47, 56, 65, 75];
/** Spalten: Azimut ab der Sonne (0 … 180°); Zeilen: Höhe über dem Horizont, unten feiner */
export const SKY_W = 24,
  SKY_H = 40;
export const MIE_G = 0.78;

// Durchlässigkeit bis zum Rand der Luft: nach Höhe und Richtung
const TN = 40,
  TM = 192;
const trans = new Float32Array(TN * TM * 3);
const muOf = (j: number) => {
  // Richtungen um den Horizont dicht: x in −1 … 1, mu = x·|x|
  const x = (j / (TM - 1)) * 2 - 1;
  return x * Math.abs(x);
};
const hOf = (i: number) => (i / (TN - 1)) ** 2 * (RT - RG);
let ready = false;

function density(h: number): [number, number, number] {
  return [Math.exp(-h / HR), Math.exp(-h / HM), Math.max(0, 1 - Math.abs(h - 25) / 15)];
}
/** Strecke bis zum Rand der Luft bzw. zum Boden (negativ, wenn kein Boden) */
const toTop = (r: number, mu: number) => -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT));
const toGround = (r: number, mu: number) => {
  const d = r * r * (mu * mu - 1) + RG * RG;
  return mu < 0 && d >= 0 ? -r * mu - Math.sqrt(d) : -1;
};

function buildTrans() {
  for (let i = 0; i < TN; i++) {
    const r = RG + Math.max(0.001, hOf(i));
    for (let j = 0; j < TM; j++) {
      const mu = muOf(j),
        len = toTop(r, mu),
        N = 40;
      let a = 0,
        b = 0,
        c = 0;
      for (let k = 0; k < N; k++) {
        const t0 = (k / N) ** 2 * len,
          t1 = ((k + 1) / N) ** 2 * len,
          t = (t0 + t1) / 2,
          h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG),
          d = density(h);
        a += d[0] * (t1 - t0);
        b += d[1] * (t1 - t0);
        c += d[2] * (t1 - t0);
      }
      for (let k = 0; k < 3; k++) trans[(i * TM + j) * 3 + k] = Math.exp(-(RAY[k] * a + (MIE_S + MIE_A) * b + OZONE[k] * c));
    }
  }
  ready = true;
}

/** Sonnenlicht, das in Höhe `h` ankommt (0 im Erdschatten, mit weicher Kante) */
function sunLight(h: number, mu: number, out: number[] | Float64Array) {
  const u = Math.sqrt(Math.min(1, Math.max(0, h / (RT - RG)))) * (TN - 1),
    v = ((Math.sign(mu) * Math.sqrt(Math.abs(mu)) + 1) / 2) * (TM - 1),
    i = Math.min(TN - 2, Math.floor(u)),
    j = Math.min(TM - 2, Math.max(0, Math.floor(v))),
    fu = u - i,
    fv = v - j,
    o = (i * TM + j) * 3,
    p = o + TM * 3;
  const r = RG + h,
    hor = -Math.sqrt(Math.max(0, 1 - (RG / r) ** 2)),
    x = Math.min(1, Math.max(0, (mu - hor + 0.0047) / 0.0094)),
    vis = x * x * (3 - 2 * x);
  for (let k = 0; k < 3; k++) out[k] = vis === 0 ? 0 : vis * ((trans[o + k] * (1 - fv) + trans[o + 3 + k] * fv) * (1 - fu) + (trans[p + k] * (1 - fv) + trans[p + 3 + k] * fv) * fu);
}

// Mehrfach gestreutes Licht: nach Höhe und Sonnenstand
const MN = 14,
  MM = 32;
const multi = new Float32Array(MN * MM * 3);
function buildMulti() {
  const T = [0, 0, 0];
  for (let i = 0; i < MN; i++) {
    const h0 = Math.max(0.01, (i / (MN - 1)) ** 2 * 80),
      r = RG + h0;
    for (let j = 0; j < MM; j++) {
      const mus = (j / (MM - 1)) * 1.4 - 0.4,
        sx = Math.sqrt(1 - mus * mus);
      const L = [0, 0, 0],
        F = [0, 0, 0];
      const A = 6,
        B = 4;
      for (let a = 0; a < A; a++)
        for (let b = 0; b < B; b++) {
          const mu = 1 - (2 * (a + 0.5)) / A,
            s = Math.sqrt(1 - mu * mu),
            ph = ((b + 0.5) / B) * PI,
            dx = s * Math.cos(ph),
            g = toGround(r, mu),
            len = g > 0 ? g : toTop(r, mu),
            N = 12;
          const Tr = [1, 1, 1];
          for (let k = 0; k < N; k++) {
            const t0 = (k / N) ** 2 * len,
              t1 = ((k + 1) / N) ** 2 * len,
              t = (t0 + t1) / 2,
              dt = t1 - t0,
              q = Math.sqrt(r * r + t * t + 2 * r * mu * t),
              h = Math.max(0, q - RG),
              d = density(h),
              m = (r * mus + t * (dx * sx + mu * mus)) / q;
            sunLight(h, m, T);
            for (let c = 0; c < 3; c++) {
              const sc = RAY[c] * d[0] + MIE_S * d[1],
                ex = sc + MIE_A * d[1] + OZONE[c] * d[2],
                e = Math.exp(-ex * dt),
                w = (Tr[c] * (1 - e)) / Math.max(1e-9, ex);
              L[c] += (w * sc * T[c]) / (4 * PI) / (A * B);
              F[c] += (w * sc) / (A * B);
              Tr[c] *= e;
            }
          }
          if (g > 0) {
            const q = Math.sqrt(r * r + len * len + 2 * r * mu * len),
              m = (r * mus + len * (dx * sx + mu * mus)) / q;
            sunLight(0, m, T);
            for (let c = 0; c < 3; c++) L[c] += (((Tr[c] * T[c] * Math.max(0, m)) / PI) * ALBEDO) / (A * B);
          }
        }
      for (let c = 0; c < 3; c++) multi[(i * MM + j) * 3 + c] = L[c] / (1 - F[c]);
    }
  }
}
function multiAt(h: number, mus: number, c: number) {
  const u = Math.min(1, Math.sqrt(h / 80)) * (MN - 1),
    v = Math.min(1, Math.max(0, (mus + 0.4) / 1.4)) * (MM - 1),
    i = Math.min(MN - 2, Math.floor(u)),
    j = Math.min(MM - 2, Math.floor(v)),
    fu = u - i,
    fv = v - j,
    o = (i * MM + j) * 3 + c,
    p = o + MM * 3;
  return (multi[o] * (1 - fv) + multi[o + 3] * fv) * (1 - fu) + (multi[p] * (1 - fv) + multi[p + 3] * fv) * fu;
}

export const phaseMie = (c: number) => ((3 / (8 * PI)) * (1 - MIE_G ** 2) * (1 + c * c)) / ((2 + MIE_G ** 2) * Math.pow(1 + MIE_G ** 2 - 2 * MIE_G * c, 1.5));

/** Eine Blickrichtung: `air` = Luft und Mehrfachstreuung (fertig), `mie` = Dunst ohne Richtungsanteil */
function look(sunEl: number, el: number, az: number, air: Float32Array, mie: Float32Array, at: number) {
  const r = RG + 0.02,
    mu = Math.sin(el),
    s = Math.cos(el),
    mus = Math.sin(sunEl),
    ss = Math.cos(sunEl),
    cosT = s * ss * Math.cos(az) + mu * mus,
    pr = (3 / (16 * PI)) * (1 + cosT * cosT),
    len = Math.min(toTop(r, mu), 900),
    N = 30;
  const T = [0, 0, 0],
    Tr = [1, 1, 1],
    A = [0, 0, 0],
    M = [0, 0, 0];
  for (let k = 0; k < N; k++) {
    const t0 = (k / N) ** 2 * len,
      t1 = ((k + 1) / N) ** 2 * len,
      t = (t0 + t1) / 2,
      dt = t1 - t0,
      q = Math.sqrt(r * r + t * t + 2 * r * mu * t),
      h = Math.max(0, q - RG),
      d = density(h),
      m = (r * mus + t * cosT) / q;
    sunLight(h, m, T);
    for (let c = 0; c < 3; c++) {
      const sr = RAY[c] * d[0],
        sm = MIE_S * d[1],
        ex = sr + sm + MIE_A * d[1] + OZONE[c] * d[2],
        e = Math.exp(-ex * dt),
        w = (Tr[c] * (1 - e)) / Math.max(1e-9, ex);
      A[c] += w * (sr * T[c] * pr + (sr + sm) * multiAt(h, m, c));
      M[c] += w * sm * T[c];
      Tr[c] *= e;
    }
  }
  for (let c = 0; c < 3; c++) (air[at + c] = A[c]), (mie[at + c] = M[c]);
}

export interface SkyTable {
  /** je Ebene (Sonnenstand) SKY_H Zeilen mal SKY_W Spalten mal RGB, auf Einstrahlung 1 gebracht */
  air: Float32Array;
  mie: Float32Array;
  /** Farbe ringsum knapp über dem Horizont und Einstrahlung auf eine waagerechte Fläche (Helligkeit 1), je Ebene */
  horizon: [number, number, number][];
  ambient: [number, number, number][];
}
const LUM = [0.2126, 0.7152, 0.0722];
export const rowEl = (j: number) => (j / (SKY_H - 1)) ** 2 * (PI / 2);

let table: SkyTable | null = null;
export function skyTable(): SkyTable {
  if (table) return table;
  if (!ready) buildTrans();
  buildMulti();
  const L = SUN_ELS.length,
    n = SKY_W * SKY_H * 3,
    air = new Float32Array(L * n),
    mie = new Float32Array(L * n),
    horizon: SkyTable['horizon'] = [],
    ambient: SkyTable['ambient'] = [];
  for (let l = 0; l < L; l++) {
    const sun = (SUN_ELS[l] * PI) / 180,
      amb: [number, number, number] = [0, 0, 0],
      hor: [number, number, number] = [0, 0, 0];
    for (let j = 0; j < SKY_H; j++) {
      const el = Math.max(0.0015, rowEl(j)),
        lo = j ? rowEl(j - 0.5) : 0,
        hi = j < SKY_H - 1 ? rowEl(j + 0.5) : PI / 2,
        w = ((Math.sin(hi) ** 2 - Math.sin(lo) ** 2) / 2) * 2 * PI;
      for (let i = 0; i < SKY_W; i++) {
        const az = (i / (SKY_W - 1)) * PI,
          at = l * n + (j * SKY_W + i) * 3;
        look(sun, el, az, air, mie, at);
        const p = phaseMie(Math.cos(el) * Math.cos(sun) * Math.cos(az) + Math.sin(el) * Math.sin(sun)),
          k = i === 0 || i === SKY_W - 1 ? 0.5 / (SKY_W - 1) : 1 / (SKY_W - 1);
        for (let c = 0; c < 3; c++) {
          const v = (air[at + c] + mie[at + c] * p) * k;
          amb[c] += v * w;
          if (j === 5 || j === 6) hor[c] += v / 2;
        }
      }
    }
    const E = LUM.reduce((s, q, c) => s + q * amb[c], 0);
    for (let k = l * n; k < (l + 1) * n; k++) (air[k] /= E), (mie[k] /= E);
    horizon.push(hor.map((v) => v / E) as [number, number, number]);
    ambient.push(amb.map((v) => v / E) as [number, number, number]);
  }
  return (table = { air, mie, horizon, ambient });
}

/** Ebenen und Anteil für einen Sonnenstand in Grad */
export function sunLayer(el: number): [number, number, number] {
  const n = SUN_ELS.length;
  if (el <= SUN_ELS[0]) return [0, 0, 0];
  if (el >= SUN_ELS[n - 1]) return [n - 1, n - 1, 0];
  let i = 1;
  while (SUN_ELS[i] < el) i++;
  return [i - 1, i, (el - SUN_ELS[i - 1]) / (SUN_ELS[i] - SUN_ELS[i - 1])];
}
/** Durchlässigkeit der Luft zur Sonne am Boden, als Farbe */
export function sunThroughAir(el: number): [number, number, number] {
  if (!ready) buildTrans();
  const out = [0, 0, 0];
  sunLight(0.02, Math.sin((el * PI) / 180), out);
  return out as [number, number, number];
}
