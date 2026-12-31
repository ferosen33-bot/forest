import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getMap, MAPS, WEAPONS } from '@strike/shared';
import { BOMB_BEEP } from '../src/game/audio/audio';
import { SOUND_MANIFEST, type SoundSprite } from '../src/game/audio/soundManifest.gen';

const PUB = join(__dirname, '../public/assets');
const src = readFileSync(join(__dirname, '../src/game/audio/audio.ts'), 'utf8');
const game = readFileSync(join(__dirname, '../src/game/Game.ts'), 'utf8');
const all: [string, SoundSprite][] = [
  ...Object.entries(SOUND_MANIFEST.guns).flatMap(([k, g]) => [[`${k} nah`, g.near], [`${k} fern`, g.far]] as [string, SoundSprite][]),
  ...Object.entries(SOUND_MANIFEST.clips),
  ...Object.entries(SOUND_MANIFEST.steps),
];

/** Kopf des ersten MP3-Rahmens: Abtastrate, Bitrate, Kanäle */
function mp3(file: string) {
  const b = readFileSync(join(PUB, file));
  let i = b.subarray(0, 3).toString() === 'ID3' ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) : 0;
  while (!(b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0)) i++;
  const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][b[i + 2] >> 4];
  return { rate: [44100, 48000, 32000][(b[i + 2] >> 2) & 3], kbps, mono: b[i + 3] >> 6 === 3, mpeg1: ((b[i + 1] >> 3) & 3) === 3, seconds: (b.length * 8) / (kbps * 1000) };
}

