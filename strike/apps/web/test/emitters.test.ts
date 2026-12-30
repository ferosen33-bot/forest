import { describe, expect, it } from 'vitest';
import { CollisionWorld, MAPS, getMap } from '@strike/shared';
import { EMITTER_RADIUS, HELI_BLADE_HZ, activeEmitters, emitterPoint, mapEmitters, type Emitter } from '../src/game/audio/emitters';
import { AMBIENCE_MANIFEST } from '../src/game/audio/ambienceManifest.gen';

const count = (id: string) => {
  const c: Record<string, number> = {};
  for (const e of mapEmitters(getMap(id))) c[e.kind] = (c[e.kind] ?? 0) + 1;
  return c;
};

describe('Klangquellen an Map-Objekten', () => {
  it('jede Klangquelle gehört zu einem sichtbaren Deko-Objekt (keine erfundenen Positionen)', () => {
    for (const info of MAPS) {
      const map = getMap(info.id);
      for (const e of mapEmitters(map)) {
        if (map.rig && (e.kind === 'swell' || e.kind === 'flare')) continue; // Bohrinsel: See und Fackel, eigener Test
        const near = map.decor.some((d) => Math.hypot(d.pos.x - e.pos.x, d.pos.z - e.pos.z) < 0.01 && Math.abs(d.pos.y - e.pos.y) < (e.kind === 'jungle' ? 6 : 3)) // Regenwald: im Raum unter der Kuppel;
        expect(near, `${info.id} ${e.kind}`).toBe(true);
      }
    }
  });

  it('Bohrinsel: die See klingt an allen vier Seiten auf Meereshöhe, die Fackel an ihrer Spitze', () => {
    const map = getMap('blacktide'),
      list = mapEmitters(map),
      sea = list.filter((e) => e.kind === 'swell'),
      flare = map.rig!.pieces.find((p) => p.kind === 'flare')!;
    expect(sea.length).toBe(4);
    for (const [i, e] of sea.entries()) {
      expect(e.pos.y).toBe(map.rig!.sea);
      expect(e.to).toEqual(sea[(i + 1) % 4].pos); // schließt an die nächste Seite an
    }
    const x = Math.max(...sea.map((e) => Math.abs(e.pos.x))),
      z = Math.max(...sea.map((e) => Math.abs(e.pos.z)));
    // Die Fangarme stehen im Wasser vor den Decks, also knapp außerhalb der klingenden Kante
    for (const a of map.rig!.arms) expect(Math.abs(a.pos.x) <= x + 5 && Math.abs(a.pos.z) <= z + 5).toBe(true);
    const fire = list.filter((e) => e.kind === 'flare');
    expect(fire.length).toBe(1);
    expect(Math.hypot(fire[0].pos.x - flare.to!.x, fire[0].pos.z - flare.to!.z)).toBeLessThan(0.01);
  });

  it('erwartete Quellen je Map: Klimageräte, Neonschilder, Radar, Rohre', () => {
    expect(count('dustfront').ac).toBe(3);
    expect(count('neon').neon).toBe(12);
    expect(count('neon').ac).toBe(3);
    expect(count('frostline').radar).toBe(1);
    expect(count('ironworks').steam).toBe(3);
    // Terrarium: Wasserfall und Regenwald; den Zug bringt die Darstellung mit
    expect(count('terrarium')).toMatchObject({ water: 2, jungle: 1 });
    expect(count('terrarium').maglev).toBeUndefined();
  });

  it('deterministisch', () => {
    expect(mapEmitters(getMap('neon'))).toEqual(mapEmitters(getMap('neon')));
  });

  it('benötigte Aufnahmen liegen im Manifest', () => {
    expect(AMBIENCE_MANIFEST.beds.fan).toBeDefined();
    expect(AMBIENCE_MANIFEST.beds.motor).toBeDefined();
    expect(AMBIENCE_MANIFEST.sprites.steam?.count).toBeGreaterThanOrEqual(3);
  });

  it('Rohr: Quelle sitzt am nächsten Punkt der Strecke, an den Enden begrenzt', () => {
    const e: Emitter = { kind: 'steam', pos: { x: 0, y: 5, z: 0 }, to: { x: 10, y: 5, z: 0 }, radius: 20, gain: 1, seed: 0 };
    expect(emitterPoint(e, { x: 4, y: 1.6, z: 3 })).toEqual({ x: 4, y: 5, z: 0 });
    expect(emitterPoint(e, { x: -5, y: 1.6, z: 0 }).x).toBe(0);
    expect(emitterPoint(e, { x: 50, y: 1.6, z: 0 }).x).toBe(10);
  });

  it('aktiv nur innerhalb der Hörweite, die nächsten zuerst, höchstens max', () => {
    const mk = (x: number): Emitter => ({ kind: 'ac', pos: { x, y: 0, z: 0 }, radius: EMITTER_RADIUS.ac, gain: 1, seed: 0 });
    const list = [mk(30), mk(3), mk(10), mk(1), mk(15), mk(5), mk(8), mk(12)];
    const a = activeEmitters(list, { x: 0, y: 0, z: 0 }, 4);
    expect(a.map((x) => x.e.pos.x)).toEqual([1, 3, 5, 8]);
    expect(activeEmitters(list, { x: 0, y: 0, z: 0 }, 99).every((x) => x.dist <= EMITTER_RADIUS.ac)).toBe(true);
    expect(activeEmitters(list, { x: 500, y: 0, z: 0 })).toEqual([]);
  });

  it('Quellen der Ereignisse auf der Flucht bringt die Darstellung mit und schaltet sie erst mit dem Ereignis ein', () => {
    for (const id of ['ze_outbreak', 'ze_whiteout']) expect(count(id).heli, id).toBeUndefined(); // landet erst im Finale
    const e = (off: boolean): Emitter => ({ kind: 'rail', pos: { x: 5, y: 1, z: 0 }, radius: EMITTER_RADIUS.rail, gain: 1, seed: 0, off, moving: true });
    expect(activeEmitters([e(true)], { x: 0, y: 0, z: 0 })).toEqual([]);
    expect(activeEmitters([e(false)], { x: 0, y: 0, z: 0 })).toHaveLength(1);
  });

  it('Klimageräte sind von begehbarem Boden aus zu hören (Quelle in Hörweite eines freien Standpunkts)', () => {
    for (const id of ['dustfront', 'neon']) {
      const map = getMap(id);
      const w = new CollisionWorld(map);
      for (const e of mapEmitters(map).filter((x) => x.kind === 'ac')) {
        let ok = false;
        for (let dx = -10; dx <= 10 && !ok; dx += 1)
          for (let dz = -10; dz <= 10 && !ok; dz += 1) {
            const x = e.pos.x + dx,
              z = e.pos.z + dz;
            const y = w.supportHeight(x, z, 0.3, -1, 3);
            if (!Number.isFinite(y) || y < -0.5) continue;
            if (w.hullOverlaps(x, y + 0.05, z, 0.3, 1.7)) continue;
            if (Math.hypot(dx, e.pos.y - y - 1.6, dz) <= e.radius * 0.6) ok = true;
          }
        expect(ok, `${id} ac @ ${e.pos.x},${e.pos.z}`).toBe(true);
      }
    }
  });

  it('Hubschrauber-Rotor pulst im Takt der sichtbaren Drehung (2,5 rad/s, 4 Blätter)', () => {
    expect(HELI_BLADE_HZ).toBeCloseTo(1.59, 2);
  });
});
