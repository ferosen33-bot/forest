/**
 * Bytes als Text in JSON-Dateien. Die Offline-Fassung liegt an einem Ort, der nur Textdateien und Bilder ausliefert.
 *
 * - Base64: so stehen die Daten in `public/` (4 Zeichen für 3 Bytes, ein Drittel mehr Umfang)
 * - dicht: 13 Bit in zwei Zeichen aus 91, nur 23 % mehr Umfang; schreibt `build/pack.ts` in den fertigen Build.
 *   Aufbau: `~` Länge zur Basis 36 `~` Zeichenpaare. Base64 enthält nie eine Tilde, beides ist also am Anfang zu erkennen.
 */
// druckbare Zeichen ohne " \ (in JSON maskiert) und < & (in HTML besonders)
const ALPHABET = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => !'"\\<&'.includes(c)).join('');
const N = ALPHABET.length;
const VALUE = new Uint8Array(128);
for (let i = 0; i < N; i++) VALUE[ALPHABET.charCodeAt(i)] = i;

export function toDense(d: Uint8Array): string {
  const out = new Uint8Array(Math.ceil((d.length * 8) / 13) * 2);
  let acc = 0, bits = 0, o = 0;
  const pair = (v: number) => {
    out[o++] = ALPHABET.charCodeAt(v % N);
    out[o++] = ALPHABET.charCodeAt((v / N) | 0);
  };
  for (let i = 0; i < d.length; i++) {
    acc |= d[i] << bits;
    bits += 8;
    if (bits >= 13) {
      pair(acc & 8191);
      acc >>>= 13;
      bits -= 13;
    }
  }
  if (bits) pair(acc);
  return `~${d.length.toString(36)}~${new TextDecoder().decode(out)}`;
}

function fromDense(s: string): Uint8Array<ArrayBuffer> {
  let at = s.indexOf('~', 1) + 1;
  const n = parseInt(s.slice(1, at - 1), 36), out = new Uint8Array(n);
  if (s.length !== at + Math.ceil((n * 8) / 13) * 2) throw new Error('Daten beschädigt: falsche Länge');
  let acc = 0, bits = 0;
  for (let i = 0; i < n; ) {
    if (bits < 8) {
      acc |= (VALUE[s.charCodeAt(at)] + VALUE[s.charCodeAt(at + 1)] * N) << bits;
      at += 2;
      bits += 13;
    }
    out[i++] = acc;
    acc >>>= 8;
    bits -= 8;
  }
  return out;
}

/** Liest beide Schreibweisen */
export function fromText(s: string): Uint8Array<ArrayBuffer> {
  if (s[0] === '~') return fromDense(s);
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> }).fromBase64;
  if (native) return native.call(Uint8Array, s);
  const t = atob(s), u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
}