describe('Spielklänge', () => {
  it('liegen in 48 kHz mit mindestens 160 kbit/s vor, eigene Schüsse in Stereo mit 256', () => {
    for (const file of new Set(all.map(([, s]) => s.file))) {
      const h = mp3(file);
      expect(h.mpeg1, file).toBe(true);
      expect(h.rate, file).toBe(48000);
      expect(h.kbps, file).toBeGreaterThanOrEqual(160);
    }
    for (const g of Object.values(SOUND_MANIFEST.guns)) expect(mp3(g.near.file)).toMatchObject({ mono: false, kbps: 256 });
  });

  it('passen in ihre Datei und überschneiden sich nicht', () => {
    const used = new Map<string, [number, number, string][]>();
    for (const [name, s] of all) {
      const a = s.start ?? 0,
        e = a + s.slot * s.count;
      expect(e, name).toBeLessThanOrEqual(mp3(s.file).seconds + 0.1);
      for (const [b, f, other] of used.get(s.file) ?? []) expect(e <= b + 0.001 || a >= f - 0.001, `${name} überschneidet ${other}`).toBe(true);
      used.set(s.file, [...(used.get(s.file) ?? []), [a, e, name]]);
    }
  });

  it('jede Schusswaffe hat eigene Aufnahmen in mehreren Varianten', () => {
    for (const w of WEAPONS) {
      if (w.category === 'knife' || w.category === 'grenade') continue;
      expect(SOUND_MANIFEST.guns[w.id]?.near.count, w.id).toBeGreaterThanOrEqual(4);
      expect(SOUND_MANIFEST.guns[w.id]?.far.count, w.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('zu keiner Waffe, die es nicht mehr gibt, liegen noch Aufnahmen herum', () => {
    expect(Object.keys(SOUND_MANIFEST.guns).filter((id) => !WEAPONS.some((w) => w.id === id))).toEqual([]);
  });

  it('jeder im Code abgespielte Klangname ist vorhanden', () => {
    const names = [...src.matchAll(/(?:\bplay|\bclip|\bat)\(([^;{]*?)[,)]/g)].flatMap((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]));
    expect(names.length).toBeGreaterThan(35);
    for (const n of new Set(names)) if (!['knife', 'shotgun', 'sniper', 'grenade', 'metal', 'ak', 'smg', 'marksman'].includes(n)) expect(SOUND_MANIFEST.clips, n).toHaveProperty(n);
    for (const s of ['stone', 'tile', 'wood', 'metal', 'dirt', 'snow', 'glass']) expect(SOUND_MANIFEST.clips).toHaveProperty(s);
    for (const s of ['hover', 'click', 'error', 'buy', 'round', 'ready']) expect(SOUND_MANIFEST.clips).toHaveProperty(s);
  });

  it('Ereignisse auf der Flucht: jeder Klang ist vorhanden, die Variante auch, und die Schleifen liegen im eigenen Abschnitt', () => {
    const ev = readFileSync(join(__dirname, '../src/game/render/zeEvents.ts'), 'utf8');
    const played = [...ev.matchAll(/play\('([a-z_]+)'/g)].map((m) => m[1]);
    expect(played.length).toBeGreaterThan(10);
    for (const n of new Set(played)) expect(SOUND_MANIFEST.clips, n).toHaveProperty(n);
    expect(SOUND_MANIFEST.clips.steam_whistle.count).toBe(2);
    for (const n of ['bridge_creak', 'ice_crack']) expect(SOUND_MANIFEST.clips[n].count, n).toBe(3);
    for (const n of ['carousel_loop', 'rail_loop', 'maglev_loop', 'water_loop', 'jungle_loop']) {
      const c = SOUND_MANIFEST.clips[n];
      expect(c.loop, n).toBeGreaterThan(3);
      expect(0.1 + c.loop!, n).toBeLessThanOrEqual(c.slot);
    }
  });

  it('beim Start unter 12 MB; Terrarium, Anlagen, Insel, Kisten, Sperrstunde und Bohrinsel laden erst bei Bedarf und bleiben klein', () => {
    const garden = SOUND_MANIFEST.clips.mist.file,
      controls = SOUND_MANIFEST.clips.gate_move.file;
    expect(garden).not.toBe(controls);
    expect(src).toMatch(/if \(!LAZY_PACKS\.has\(c\.file\)\) files\.add/);
    for (const n of ['mist', 'maglev_loop', 'water_loop', 'jungle_loop', 'jungle_call']) expect(SOUND_MANIFEST.clips[n].file, n).toBe(garden);
    for (const n of ['gate_shut', 'switch', 'roll_move', 'roll_shut', 'veil', 'airlock', 'breaker_off', 'breaker_on']) expect(SOUND_MANIFEST.clips[n].file, n).toBe(controls);
    expect(statSync(join(PUB, garden)).size + statSync(join(PUB, controls)).size).toBeLessThan(2e6);
    const hub = SOUND_MANIFEST.clips.splash.file,
      crate = SOUND_MANIFEST.clips.case_drop.file,
      curfew = SOUND_MANIFEST.clips.cf_drill.file,
      shift = SOUND_MANIFEST.clips.storm_loop.file,
      escape = SOUND_MANIFEST.clips.bridge_fall.file,
      lazy = [garden, controls, hub, crate, curfew, shift, escape];
    expect(new Set(lazy).size).toBe(7);
    expect(src).toMatch(/LAZY_PACKS = new Set\(\[CASE_PACK, CURFEW_PACK, SHIFT_PACK, EVENT_PACK, SOUND_MANIFEST\.clips\.mist\.file, SOUND_MANIFEST\.clips\.splash\.file, CONTROL_PACK\]\)/);
    for (const n of ['sea_loop', 'splash']) expect(SOUND_MANIFEST.clips[n].file, n).toBe(hub);
    for (const n of ['case_drop', 'case_tick', 'case_lock', 'case_lid', 'case_find']) expect(SOUND_MANIFEST.clips[n].file, n).toBe(crate);
    expect(statSync(join(PUB, hub)).size + statSync(join(PUB, crate)).size).toBeLessThan(1.2e6);
    for (const n of [
      ...['cf_vault', 'cf_power', 'cf_horn', 'cf_arrive', 'cf_leave', 'cf_light', 'cf_loot', 'cf_find0', 'cf_find4', 'cf_perfect', 'cf_clank', 'cf_secret', 'cf_thud', 'cf_siren', 'cf_restore'],
      ...['cf_tube', 'cf_box', 'cf_stim', 'cf_sonar', 'cf_thermite', 'cf_scream', 'cf_act', 'cf_rise'],
    ]) expect(SOUND_MANIFEST.clips[n].file, n).toBe(curfew);
    expect(statSync(join(PUB, curfew)).size).toBeLessThan(1.8e6);
    expect(statSync(join(PUB, shift)).size).toBeLessThan(1.8e6);
    for (const n of [
      ...['arm_cut', 'arm_hit', 'arm_rise', 'bolt_warn', 'boss_cue', 'boss_roar', 'cards', 'climb', 'drone_shot', 'fire_ring', 'flare_loop', 'heli_loop'],
      ...['pick', 'raise', 'shift_clear', 'shift_horn', 'spit', 'splat', 'storm_loop', 'task_cue', 'thunder_far', 'thunder_near', 'wave_ring', 'zap'],
    ]) expect(SOUND_MANIFEST.clips[n].file, n).toBe(shift);
    for (const n of ['bridge_creak', 'bridge_fall', 'cable_snap', 'carousel_loop', 'container_fall', 'gate_burst', 'gust', 'ice_burst', 'ice_crack', 'rail_loop', 'steam_whistle']) expect(SOUND_MANIFEST.clips[n].file, n).toBe(escape);
    // Die Fluchtrouten fordern ihr Paket beim Laden der Karte an; Tore zum Aufbrechen gibt es nur dort
    expect(game).toMatch(/!!map\.rig, !!map\.ze\)/);
    for (const m of MAPS.map((x) => getMap(x.id))) if (m.gates?.some((g) => g.hp)) expect(m.ze, m.id).toBeTruthy();
    expect(statSync(join(PUB, escape)).size).toBeLessThan(1.5e6);
    const sum = [...new Set(all.map(([, s]) => s.file))].filter((f) => !lazy.includes(f)).reduce((s, f) => s + statSync(join(PUB, f)).size, 0);
    expect(sum).toBeLessThan(12e6);
  });
});

describe('Piepsen der Bombe', () => {
  /** Dämpfung in dB wie im Panner (inverse, rolloff 1,1) und in out() bei Verdeckung */
  const level = (dist: number, wallGain: number) => 20 * Math.log10(BOMB_BEEP.gain * (BOMB_BEEP.ref / (BOMB_BEEP.ref + 1.1 * Math.max(0, dist - BOMB_BEEP.ref))) * wallGain ** BOMB_BEEP.occ);
  it('bleibt auf dem ganzen Platz laut, auch hinter dicken Wänden', () => {
    expect(level(20, 1)).toBeGreaterThan(0);
    expect(level(20, 0.55)).toBeGreaterThan(0);
    expect(level(40, 0.15)).toBeGreaterThan(-8); // vorher −23 dB
    expect(BOMB_BEEP.max).toBeGreaterThan(120);
    expect(BOMB_BEEP.prio).toBe(true);
  });
});
