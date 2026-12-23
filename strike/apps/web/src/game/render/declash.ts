/**
 * Flächen, die auf derselben Ebene liegen und sich überdecken, flackern: Die Grafikkarte kann nicht entscheiden, welche
 * vorn liegt, und wechselt mit jeder Kamerabewegung (Asphalt und Fliesen auf gleicher Höhe, Deckenkante in der Wandflucht).
 * Hier bekommt jede solche Fläche ihren eigenen Platz: Die kleinste bleibt, größere treten je Stufe `eps` zurück –
 * bzw. mit `grow` die kleineren hervor. Nur für die Darstellung, die Kollision bleibt unverändert.
 */
export type Vec = [number, number, number];
export interface Sides {
  min: Vec;
  max: Vec;
  /** Gleiche Kennung = sieht an derselben Stelle gleich aus (Material und Farbe aus Weltkoordinaten): kein Streit */
  look?: string;
}

/** Abstand, ab dem zwei Ebenen als dieselbe gelten */
const SAME = 0.0025;
const CELL = 8;

/**
 * `fixed` nimmt an der Prüfung teil, wird aber selbst nicht verschoben (nur bei `grow`: Bauteile treten vor die Wand).
 * Ergebnis: neue Seiten je Box, gleiche Reihenfolge.
 */
export function declash(boxes: readonly Sides[], eps: number, opts: { grow?: boolean; fixed?: readonly Sides[] } = {}): Sides[] {
  // Eine zurückgetretene Fläche kann auf der nächsten landen: noch zweimal nachsehen
  let r = pass(boxes, eps, opts);
  for (let i = 0; i < 2; i++) r = pass(r, eps, opts);
  return r;
}

function pass(boxes: readonly Sides[], eps: number, opts: { grow?: boolean; fixed?: readonly Sides[] }): Sides[] {
  const out = boxes.map((b) => ({ min: [...b.min] as Vec, max: [...b.max] as Vec, look: b.look }));
  const fixed = opts.fixed ?? [];
  const all = [...boxes, ...fixed];
  for (let a = 0; a < 3; a++) {
    const u = a === 0 ? 1 : 0,
      v = a === 2 ? 1 : 2;
    const area = all.map((b) => (b.max[u] - b.min[u]) * (b.max[v] - b.min[v]));
    // zuerst, wer seinen Platz behält: beim Zurücktreten die kleinste Fläche, beim Hervortreten die größte (und die Wand)
    const order = all.map((_, i) => i);
    if (opts.grow) order.sort((i, j) => +(j >= boxes.length) - +(i >= boxes.length) || area[j] - area[i] || i - j);
    else order.sort((i, j) => area[i] - area[j] || i - j);
    for (const s of [-1, 1] as const) {
      const at = (i: number) => (s > 0 ? all[i].max[a] : all[i].min[a]);
      const level = new Int16Array(all.length);
      const grid = new Map<string, number[]>();
      for (const i of order) {
        const b = all[i];
        const plane = Math.round(at(i) / SAME);
        const cells: string[] = [];
        for (let p = Math.floor(b.min[u] / CELL); p <= Math.floor(b.max[u] / CELL); p++) for (let q = Math.floor(b.min[v] / CELL); q <= Math.floor(b.max[v] / CELL); q++) cells.push(`${p}:${q}:`);
        let l = 0;
        for (const c of cells)
          for (let k = plane - 1; k <= plane + 1; k++)
            for (const j of grid.get(c + k) ?? []) {
              const o = all[j];
              if (Math.abs(at(j) - at(i)) > SAME || (b.look !== undefined && b.look === o.look)) continue;
              if (Math.min(b.max[u], o.max[u]) - Math.max(b.min[u], o.min[u]) < 0.002 || Math.min(b.max[v], o.max[v]) - Math.max(b.min[v], o.min[v]) < 0.002) continue;
              l = Math.max(l, level[j] + 1);
            }
        level[i] = i < boxes.length ? l : 0;
        for (const c of cells) {
          const key = c + plane;
          const g = grid.get(key);
          if (g) g.push(i);
          else grid.set(key, [i]);
        }
        if (i >= boxes.length || !l) continue;
        const d = l * eps * (opts.grow ? 1 : -1);
        // sehr dünne Teile nie umstülpen
        const thick = b.max[a] - b.min[a];
        const step = d < 0 ? Math.max(d, -thick * 0.4) : d;
        if (s > 0) out[i].max[a] += step;
        else out[i].min[a] -= step;
      }
    }
  }
  return out;
}
