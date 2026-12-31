import type { Vec3 } from '../math';
import type { HubPiece, HubSpot, MaterialId, SpawnPoint } from '../world/types';
import type { MapBuilder } from './builder';

/**
 * LUNA PIER: der Vergnügungssteg an der Südspitze von LOWTIDE. Das Riesenrad läuft mit dem Notstrom der Funkstation, die
 * Gondeln sind ausrangierte Ruderboote. Gezeichnet in render/island/lunaBuild.ts und lunaScene.ts.
 */
const PI = Math.PI;
const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Oberkante der Bohlen (Wasser bei −2,4) */
export const PIER = 0;

/** Das Rad steht schräg: eine Seite schaut zum Strand und zur Stadt, die andere aufs offene Meer. Achse = lokale z-Achse. */
export const WHEEL = {
  x: -127,
  y: PIER,
  z: 113.5,
  yaw: 2.46,
  /** Halbmesser bis zu den Achsen der Boote, Höhe der Nabe über den Bohlen, Zahl der Boote */
  r: 14,
  hub: 17,
  n: 12,
  /** halber Abstand der beiden Kränze, Fuß der Böcke (längs), Kiel des Boots unter seiner Achse */
  gap: 1.15,
  foot: 6.4,
  hang: 2.42,
  /** Dauer einer Umdrehung (ms): zwanzig je Inseltag */
  turn: 144_000,
} as const;

/** Drehung des Rads zu einer Weltzeit (rad): für alle gleich, ohne dass jemand etwas senden muss */
export const wheelAngle = (ms: number) => ((((ms % WHEEL.turn) + WHEEL.turn) % WHEEL.turn) / WHEEL.turn) * PI * 2;
/** Achse von Boot `i` in Weltkoordinaten */
export function boatAxle(i: number, ms: number): Vec3 {
  const a = (i / WHEEL.n) * PI * 2 + wheelAngle(ms),
    u = Math.sin(a) * WHEEL.r;
  return V(WHEEL.x + Math.cos(WHEEL.yaw) * u, WHEEL.y + WHEEL.hub - Math.cos(a) * WHEEL.r, WHEEL.z - Math.sin(WHEEL.yaw) * u);
}

/** Tanzfläche: Mitte und halbe Kante */
export const FLOOR = { x: -110.6, z: 114.4, half: 4.2, y: PIER + 0.12 } as const;

type Piece = (kind: HubPiece['kind'], x: number, y: number, z: number, yaw?: number, extra?: Partial<HubPiece>) => void;
type Beam = (x: number, y: number, z: number, yaw: number, len: number, h: number, w: number, mat: MaterialId) => void;

