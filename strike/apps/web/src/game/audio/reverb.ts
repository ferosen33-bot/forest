/**
 * Raumantwort für den Faltungshall (rein, getestet in test/reverb.test.ts).
 *
 * Echte Räume verlieren Höhen viel schneller als Tiefen und werden von Echo zu Echo dichter. Deshalb klingt das Rauschen in
 * vier Tonlagen getrennt aus, und jede frühe Reflexion ist eine kleine verwaschene Spitze statt eines einzelnen Klicks.
 * Links und rechts sind unabhängig: Der Hall steht um einen herum statt im Kopf.
 */
export interface ReverbShape {
  /** Nachhallzeit (s) bei mittleren Tönen */
  t60: number;
  /** Höhenanteil 0..1 (Beton und Blech hell, Schnee und Holz dumpf) */
  bright: number;
  /** frühe Reflexionen: Verzögerung (ms), Pegel */
  early: readonly (readonly [number, number])[];
}

const MAX_SEC = 3.2;
/** Rauschen je Ohr, in vier Tonlagen zerlegt: einmal gerechnet, danach ist jeder neue Raum nur noch Mischen */
const banks = new Map<number, Float32Array[][]>();

function random(seed: number) {
  let s = seed >>> 0 || 1;
  // xorshift: schnell und wiederholbar
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

function bank(sr: number): Float32Array[][] {
  const have = banks.get(sr);
  if (have) return have;
  const len = Math.ceil(sr * MAX_SEC);
  const rnd = random(20461);
  const k = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sr);
  const k1 = k(260),
    k2 = k(1500),
    k3 = k(5200);
  const r = [0, 1].map(() => {
    const out = [0, 1, 2, 3].map(() => new Float32Array(len));
    let a = 0,
      b = 0,
      c = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd();
      a += (w - a) * k1;
      b += (w - b) * k2;
      c += (w - c) * k3;
      out[0][i] = a;
      out[1][i] = b - a;
      out[2][i] = c - b;
      out[3][i] = w - c;
    }
    return out;
  });
  banks.set(sr, r);
  return r;
}

export function impulseResponse(sr: number, { t60, bright, early }: ReverbShape, seed = 1): [Float32Array, Float32Array] {
  const len = Math.floor(sr * Math.min(MAX_SEC, t60 * 1.15 + 0.1));
  const rnd = random(seed);
  /** Tonlagen: Pegel und Nachhallzeit. Tiefes Rauschen hat wenig Leistung: anheben, sonst klingt der Raum dünn */
  const bands = [
    [1.9, t60 * 1.2],
    [1.25, t60],
    [0.5 + 0.5 * bright, t60 * (0.42 + 0.4 * bright)],
    [0.12 + 0.5 * bright, t60 * (0.16 + 0.34 * bright)],
  ];
  const rise = Math.floor(sr * (0.004 + 0.02 * Math.min(1, t60)));
  return bank(sr).map((noise, ch) => {
    const d = new Float32Array(len);
    bands.forEach(([level, t], b) => {
      const n = noise[b],
        fade = Math.exp(-6.9078 / (t * sr)),
        end = Math.min(len, Math.floor(t * sr * 1.3)); // danach unhörbar
      let e = level;
      for (let i = 0; i < end; i++) {
        d[i] += n[i] * e;
        e *= fade;
      }
    });
    for (let i = 0; i < rise && i < len; i++) d[i] *= (i / rise) ** 2;
    for (const [ms, g] of early) {
      // jede Wand trifft ein Ohr etwas früher und lauter
      const side = rnd() * 0.35 * (ch ? -1 : 1);
      const at = Math.max(1, Math.floor(((ms + 0.45 + rnd() * 0.4) / 1000) * sr));
      const n = Math.floor(sr * (0.0004 + ms * 0.00002));
      let lp = 0;
      for (let i = 0; i < n * 4 && at + i < len; i++) {
        lp += ((i === 0 ? 2.2 : rnd()) - lp) * (0.25 + 0.55 * bright);
        d[at + i] += g * (1 + side) * lp * Math.exp(-i / n) * 0.8;
      }
    }
    return d;
  }) as [Float32Array, Float32Array];
}
