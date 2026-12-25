/** Name über einem Mitspieler, Maße in halben Bildhöhen: Mitte x, Unterkante y (nach oben wachsend), halbe Breite, Höhe */
export type Tag = { x: number; y: number; w: number; h: number; dist: number };

/** So viele Zeilen darf ein Name nach oben rutschen, danach bleibt nur das Dreieck */
export const TAG_ROWS = 4;

/**
 * Stehen Mitspieler in einer Richtung, lägen ihre Namen übereinander. Der nächste behält seinen Platz, die anderen rutschen
 * zeilenweise nach oben. Ergebnis je Eintrag: Verschiebung nach oben in halben Bildhöhen, −1 = kein Platz mehr.
 */
export function stackTags(tags: Tag[]): number[] {
  const out = tags.map(() => 0);
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (const i of tags.map((_, k) => k).sort((a, b) => tags[a].dist - tags[b].dist)) {
    const t = tags[i];
    let y = t.y;
    for (let guard = 0; guard <= placed.length; guard++) {
      const hit = placed.filter((p) => Math.abs(p.x - t.x) < p.w + t.w && y < p.y + p.h && p.y < y + t.h);
      if (!hit.length) break;
      y = Math.max(...hit.map((p) => p.y + p.h));
    }
    if (y - t.y > TAG_ROWS * t.h) out[i] = -1;
    else {
      out[i] = y - t.y;
      placed.push({ x: t.x, y, w: t.w, h: t.h });
    }
  }
  return out;
}
