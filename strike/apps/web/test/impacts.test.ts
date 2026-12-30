import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MATERIALS, type MaterialId } from '@strike/shared';

// Die Effekte zeichnen ihre Texturen auf ein Canvas: hier ein Canvas ohne Ausgabe (alle Zeichenbefehle wirkungslos)
const noop = () => undefined;
const ctx2d = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });

type FxInternals = {
  holeStats(): { count: number; cells: number[] };
  sparks: { alive: boolean }[];
  particles: { alive: boolean; kind: number }[];
  holes: THREE.InstancedMesh;
};

let Effects: typeof import('../src/game/render/effects').Effects;
let HOLE_CELL: typeof import('../src/game/render/effects').HOLE_CELL;
beforeAll(async () => {
  ({ Effects, HOLE_CELL } = await import('../src/game/render/effects'));
});

const hit = (fx: InstanceType<typeof Effects>, mat: MaterialId) => fx.impact(new THREE.Vector3(1, 1.5, 2), new THREE.Vector3(0, 0, 1), mat);
const alive = (fx: FxInternals) => ({ sparks: fx.sparks.filter((s) => s.alive).length, chips: fx.particles.filter((p) => p.alive && p.kind === 0).length, puffs: fx.particles.filter((p) => p.alive && p.kind === 1).length, glints: fx.particles.filter((p) => p.alive && p.kind === 2).length });

describe('Einschläge je Material', () => {
  it('jedes sichtbare Material bekommt das Einschussloch seiner Oberflächenklasse, Neonröhren keins', () => {
    for (const mat of Object.keys(MATERIALS) as MaterialId[]) {
      if (MATERIALS[mat].invisible) continue;
      const fx = new Effects('high');
      hit(fx, mat);
      const st = (fx as unknown as FxInternals).holeStats();
      if (mat.startsWith('neon')) expect(st.count, mat).toBe(0);
      else {
        expect(st.count, mat).toBe(1);
        expect(st.cells[0], mat).toBe(HOLE_CELL[MATERIALS[mat].surface]);
      }
    }
  });

  it('Metall sprüht Funken, Beton Splitter und Staubwolke, Glas glitzernde Scherben, Schnee eine Pulverwolke', () => {
    const run = (mat: MaterialId) => {
      const fx = new Effects('high');
      hit(fx, mat);
      return alive(fx as unknown as FxInternals);
    };
    const metal = run('metal');
    expect(metal.sparks).toBeGreaterThanOrEqual(7);
    const concrete = run('concrete');
    expect(concrete.chips).toBeGreaterThanOrEqual(10);
    expect(concrete.puffs).toBeGreaterThanOrEqual(3);
    const glass = run('glass');
    expect(glass.glints).toBeGreaterThanOrEqual(10);
    expect(glass.sparks).toBe(0);
    const snow = run('snow');
    expect(snow.puffs).toBeGreaterThanOrEqual(4);
    expect(snow.sparks).toBe(0);
    expect(run('wood').sparks).toBe(0);
  });

  it('niedrige Effektstufe erzeugt weniger Teilchen', () => {
    const count = (q: 'low' | 'high') => {
      const fx = new Effects(q);
      for (let i = 0; i < 5; i++) hit(fx, 'concrete');
      const a = alive(fx as unknown as FxInternals);
      return a.chips + a.puffs;
    };
    expect(count('low')).toBeLessThan(count('high') * 0.6);
  });

  it('Einschusslöcher laufen als Ringpuffer (ein Draw Call), Rundenwechsel entfernt sie', () => {
    const fx = new Effects('low');
    const I = fx as unknown as FxInternals;
    const cap = I.holes.instanceMatrix.count;
    for (let i = 0; i < cap + 25; i++) hit(fx, 'brick');
    expect(I.holeStats().count).toBe(cap);
    expect(fx.group.children.filter((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).geometry instanceof THREE.PlaneGeometry).length).toBe(2); // Einschusslöcher und Blutflecken
    fx.clearDecals();
    expect(I.holeStats().count).toBe(0);
  });

  it('Funken, Splitter und Staub klingen vollständig ab', () => {
    const fx = new Effects('high');
    for (const m of ['metal', 'concrete', 'sand', 'snow', 'glass', 'wood'] as MaterialId[]) hit(fx, m);
    for (let t = 0; t < 4; t += 1 / 30) fx.update(1 / 30);
    const a = alive(fx as unknown as FxInternals);
    expect(a).toEqual({ sparks: 0, chips: 0, puffs: 0, glints: 0 });
  });
});

describe('Mündungsfeuer in der Welt', () => {
  // Additiv gezeichnet zieht eine negative Deckkraft Farbe ab: Die Flamme endete mit einem dunkelblauen Bild
  it.each([8, 15, 30, 60, 144, 240])('bei %i Bildern/s: jeder Schuss ist zu sehen, die Deckkraft wird nie negativ', (fps) => {
    const fx = new Effects('high');
    const own = (fx as unknown as { flashes: { sprite: THREE.Sprite }[] }).flashes;
    for (const start of [() => fx.muzzleFlash(new THREE.Vector3()), () => fx.explosionFlash(new THREE.Vector3()), () => fx.flashbang(new THREE.Vector3())]) {
      start();
      const seen: number[] = [];
      for (let t = 0; t < 1; t += 1 / fps) {
        fx.update(1 / fps);
        for (const f of own) if (f.sprite.visible) seen.push(f.sprite.material.opacity);
      }
      expect(Math.min(...seen)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...seen)).toBeGreaterThan(0.3);
      expect(own.every((f) => !f.sprite.visible)).toBe(true);
    }
  });
});
