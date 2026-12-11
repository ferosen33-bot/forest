// Gang-Reviere zwischen echten Spielern. Es gibt keinen Server, der festhält, wem ein Revier gehört.
// Darum führt jeder Client ein kleines Register „Revier → letzte Übernahme“ und teilt es mit allen;
// bei Widerspruch gewinnt die neuere Übernahme (bei Gleichstand der alphabetisch kleinere Gangname).
// So kommen alle, die online sind, auf dasselbe Bild – auch wer später dazukommt.
import { gangColor, gangName } from './Gang';

/** [Revier-Nummer, Zeit der Übernahme (s seit EPOCH), Gangname, Gangfarbe] */
export type TurfClaim = [number, number, string, string];

/** Zeitnullpunkt, damit die Zahlen kurz bleiben (1.1.2026) */
const EPOCH = 1767225600;
export const MAX_CLAIMS = 40;
export const MAX_SPOT = 63;
/** Sekunden im Ring, bis ein Revier an die eigene Gang geht */
export const GANG_CLAIM_TIME = 12;
/** Schutzgeld pro Gang-Revier und Zahltag (für jedes Mitglied, das online ist) */
export const GANG_INCOME = 40;

export function claimNow(): number {
  return Math.max(1, Math.floor(Date.now() / 1000) - EPOCH);
}

/** ungeprüfte Liste (aus dem Netz oder Spielstand) säubern */
export function cleanClaims(raw: unknown): TurfClaim[] {
  if (!Array.isArray(raw)) return [];
  const out: TurfClaim[] = [];
  const seen = new Set<number>();
  for (const r of raw.slice(0, MAX_CLAIMS * 2)) {
    if (!Array.isArray(r) || r.length < 4) continue;
    const [s, t, g, c] = r;
    if (typeof s !== 'number' || !Number.isInteger(s) || s < 0 || s > MAX_SPOT || seen.has(s)) continue;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 1 || t > 2e9) continue;
    const name = typeof g === 'string' ? gangName(g) : null;
    if (!name) continue;
    seen.add(s);
    out.push([s, Math.floor(t), name, gangColor(c)]);
    if (out.length >= MAX_CLAIMS) break;
  }
  return out;
}

/** gewinnt a gegen b? */
function newer(a: TurfClaim, b: TurfClaim): boolean {
  if (a[1] !== b[1]) return a[1] > b[1];
  return a[2].toLocaleLowerCase('de') < b[2].toLocaleLowerCase('de');
}

export class TurfLedger {
  private map = new Map<number, TurfClaim>();

  constructor(init: readonly TurfClaim[] = []) {
    this.merge(init);
  }

  get(spot: number): TurfClaim | null {
    return this.map.get(spot) ?? null;
  }

  /** fremde Liste einarbeiten. Gibt die Reviere zurück, deren Besitzer sich geändert hat. */
  merge(list: readonly TurfClaim[]): number[] {
    const changed: number[] = [];
    for (const c of list) {
      const old = this.map.get(c[0]);
      if (old && (old[1] === c[1] && old[2] === c[2] || !newer(c, old))) continue;
      this.map.set(c[0], c);
      changed.push(c[0]);
    }
    return changed;
  }

  /** eigene Übernahme eintragen */
  claim(spot: number, name: string, color: string): TurfClaim {
    const old = this.map.get(spot);
    const t = Math.max(claimNow(), old ? old[1] + 1 : 0);
    const c: TurfClaim = [spot, t, name, color];
    this.map.set(spot, c);
    return c;
  }

  /** Reviere einer Gang */
  countOf(name: string): number {
    const n = name.toLocaleLowerCase('de');
    let k = 0;
    for (const c of this.map.values()) if (c[2].toLocaleLowerCase('de') === n) k++;
    return k;
  }

  /** zum Teilen: die neuesten zuerst, höchstens MAX_CLAIMS */
  list(): TurfClaim[] {
    return [...this.map.values()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CLAIMS).sort((a, b) => a[0] - b[0]);
  }
}
