import { ARM_OUT, type MapDef } from '@strike/shared';

/**
 * Klangquellen an Map-Objekten (positionsfest, räumlich): Klimageräte brummen, Neonschilder summen,
 * das Radar surrt, aus Rohren zischt gelegentlich Dampf, der Rettungshubschrauber läuft im Leerlauf, Feuer knistert.
 * Reine Daten/Geometrie – die Klangerzeugung steckt in AudioEngine (audio.ts).
 */

type Vec = { x: number; y: number; z: number };

export type EmitterKind = 'ac' | 'neon' | 'radar' | 'steam' | 'heli' | 'fire' | 'musicbox' | 'rail' | 'maglev' | 'water' | 'jungle' | 'sea' | 'swell' | 'flare' | 'rotor';

export interface Emitter {
  kind: EmitterKind;
  /** Position bzw. Startpunkt (Rohr) */
  pos: Vec;
  /** Endpunkt bei Rohren: Die Quelle sitzt am Punkt des Rohrs, der dem Hörer am nächsten ist. */
  to?: Vec;
  /** Hörweite in m: außerhalb wird die Quelle gar nicht erst erzeugt */
  radius: number;
  /** Grundpegel */
  gain: number;
  /** Zufallswert 0..1 je Quelle (Tonhöhenstreuung, damit gleiche Geräte nicht phasengleich klingen) */
  seed: number;
  /** Ereignisse (render/zeEvents.ts): schweigt, solange `off`; `moving`: `pos`, `level` und `pitch` ändern sich laufend */
  off?: boolean;
  moving?: boolean;
  /** Anteil des Grundpegels, Abspieltempo */
  level?: number;
  pitch?: number;
  /** Abstand voller Lautstärke (m), sonst je Art */
  ref?: number;
}

export const EMITTER_RADIUS: Record<EmitterKind, number> = { ac: 16, neon: 9, radar: 26, steam: 20, heli: 50, fire: 22, musicbox: 85, rail: 120, maglev: 130, water: 46, jungle: 40, sea: 44, swell: 60, flare: 90, rotor: 300 };
const GAIN: Record<EmitterKind, number> = { ac: 0.55, neon: 0.5, radar: 0.5, steam: 0.6, heli: 0.9, fire: 0.8, musicbox: 1.2, rail: 1, maglev: 0.5, water: 0.9, jungle: 0.8, sea: 0.75, swell: 0.95, flare: 0.8, rotor: 1.5 };

/** Rotordrehung im Renderer (vehicles.ts, HELI_ROTOR_SPEED): 2,5 rad/s, Modell mit 4 Rotorblättern. */
export const HELI_BLADE_HZ = (2.5 / (2 * Math.PI)) * 4;

function hash(x: number, z: number) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Wasserlinie, halbe Ausdehnung der Decks und Spitze der Fackel */
function rigSound(rig: NonNullable<MapDef['rig']>) {
  const f = rig.pieces.find((p) => p.kind === 'flare');
  return { sea: rig.sea, size: { x: Math.max(...rig.arms.map((a) => Math.abs(a.pos.x))) - ARM_OUT, z: Math.max(...rig.arms.map((a) => Math.abs(a.pos.z))) - ARM_OUT }, flare: f?.to ? { x: f.to.x, y: f.to.y + 4, z: f.to.z } : null };
}