export function buildLunaPier(b: MapBuilder, piece: Piece, beam: Beam): HubSpot[] {
  const Y = PIER;
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId, open = false) => b.box(x0, y0, z0, x1, y1, z1, mat, { style: 'proxy', ...(open ? { shootThrough: true } : null) });
  /** Punkt neben dem Rad: u längs, w entlang der Achse */
  const at = (u: number, w: number) => ({ x: WHEEL.x + Math.cos(WHEEL.yaw) * u + Math.sin(WHEEL.yaw) * w, z: WHEEL.z - Math.sin(WHEEL.yaw) * u + Math.cos(WHEEL.yaw) * w });

  // ------------------------------------------------------------------ Bohlen: Aufgang, Steg mit zwei Nischen, Platz am Ende
  const deck = (x0: number, z0: number, x1: number, z1: number) => {
    b.box(x0, Y - 0.2, z0, x1, Y, z1, 'larch');
    b.def.floors.push({ x0, z0, x1, z1, y: Y });
    piece('pier', (x0 + x1) / 2, Y, (z0 + z1) / 2, 0, { size: V(x1 - x0, 0.2, z1 - z0) });
  };
  b.stairs(-122.2, 80.4, -117.8, 83.4, -1.62, Y, 'z', 1, 'larch', 6);
  b.def.floors.push({ x0: -122.2, z0: 80.4, x1: -117.8, z1: 83.4, y: Y - 0.8 });
  deck(-123.2, 83.4, -116.8, 102);
  deck(-129, 90, -123.2, 97);
  deck(-116.8, 90, -111.4, 97);
  deck(-140, 102, -104, 126);

  // Geländer aus Eisen mit Handlauf, überall wo es ins Wasser geht
  const rail = (axis: 'x' | 'z', a0: number, a1: number, c: number) => {
    const m = (a0 + a1) / 2;
    if (axis === 'x') solid(a0, Y, c - 0.07, a1, Y + 1.05, c + 0.07, 'metal', true);
    else solid(c - 0.07, Y, a0, c + 0.07, Y + 1.05, a1, 'metal', true);
    piece('pierrail', axis === 'x' ? m : c, Y, axis === 'x' ? c : m, axis === 'x' ? 0 : PI / 2, { size: V(a1 - a0, 1.05, 0.14) });
  };
  for (const [x, s] of [[-123.1, -1], [-116.9, 1]] as const) {
    rail('z', 83.5, 90.1, x);
    rail('z', 96.9, 102.1, x);
    const far = s < 0 ? -128.9 : -111.5;
    rail('x', Math.min(x, far), Math.max(x, far), 90.1);
    rail('x', Math.min(x, far), Math.max(x, far), 96.9);
    rail('z', 90.1, 96.9, far);
  }
  rail('x', -139.9, -123.1, 102.1);
  rail('x', -116.9, -104.1, 102.1);
  rail('z', 102.1, 125.9, -139.9);
  rail('z', 102.1, 125.9, -104.1);
  rail('x', -139.9, -104.1, 125.9);

  // Kandelaber, dazwischen Lichterketten im Zickzack
  const lamps: [number, number][] = [[-122.8, 85], [-117.2, 88.4], [-122.8, 98.4], [-117.2, 101.6], [-139.5, 102.5], [-104.5, 102.5], [-139.5, 125.5], [-104.5, 125.5], [-122, 125.5], [-139.5, 114]];
  for (const [x, z] of lamps) {
    solid(x - 0.13, Y, z - 0.13, x + 0.13, Y + 3.4, z + 0.13, 'metal');
    piece('pierlamp', x, Y, z, 0, { size: V(0.3, 3.5, 0.3) });
    b.light(x, Y + 3.55, z, 0xffb768, 7, 12);
  }
  const string = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => piece('lightline', x0, y0, z0, 0, { to: V(x1, y1, z1) });
  for (const [a, c] of [[0, 1], [1, 2], [2, 3], [3, 5], [5, 7], [7, 8], [8, 6], [6, 9], [9, 4], [4, 2]]) string(lamps[a][0], Y + 3.34, lamps[a][1], lamps[c][0], Y + 3.34, lamps[c][1]);

  // Tor am Aufgang
  for (const s of [-1, 1]) solid(-120 + s * 2.75 - 0.2, Y, 83.75, -120 + s * 2.75 + 0.2, Y + 4.6, 84.25, 'metal');
  piece('lunagate', -120, Y, 84, PI, { size: V(5.5, 4.6, 0.5), text: 'LUNA PIER' });
  b.light(-120, Y + 4.1, 82.9, 0xffc27a, 10, 10);

  // ------------------------------------------------------------------ Riesenrad: Böcke, Zaun, Einstieg, Maschinenhaus
  const W = WHEEL,
    fence = 2.75;
  for (const u of [-W.foot, W.foot])
    for (const w of [-1, 1]) {
      const p = at(u, w * 2.35);
      solid(p.x - 0.5, Y, p.z - 0.5, p.x + 0.5, Y + 0.6, p.z + 0.5, 'concrete');
      // die Beine lehnen sich zur Nabe: unten, wo man dagegen läuft, reichen zwei Kästen
      for (const [k, h] of [[0.06, 1], [0.16, 2.8]] as const) {
        const q = at(u * (1 - k), w * (2.35 - 0.5 * k));
        solid(q.x - 0.24, Y + h - 0.9, q.z - 0.24, q.x + 0.24, Y + h + 0.9, q.z + 0.24, 'metal');
      }
    }
  // Zaun um den Lauf der Boote; auf der Strandseite in der Mitte offen zum Einstieg
  const side = (u0: number, u1: number, w: number) => {
    const p = at((u0 + u1) / 2, w);
    beam(p.x, Y, p.z, W.yaw, u1 - u0, 1.02, 0.36, 'metal_grate');
    piece('pierrail', p.x, Y, p.z, W.yaw, { size: V(u1 - u0, 1.05, 0.14), text: 'fence' });
  };
  side(-8, 8, -fence);
  side(-8, -1.5, fence);
  side(1.5, 8, fence);
  for (const u of [-8, 8]) {
    const p = at(u, 0);
    beam(p.x, Y, p.z, W.yaw + PI / 2, fence * 2, 1.02, 0.36, 'metal_grate');
    piece('pierrail', p.x, Y, p.z, W.yaw + PI / 2, { size: V(fence * 2, 1.05, 0.14), text: 'fence' });
  }
  // Kette vor dem Einstieg: hinein kommt man nur, wenn man ein Boot nimmt
  const gate = at(0, fence);
  beam(gate.x, Y, gate.z, W.yaw, 3, 1.02, 0.36, 'metal_grate');
  piece('wheel', W.x, Y, W.z, W.yaw);
  b.light(W.x, Y + 4.2, W.z, 0xffa860, 26, 20, true);
  const glow = at(0, 5.5);
  b.light(glow.x, Y + W.hub - 1.5, glow.z, 0xffc890, 20, 24);
  // Maschinenhaus mit Hebel, dahinter der Schiffsdiesel
  const box = at(3.9, 3.9);
  beam(box.x, Y, box.z, W.yaw, 1.7, 2.3, 1.3, 'wood');
  piece('wheelhouse', box.x, Y, box.z, W.yaw, { size: V(1.8, 2.3, 1.4) });

  // ------------------------------------------------------------------ Tanzfläche und das halbe Boot, in dem aufgelegt wird
  b.box(FLOOR.x - FLOOR.half, Y, FLOOR.z - FLOOR.half, FLOOR.x + FLOOR.half, FLOOR.y, FLOOR.z + FLOOR.half, 'metal_dark', { style: 'proxy' });
  piece('dancefloor', FLOOR.x, Y, FLOOR.z, 0, { size: V(FLOOR.half * 2, FLOOR.y - Y, FLOOR.half * 2) });
  const dz = FLOOR.z + FLOOR.half + 3;
  solid(FLOOR.x - 1.7, Y, dz - 0.55, FLOOR.x + 1.7, Y + 1.15, dz + 0.45, 'wood');
  piece('bassboat', FLOOR.x, Y, dz, PI);
  for (const s of [-1, 1]) {
    solid(FLOOR.x + s * 3.35 - 0.6, Y, dz - 0.45, FLOOR.x + s * 3.35 + 0.6, Y + 2.35, dz + 0.45, 'wood');
    piece('speakers', FLOOR.x + s * 3.35, Y, dz, PI, { size: V(1.2, 2.35, 0.9) });
    // Traversen für die Scheinwerfer
    solid(FLOOR.x + s * 5.1 - 0.17, Y, dz - 0.17, FLOOR.x + s * 5.1 + 0.17, Y + 5, dz + 0.17, 'metal');
    solid(FLOOR.x + s * 5.1 - 0.17, Y, FLOOR.z - FLOOR.half - 0.8, FLOOR.x + s * 5.1 + 0.17, Y + 5, FLOOR.z - FLOOR.half - 0.46, 'metal');
  }
  piece('truss', FLOOR.x, Y, (dz + FLOOR.z - FLOOR.half - 0.63) / 2, 0, { size: V(10.2, 5, dz - FLOOR.z + FLOOR.half + 0.63) });
  b.light(FLOOR.x - 2.4, Y + 2.6, FLOOR.z, 0xff4a7a, 9, 11);
  b.light(FLOOR.x + 2.4, Y + 2.6, FLOOR.z + 1, 0x2fc4ff, 9, 11);

  // ------------------------------------------------------------------ Buden: Fischbrötchen, Fotoautomat; Angelplatz, Bänke
  solid(-114.9, Y, 104.1, -111.7, Y + 1.08, 105.6, 'wood');
  for (const x of [-114.8, -111.8]) for (const z of [104.2, 106.3]) solid(x - 0.06, Y, z - 0.06, x + 0.06, Y + 2.5, z + 0.06, 'wood');
  piece('fishstand', -113.3, Y, 105, 0, { size: V(3.2, 2.5, 1.6) });
  b.light(-113.3, Y + 2.2, 105.4, 0xffc88a, 8, 7);
  solid(-115, Y, 95.2, -112.9, Y + 2.15, 96.4, 'metal');
  piece('photobooth', -113.95, Y, 95.8, PI, { size: V(2.1, 2.15, 1.2) });
  b.light(-113.95, Y + 2, 94.6, 0xfff0d8, 4, 5);
  const bench = (x: number, z: number, yaw: number) => {
    piece('pierbench', x, Y, z, yaw);
    const along = Math.abs(Math.cos(yaw)) > 0.5;
    solid(x - (along ? 0.95 : 0.3), Y, z - (along ? 0.3 : 0.95), x + (along ? 0.95 : 0.3), Y + 0.46, z + (along ? 0.3 : 0.95), 'wood');
  };
  bench(-138.6, 107.8, -PI / 2);
  bench(-138.6, 119.8, -PI / 2);
  bench(-132, 124.7, 0);
  bench(-116, 124.7, 0);
  bench(-112.4, 91.4, PI / 2);
  piece('anglers', -128.3, Y, 93.5, -PI / 2, { size: V(6, 1, 1) });
  solid(-126.9, Y, 95.7, -126, Y + 0.5, 96.4, 'wood');
  b.light(-127.4, Y + 1.6, 95.8, 0xffa857, 4, 7);

  b.callout('Luna Pier', -141, 80, -103, 127, -1, 8);
  const spawn = (x: number, z: number, yaw: number): SpawnPoint => ({ pos: V(x, Y, z), yaw });
  return [
    {
      id: 'luna',
      name: 'LUNA PIER',
      hint: { de: 'Das Riesenrad läuft auf STATICs Stromrechnung. Nicht verraten.', en: 'The big wheel is on STATIC’s power bill. Don’t tell.' },
      arrive: spawn(-120, 87.4, PI),
    },
  ];
}
