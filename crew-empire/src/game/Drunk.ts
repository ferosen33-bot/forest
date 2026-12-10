// Alkohol: Pegel steigt mit jedem Getränk und baut sich langsam ab.
// Ab „betrunken“ torkelt man, die Kamera schwankt und man lallt im Chat.

/** ab diesem Pegel: Filmriss (bewusstlos) */
export const DRUNK_MAX = 1.6;
/** Abbau pro Sekunde (1,0 Pegel ≈ 100 s) */
export const SOBER_RATE = 1 / 100;

export type DrunkStage = 0 | 1 | 2 | 3;
export const STAGE_TEXT = ['nüchtern', 'angeheitert', 'betrunken', 'sturzbetrunken'] as const;

export function drunkStage(level: number): DrunkStage {
  if (level >= 1.15) return 3;
  if (level >= 0.65) return 2;
  if (level >= 0.25) return 1;
  return 0;
}

/** Lallen: ab „betrunken“ werden aus s gerne sch, Vokale ziehen sich, manchmal ein Hicks. */
export function slur(text: string, level: number, rnd: () => number = Math.random, max = 140): string {
  if (drunkStage(level) < 2) return text;
  const p = Math.min(0.85, (level - 0.5) * 0.9);
  // „ich“ → „isch“, „dich“ → „disch“
  text = text.replace(/([iI])ch\b/g, (m, i: string) => (rnd() < p ? `${i}sch` : m));
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text.slice(i + 1, i + 3);
    if (c === 's' && next !== 'ch' && rnd() < p) { out += 'sch'; continue; }
    if ('aeiou'.includes(c) && rnd() < p * 0.25) { out += c + c + c; continue; }
    out += c;
  }
  if (rnd() < 0.15 + level * 0.25) out += ' *hicks*';
  return out.slice(0, max);
}