/** Leitet alle Klangquellen deterministisch aus den Deko-Objekten einer Map ab. */
export function mapEmitters(map: Pick<MapDef, 'decor' | 'hub' | 'rig'>): Emitter[] {
  const out: Emitter[] = [];
  const add = (kind: EmitterKind, pos: Vec, to?: Vec) => out.push({ kind, pos, to, radius: EMITTER_RADIUS[kind], gain: GAIN[kind], seed: hash(pos.x, pos.z) });
  // Basis: Meer entlang jeder Kaimauer; es klingt vom nächsten Punkt der Kante her
  for (const [x0, z0, x1, z1] of map.hub?.shore ?? []) out.push({ kind: 'sea', pos: { x: x0, y: map.hub!.sea, z: z0 }, to: { x: x1, y: map.hub!.sea, z: z1 }, radius: EMITTER_RADIUS.sea, gain: GAIN.sea, seed: hash(x0 + x1, z0 + z1), ref: 7 });
  // Bohrinsel: die See schlägt unter allen vier Seiten, am Ende des Auslegers faucht die Fackel
  if (map.rig) {
    const { sea, size, flare } = rigSound(map.rig);
    for (const [ax, az, bx, bz] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) out.push({ kind: 'swell', pos: { x: ax * size.x, y: sea, z: az * size.z }, to: { x: bx * size.x, y: sea, z: bz * size.z }, radius: EMITTER_RADIUS.swell, gain: GAIN.swell, seed: hash(ax + 2 * bx, az + 2 * bz), ref: 11 });
    if (flare) out.push({ kind: 'flare', pos: flare, radius: EMITTER_RADIUS.flare, gain: GAIN.flare, seed: 0.4, ref: 17 });
  }
  for (const d of map.decor) {
    if (d.ev) continue; // gehört zu einem Ereignis und bringt seine eigene Quelle mit
    const p = d.pos;
    switch (d.kind) {
      case 'ac_unit':
        add('ac', { x: p.x, y: p.y, z: p.z });
        break;
      case 'neon_sign':
        add('neon', { x: p.x, y: p.y, z: p.z });
        break;
      case 'radar':
        add('radar', { x: p.x, y: p.y + 1.6, z: p.z });
        break;
      case 'pipe':
        if (d.to) add('steam', { ...p }, { ...d.to });
        break;
      case 'fire':
        // nebeneinander brennende Fässer sind eine Quelle
        if (!out.some((e) => e.kind === 'fire' && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 2.5)) add('fire', { x: p.x, y: p.y + 0.4, z: p.z });
        break;
      case 'glassdome':
        // Regenwald unter der Kuppel: überall im Inneren gleich nah
        out.push({ kind: 'jungle', pos: { x: p.x, y: 3, z: p.z }, radius: EMITTER_RADIUS.jungle, gain: GAIN.jungle, seed: hash(p.x, p.z), ref: 13 });
        break;
      case 'waterfall':
        out.push({ kind: 'water', pos: { x: p.x, y: p.y + 0.8, z: p.z }, radius: EMITTER_RADIUS.water, gain: GAIN.water, seed: hash(p.x, p.z), ref: 4 });
        break;
      case 'vehicle':
        if (d.text === 'heli') add('heli', { x: p.x, y: p.y + 2.5, z: p.z });
        break;
      default:
        break;
    }
  }
  return out;
}

/** Punkt der Quelle, der für den Hörer zählt (bei Rohren: nächster Punkt auf der Strecke). */
export function emitterPoint(e: Emitter, l: Vec): Vec {
  if (!e.to) return e.pos;
  const dx = e.to.x - e.pos.x,
    dy = e.to.y - e.pos.y,
    dz = e.to.z - e.pos.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((l.x - e.pos.x) * dx + (l.y - e.pos.y) * dy + (l.z - e.pos.z) * dz) / len2)) : 0;
  return { x: e.pos.x + dx * t, y: e.pos.y + dy * t, z: e.pos.z + dz * t };
}

/**
 * Welche Quellen sollen gerade klingen? Alle innerhalb ihrer Hörweite, die nächsten zuerst, höchstens `max`
 * (Rechenaufwand: jede aktive Quelle hat einen HRTF-Panner).
 */
export function activeEmitters(list: readonly Emitter[], l: Vec, max = 6): { e: Emitter; point: Vec; dist: number }[] {
  const r: { e: Emitter; point: Vec; dist: number }[] = [];
  for (const e of list) {
    if (e.off) continue;
    const point = emitterPoint(e, l);
    const dist = Math.hypot(point.x - l.x, point.y - l.y, point.z - l.z);
    if (dist <= e.radius) r.push({ e, point, dist });
  }
  r.sort((a, b) => a.dist - b.dist);
  return r.slice(0, max);
}
