// Gangs und Gruppen echter Spieler: Name, Farbe, Chef. Wer gründet, ist Chef und lädt ein.
// Es gibt keinen Server, der Mitgliedschaften prüft – jeder Client trägt seine Gruppe selbst.

export interface Gang {
  name: string;
  color: string;
  /** Gründer / Chef: darf einladen und rauswerfen */
  leader: boolean;
}

export const GANG_COLORS = ['#ff3d8b', '#38e8ff', '#7cff6b', '#ffd166', '#b46bff', '#ff6a3d', '#f2f2f2', '#4a7dff'] as const;
export const GANG_PRICE = 500;
export const GANG_NAME_MAX = 20;

/** Eingabe für einen Gangnamen prüfen: 3–20 Zeichen, Buchstaben, Ziffern, Leerzeichen und - . & ' */
export function gangName(input: string): string | null {
  const s = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > GANG_NAME_MAX) return null;
  if (!/^[\p{L}\p{N} .&'-]+$/u.test(s)) return null;
  return s;
}

export function gangColor(v: unknown): string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : GANG_COLORS[0];
}

/** Gespeicherte Gang prüfen */
export function cleanGang(raw: unknown): Gang | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? gangName(r.name) : null;
  if (!name) return null;
  return { name, color: gangColor(r.color), leader: r.leader === true };
}

/** gleiche Gang? (Groß-/Kleinschreibung egal) */
export function sameGang(a: string, b: string): boolean {
  return !!a && !!b && a.toLocaleLowerCase('de') === b.toLocaleLowerCase('de');
}
