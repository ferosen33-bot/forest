import { describe, expect, it } from 'vitest';
import { getMap } from '../src/maps';
import { COVER_PARTS, isCoverProp, PLACE_KINDS } from '../src/maps/coverProps';

/** Von Hand gestellte Einrichtung: Möbel, Marktstände, Fässer (Fahrzeuge usw. prüft apps/web/test/vehicle.test.ts) */
const KINDS: string[] = ['table_round', 'stool', 'bench', 'daybed', 'cabinet', 'pot', 'basket', 'winebarrel', 'desk', 'armchair', 'sofa', 'toolchest', 'milcrate', 'coffeetable', 'stall', 'arcade', 'vending',
  // unverwechselbare Orte
  'torii', 'marketgate', 'toro', 'shrine', 'komainu', 'maneki', 'claw', 'turnstile', 'scooter', 'tuktuk', 'barcounter', 'backbar', 'fountain', 'fuelpump', 'ruins', 'pharaoh', 'jars', 'foodcart', 'cafeset', 'chalkboard', 'hookah', 'sideboard', 'roundtable', 'loungechair',
  'fisher', 'press', 'lathe', 'bunk', 'mammoth', 'submarine', 'oldgen', 'tram', 'metrocar', 'carousel', 'steamloco', 'watertower', 'wreck', 'wreckwing',
  ...PLACE_KINDS];

describe('Einrichtung', () => {
  // steht im oder über dem Fluss statt auf festem Boden
  const WATER = ['truss', 'freighter'];
  for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium', 'ze_outbreak', 'ze_lasttrain', 'ze_whiteout']) {
    const m = getMap(id);
    const items = m.decor.filter((d) => KINDS.includes(d.kind) && !(id.startsWith('ze_') && WATER.includes(d.kind)));
    it(`${id}: steht auf festem Boden und steckt in nichts anderem`, () => {
      const bad: string[] = [];
      for (const d of items) {
        if (!isCoverProp(d.kind)) throw new Error(d.kind);
        const c = Math.round(Math.cos(d.yaw ?? 0)),
          s = Math.round(Math.sin(d.yaw ?? 0));
        const parts = COVER_PARTS[d.kind].map((p) => {
          const xs = [(p.x ?? 0) - p.hx, (p.x ?? 0) + p.hx].flatMap((x) => [p.z0, p.z1].map((z) => d.pos.x + x * c + z * s)),
            zs = [(p.x ?? 0) - p.hx, (p.x ?? 0) + p.hx].flatMap((x) => [p.z0, p.z1].map((z) => d.pos.z - x * s + z * c));
          return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: d.pos.y + p.y0, y1: d.pos.y + p.y1 };
        });
        const own = (b: (typeof m.brushes)[number]) => b.style === 'proxy' && parts.some((a) => Math.abs(b.min.x - a.x0) + Math.abs(b.max.x - a.x1) + Math.abs(b.min.z - a.z0) + Math.abs(b.max.z - a.z1) + Math.abs(b.max.y - a.y1) < 1e-6);
        const at = `${d.kind} @ ${d.pos.x},${d.pos.y},${d.pos.z}`;
        for (const a of parts) {
          const e = 0.01;
          for (const b of m.brushes) {
            if (b.noCollide || own(b)) continue;
            if (b.max.y <= d.pos.y + 0.125) continue; // Bordstein unter breiten Füßen (Tor über Straße und Gehweg)
            if (b.min.x < a.x1 - e && b.max.x > a.x0 + e && b.min.y < a.y1 - e && b.max.y > a.y0 + e && b.min.z < a.z1 - e && b.max.z > a.z0 + e) bad.push(`${at} in ${b.mat} ${b.style ?? ''} (${b.min.x},${b.min.y},${b.min.z} … ${b.max.x},${b.max.y},${b.max.z})`);
          }
        }
        const floor = m.brushes.some((b) => !b.noCollide && Math.abs(b.max.y - d.pos.y) < 0.13 && d.pos.x > b.min.x && d.pos.x < b.max.x && d.pos.z > b.min.z && d.pos.z < b.max.z);
        if (!floor) bad.push(`${at}: kein Boden`);
      }
      expect(bad).toEqual([]);
    });
  }
});
