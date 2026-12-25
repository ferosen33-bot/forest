import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CollisionWorld, MAPS, MapBuilder, getMap, type ThemeId } from '@strike/shared';
import { AMBIENCE_PRESETS, enclosure, enclosureFilter } from '../src/game/audio/ambience';
import { AMBIENCE_MANIFEST } from '../src/game/audio/ambienceManifest.gen';

const PUB = join(__dirname, '../public/assets');
const THEMES: ThemeId[] = ['desert', 'industrial', 'neon', 'arctic', 'training', 'outbreak', 'ruins', 'garden'];

describe('Umgebungsatmo: Daten', () => {
  it('jedes Thema hat mindestens eine Fläche, alle Verweise existieren im Manifest', () => {
    for (const t of THEMES) {
      const p = AMBIENCE_PRESETS[t];
      expect(p.beds.length, t).toBeGreaterThan(0);
      for (const b of p.beds) {
        expect(AMBIENCE_MANIFEST.beds[b.bed], `${t}/${b.bed}`).toBeDefined();
        expect(b.gain).toBeGreaterThan(0);
        expect(b.gain).toBeLessThanOrEqual(1);
      }
      for (const e of p.events) {
        expect(AMBIENCE_MANIFEST.sprites[e.sprite], `${t}/${e.sprite}`).toBeDefined();
        expect(e.every[0]).toBeGreaterThanOrEqual(3); // keine Dauerbeschallung
        expect(e.every[1]).toBeGreaterThanOrEqual(e.every[0]);
        expect(e.dist[0]).toBeGreaterThan(10); // Einzelgeräusche kommen aus der Ferne, nie aus dem Spielfeld direkt
      }
    }
  });

  it('jede Map nutzt ein Thema mit Preset', () => {
    for (const info of MAPS) expect(AMBIENCE_PRESETS[getMap(info.id).theme], info.id).toBeDefined();
  });

  it('alle Atmo-Dateien liegen vor (MP3) und die Schleifenpunkte sind plausibel', () => {
    for (const [name, b] of Object.entries(AMBIENCE_MANIFEST.beds)) {
      const f = join(PUB, b.file);
      expect(existsSync(f), f).toBe(true);
      const head = readFileSync(f).subarray(0, 3);
      expect(head.toString('latin1') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0), name).toBe(true);
      expect(b.loopStart).toBeGreaterThan(0.2); // Vorlauf schützt vor Encoder-Verzögerung
      // Flächen: lange Schleifen, Wiederholung fällt kaum auf; Gerätegeräusche (fan/motor) dürfen kurz sein
      const bedUsed = THEMES.some((t) => AMBIENCE_PRESETS[t].beds.some((m) => m.bed === name));
      expect(b.loopEnd - b.loopStart, name).toBeGreaterThanOrEqual(bedUsed ? 20 : 3);
      // 56 kbit/s ⇒ Datei ≈ Dauer × 7 KB; muss mindestens bis loopEnd + Nachlauf reichen
      expect(statSync(f).size, name).toBeGreaterThan((b.loopEnd + 0.3) * 6000);
    }
    for (const [name, s] of Object.entries(AMBIENCE_MANIFEST.sprites)) {
      const f = join(PUB, s.file);
      expect(existsSync(f), f).toBe(true);
      expect(s.count, name).toBeGreaterThanOrEqual(3);
      expect(statSync(f).size, name).toBeGreaterThan(s.slot * s.count * 6000);
    }
  });
});

describe('Umgebungsatmo: Raumerkennung', () => {
  const b = new MapBuilder({ id: 't', name: 't', subtitle: '', mode: 'training', theme: 'training', half: 60 });
  b.box(-60, -1, -60, 60, 0, 60, 'concrete');
  // geschlossener Raum 8 × 8 m, 4 m hoch, um (30, 0, 30)
  b.box(26, 0, 26, 34, 4, 26.3, 'concrete');
  b.box(26, 0, 33.7, 34, 4, 34, 'concrete');
  b.box(26, 0, 26, 26.3, 4, 34, 'concrete');
  b.box(33.7, 0, 26, 34, 4, 34, 'concrete');
  b.box(26, 4, 26, 34, 4.3, 34, 'concrete');
  // Gasse ohne Dach bei (-30, 0, 0): zwei hohe Wände, 3 m Abstand
  b.box(-40, 0, -1.8, -20, 8, -1.5, 'concrete');
  b.box(-40, 0, 1.5, -20, 8, 1.8, 'concrete');
  // Gitterdach (shootThrough) über (0, 0, -30)
  b.box(-5, 4, -35, 5, 4.1, -25, 'metal_grate', { shootThrough: true });
  const world = new CollisionWorld(b.def);
  const eye = (x: number, z: number) => ({ x, y: 1.6, z });

  it('freies Feld ≈ 0, geschlossener Raum ≈ 1', () => {
    expect(enclosure(world, eye(0, 0))).toBeLessThan(0.05);
    expect(enclosure(world, eye(30, 30))).toBeGreaterThan(0.9);
  });

  it('Gasse ohne Dach bleibt draußen', () => {
    expect(enclosure(world, eye(-30, 0))).toBeLessThan(0.2);
  });

  it('Gitter dämpft nicht', () => {
    expect(enclosure(world, eye(0, -30))).toBeLessThan(0.05);
  });

  it('Filter: draußen offen, drinnen dumpf und leiser, monoton', () => {
    const out = enclosureFilter(0),
      inn = enclosureFilter(1);
    expect(out.lp).toBeGreaterThanOrEqual(12000);
    expect(out.gain).toBe(1);
    expect(inn.lp).toBeLessThan(1000);
    expect(inn.gain).toBeLessThan(0.6);
    let last = Infinity;
    for (let e = 0; e <= 1.0001; e += 0.1) {
      const f = enclosureFilter(e);
      expect(f.lp).toBeLessThanOrEqual(last);
      last = f.lp;
    }
  });

  it('echte Bomben-Maps: Spawns liegen überwiegend unter freiem Himmel', () => {
    for (const info of MAPS) {
      const map = getMap(info.id);
      if (map.mode !== 'bomb') continue;
      const w = new CollisionWorld(map);
      const pts = [...map.spawns[1], ...map.spawns[2]];
      const outside = pts.filter((s) => enclosure(w, { x: s.pos.x, y: s.pos.y + 1.6, z: s.pos.z }) < 0.5).length;
      expect(outside / pts.length, info.id).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('ZE Outbreak: überdachter Start der Überlebenden (Betondecke auf 4,5 m) gilt als drinnen, Start der Infizierten als draußen', () => {
    const map = getMap('ze_outbreak');
    const w = new CollisionWorld(map);
    const e = (s: { pos: { x: number; y: number; z: number } }) => enclosure(w, { x: s.pos.x, y: s.pos.y + 1.6, z: s.pos.z });
    for (const s of map.spawns[1]) expect(e(s)).toBeGreaterThan(0.5);
    for (const s of map.spawns[2]) expect(e(s)).toBeLessThan(0.2);
  });
});
