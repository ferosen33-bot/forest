import { describe, expect, it } from 'vitest';
import { MAPS, getMap, type Brush } from '@strike/shared';
import { CANOPY_MIN_HEIGHT, FACADE_HEAD_HEIGHT, FACADE_MAX_LOW_DEPTH, facadeBoxes, facadePlan, SIGN_GROUPS } from '../src/game/render/facades';
import { roofReach } from '../src/game/render/roofs';

/**
 * Fassaden sind reine Optik ohne Kollision. Diese Tests sichern ab, dass sie trotzdem keine Spielprobleme machen:
 * nichts ragt in Gebäude, Türen oder Deko-Kollisionen, nichts liegt außerhalb der Map, und unterhalb von Kopfhöhe
 * steht nichts so weit vor, dass Spieler sichtbar „hineinlaufen“ könnten.
 */
describe('Fassaden-Details', () => {
  for (const info of MAPS) {
    const map = getMap(info.id);
    const plan = facadePlan(map);
    const boxes = plan.boxes;
    const solids: Brush[] = [...map.brushes.filter((b) => !b.noCollide), ...map.dynamics];

    it(`${info.id}: erzeugt Details und ist deterministisch`, () => {
      // Bohrinsel: sieben kleine Stahlhäuser statt ganzer Straßenzüge
      expect(boxes.length).toBeGreaterThan(map.rig ? 250 : 500);
      expect(facadeBoxes(map)).toEqual(boxes);
      const kinds = new Set(boxes.map((b) => b.kind));
      // Bohrinsel: Fenster und Türen sind echte Öffnungen in den Stahlwänden, keine aufgesetzten Teile
      expect(kinds.has('window')).toBe(!map.rig);
      expect(kinds.has('door')).toBe(!map.rig);
    });

    it(`${info.id}: keine Überschneidung mit Kollisionskörpern, alles innerhalb der Map`, () => {
      const e = 0.002;
      const bad: string[] = [];
      for (const f of boxes) {
        const B = map.bounds;
        if (f.min[0] < B.min.x || f.max[0] > B.max.x || f.min[2] < B.min.z || f.max[2] > B.max.z) bad.push(`außerhalb ${f.kind} ${f.min}`);
        for (const s of solids) {
          if (
            f.min[0] + e < s.max.x &&
            f.max[0] - e > s.min.x &&
            f.min[1] + e < s.max.y &&
            f.max[1] - e > s.min.y &&
            f.min[2] + e < s.max.z &&
            f.max[2] - e > s.min.z
          ) {
            bad.push(`${f.kind} ${f.min.map((v) => v.toFixed(2))} in Brush ${s.mat}/${s.style ?? '-'} ${s.min.x},${s.min.y},${s.min.z}`);
            break;
          }
        }
        if (bad.length > 5) break;
      }
      expect(bad).toEqual([]);
    });

    it(`${info.id}: unterhalb von Kopfhöhe höchstens ${FACADE_MAX_LOW_DEPTH * 100} cm Ausladung`, () => {
      const low = boxes.filter((b) => b.min[1] < b.ground + FACADE_HEAD_HEIGHT);
      expect(low.length).toBeGreaterThan(0);
      for (const b of low) expect(b.depth).toBeLessThanOrEqual(FACADE_MAX_LOW_DEPTH + 1e-9);
    });

    it(`${info.id}: jedes Teil liegt an einer Gebäudewand an`, () => {
      // Rückseite höchstens 8 cm vor einer Brush-Fläche (Lamellen, Gitter und Rohre sitzen auf Abstandshaltern)
      const near = (b: (typeof boxes)[number]) =>
        map.brushes.some((s) => {
          const ox = Math.min(b.max[0], s.max.x) - Math.max(b.min[0], s.min.x);
          const oy = Math.min(b.max[1], s.max.y) - Math.max(b.min[1], s.min.y);
          const oz = Math.min(b.max[2], s.max.z) - Math.max(b.min[2], s.min.z);
          return oy > 0 && ((ox > -0.085 && oz > 0) || (oz > -0.085 && ox > 0));
        });
      // Dachaufbauten stehen auf dem Dach, Balkone/Vordächer kragen aus (je eigener Test unten)
      // Innenwand-Teile dürfen auch auf einem anderen, selbst an der Wand befestigten Innenteil sitzen (Fronttür eines
      // Kastens, Rand einer Kabelrinne auf ihrem Halter)
      const touch = (a: (typeof boxes)[number], b: (typeof boxes)[number]) => {
        const o = [0, 1, 2].map((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]));
        return o.every((v) => v > -0.005) && o.filter((v) => v > 0).length >= 2;
      };
      const wallInt = boxes.filter((b) => b.kind === 'interior' && near(b));
      const attached = (b: (typeof boxes)[number]) => near(b) || (b.kind === 'interior' && wallInt.some((w) => w !== b && touch(b, w)));
      const loose = boxes.filter((b) => b.kind !== 'roof' && b.kind !== 'balcony' && b.kind !== 'canopy' && !attached(b));
      expect(loose.length).toBe(0);
    });

    it(`${info.id}: Dachaufbauten nur auf unerreichbaren Dächern oberhalb jeder Augenhöhe`, () => {
      const allowed = roofReach(map);
      const roofs = map.brushes.filter((b) => !b.noCollide && allowed(b));
      const parts = boxes.filter((b) => b.kind === 'roof');
      // Bohrinsel: Alle Dächer sind begehbar, dort stehen nur Aufbauten mit Kollision
      expect(parts.length > 0).toBe(!map.rig);
      const bad: string[] = [];
      for (const b of parts) {
        // steht über der Augenhöhe aller Spieler …
        if (b.min[1] < allowed.maxEye) bad.push(`zu tief ${b.min}`);
        // … und vollständig über einem freigegebenen Dach (Abdeckung darf 5 cm überstehen)
        const on = roofs.some(
          (r) => b.min[1] >= r.max.y - 1e-6 && b.min[0] >= r.min.x - 0.05 && b.max[0] <= r.max.x + 0.05 && b.min[2] >= r.min.z - 0.05 && b.max[2] <= r.max.z + 0.05,
        );
        if (!on) bad.push(`nicht auf freigegebenem Dach ${b.min.map((v) => v.toFixed(2))}`);
        if (bad.length > 5) break;
      }
      expect(bad).toEqual([]);
    });

    it(`${info.id}: Balkone nur oberhalb jeder Augenhöhe, Vordächer durchsichtig und über Sprunghöhe, beide an einer Wand`, () => {
      const maxEye = roofReach(map).maxEye;
      // horizontaler Abstand zur nächsten Brush-Fläche bei überlappender Höhe
      const wallDist = (b: (typeof boxes)[number]) => {
        let d = Infinity;
        for (const s of map.brushes) {
          if (Math.min(b.max[1], s.max.y) - Math.max(b.min[1], s.min.y) <= 0) continue;
          const dx = Math.max(s.min.x - b.max[0], 0, b.min[0] - s.max.x),
            dz = Math.max(s.min.z - b.max[2], 0, b.min[2] - s.max.z);
          d = Math.min(d, Math.hypot(dx, dz));
        }
        return d;
      };
      const bad: string[] = [];
      for (const b of boxes) {
        if (b.kind === 'balcony') {
          if (b.min[1] < maxEye) bad.push(`Balkon unter Augenhöhe ${b.min[1].toFixed(2)} < ${maxEye.toFixed(2)}`);
          if (wallDist(b) > 1.25) bad.push(`Balkonteil frei schwebend ${b.min.map((v) => v.toFixed(2))}`);
        } else if (b.kind === 'canopy') {
          if (b.min[1] < b.ground + CANOPY_MIN_HEIGHT) bad.push(`Vordach zu tief ${(b.min[1] - b.ground).toFixed(2)}`);
          if (wallDist(b) > 1.25) bad.push(`Vordachteil frei schwebend ${b.min.map((v) => v.toFixed(2))}`);
          // undurchsichtige Teile sind schmale Profile (≤ 10 cm hoch und in einer Richtung ≤ 6 cm breit)
          if (b.mat !== 'clear') {
            const w = Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]);
            if (b.max[1] - b.min[1] > 0.1 + 1e-9 || w > 0.06 + 1e-9) bad.push(`Vordach-Profil zu groß ${b.min.map((v) => v.toFixed(2))}`);
          }
        }
        if (bad.length > 5) break;
      }
      expect(bad).toEqual([]);
    });

    it(`${info.id}: Ladenschilder: Schriftfeld liegt direkt vor einer Schildtafel`, () => {
      expect(plan.signs.length > 0).toBe(!map.rig); // auf der Bohrinsel gibt es keine Läden
      expect(facadePlan(map).signs).toEqual(plan.signs);
      const boards = boxes.filter((b) => b.kind === 'sign');
      for (const q of plan.signs) {
        expect(q.cell).toBeGreaterThanOrEqual(0);
        expect(q.cell).toBeLessThan(SIGN_GROUPS.length * 8);
        // Punkt 2 cm hinter dem Schriftfeld liegt in einer Tafel, Punkt 2 cm davor ist frei
        const inBoard = (d: number) =>
          boards.some((b) => {
            const p = [q.c[0] - q.n[0] * d, q.c[1], q.c[2] - q.n[2] * d];
            return p[0] >= b.min[0] && p[0] <= b.max[0] && p[1] >= b.min[1] && p[1] <= b.max[1] && p[2] >= b.min[2] && p[2] <= b.max[2];
          });
        expect(inBoard(0.02)).toBe(true);
        expect(inBoard(-0.02)).toBe(false);
        // Schriftfeld nicht breiter als die Tafel (Ecken liegen vor derselben Tafel)
        for (const s of [-1, 1]) {
          const p = [q.c[0] + q.u[0] * s - q.n[0] * 0.02, q.c[1] + q.v[1] * s, q.c[2] + q.u[2] * s - q.n[2] * 0.02];
          expect(boards.some((b) => p[0] >= b.min[0] && p[0] <= b.max[0] && p[1] >= b.min[1] && p[1] <= b.max[1] && p[2] >= b.min[2] && p[2] <= b.max[2])).toBe(true);
        }
      }
    });
  }

  it('Balkone und Vordächer kommen auf den Stadt-/Wüsten-Maps vor', () => {
    const count = (id: string, kind: string) => facadeBoxes(getMap(id)).filter((b) => b.kind === kind).length;
    // Zierbalkone nur über der höchsten erreichbaren Augenhöhe; Frostline hat seit den Obergeschossen begehbare statt gemalter
    expect(count('neon', 'balcony')).toBeGreaterThan(20);
    for (const id of ['dustfront', 'neon', 'frostline', 'terrarium']) expect(count(id, 'canopy')).toBeGreaterThan(10);
  });
});
