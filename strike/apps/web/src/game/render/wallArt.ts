import { DEAD_AIR_WAVE, KRAWALL_WAVE, wave } from './teamSign';
import * as THREE from 'three';
import { CAST, hash32, WORLD, type MapDef } from '@strike/shared';
import type { Decal } from './decals';
import { getImage } from './download';
import type { FacadeSpot } from './facades';
import type { PlaceKit } from './placeKit';
import type { Lining } from './roomWalls';

/**
 * Bilder an den Wänden der Räume: Plakate von STATIC, KRAWALL und DEAD AIR, THE DEAL, Porträts der Leute von SIGNAL BAY
 * und gerahmte Reiseplakate mit Aufnahmen der anderen Karten. Alles im Spiel gezeichnet, dazu die vorhandenen Bilder aus
 * assets/art und assets/cast – keine zusätzlichen Dateien. Nur Optik, höchstens 3 cm vor der Wand.
 * - `planArt` ist rein und deterministisch (test/wallArt.test.ts), `ArtMesh` zeichnet Bilder und Rahmen.
 */
export const TRAVEL: readonly [art: string, name: string, line: string][] = [
  ['dustfront', 'DUSTFRONT', 'Seit elf Jahren Markttag.'],
  ['ironworks', 'IRONWORKS', 'Hier legt niemand mehr ab.'],
  ['neon', 'NEON DISTRICT', 'Strom ist da. Schlaf nicht.'],
  ['frostline', 'FROSTLINE', 'Frische Luft. Sehr frische.'],
  ['terrarium', 'TERRARIUM', 'Der Wald hat gewonnen.'],
  ['blacktide', 'BLACKTIDE', 'Meerblick in jedem Zimmer.'],
  ['ze_whiteout', 'WHITEOUT', 'Ganz in Weiß.'],
  ['hub', 'SIGNAL BAY', 'Auf ein Getränk. Oder zwei.'],
];
/** welche vier Reiseplakate und welche vier Leute auf einer Karte hängen */
export function artSet(mapId: string) {
  let h = 7;
  for (const c of mapId) h = hash32(h, c.charCodeAt(0), 5) % 9973;
  const away = TRAVEL.filter((t) => t[0] !== mapId);
  return { travel: Array.from({ length: 4 }, (_, i) => away[(h + i * 3) % away.length]), people: Array.from({ length: 4 }, (_, i) => (h + i * 5) % CAST.length) };
}

/** 0–7 Hochformat (vier Plakate, vier Porträts), 8–11 Querformat (Reiseplakate) */
export const ART_COUNT = 12;
const TALL_W = 0.7,
  TALL_H = 0.98,
  WIDE_W = 1.36,
  WIDE_H = 0.765;
const framed = (cell: number) => cell >= 4;

export interface Art {
  cell: number;
  /** Mitte auf der Wandfläche */
  c: [number, number, number];
  n: [number, number, number];
  w: number;
  h: number;
  framed: boolean;
}

interface Free {
  a: [number, number];
  b: [number, number];
  n: [number, number, number];
  floor: number;
  top: number;
  /** Unterkante frühestens hier (über dem Farbband) */
  from: number;
  room: number;
  seed: number;
  /** wie viele der möglichen Stellen ein Bild bekommen (%) und wie groß es ist */
  chance: number;
  scale: number;
}

export function planArt(
  map: MapDef,
  linings: readonly Lining[],
  spots: readonly FacadeSpot[],
  world: { solid(x: number, y: number, z: number): boolean; roof(x: number, y: number, z: number): boolean },
  boxes: readonly { min: [number, number, number]; max: [number, number, number] }[],
  decals: readonly Decal[],
): Art[] {
  const free: Free[] = [];
  for (const l of linings) {
    const [a, b, c] = l.quad,
      y0 = Math.min(a.y, c.y),
      y1 = Math.max(a.y, c.y);
    if (y0 > l.floor + 1 || y1 < l.floor + 2.3) continue;
    free.push({
      a: [a.x - l.n.x * 0.003, a.z - l.n.z * 0.003],
      b: [b.x - l.n.x * 0.003, b.z - l.n.z * 0.003],
      n: [l.n.x, 0, l.n.z],
      floor: l.floor,
      top: Math.min(y1, l.top),
      from: l.floor + (l.look ? l.look.high : 1.1),
      room: l.room,
      seed: hash32(Math.round(a.x * 8), Math.round(a.z * 8), Math.round(l.floor * 8)),
      chance: 55,
      scale: 1,
    });
  }
  // Karten ohne Innenputz (Werkhallen): freie Wandfelder, im Freien als große Plakatwand
  if (!linings.length)
    for (const s of spots) {
      if (s.kind !== 'free') continue;
      // nur wo man auch davorstehen kann
      if (![0.25, 0.5, 0.75].every((f) => world.solid(s.a[0] + (s.b[0] - s.a[0]) * f + s.n[0] * 0.8, s.ground - 0.1, s.a[2] + (s.b[2] - s.a[2]) * f + s.n[2] * 0.8))) continue;
      const big = s.top - s.ground > 4 && !world.roof((s.a[0] + s.b[0]) / 2 + s.n[0], s.ground + 2, (s.a[2] + s.b[2]) / 2 + s.n[2]);
      free.push({ a: [s.a[0], s.a[2]], b: [s.b[0], s.b[2]], n: s.n, floor: s.ground, top: s.top, from: s.ground + 1.1, room: Math.floor(s.a[0] / 14) * 97 + Math.floor(s.a[2] / 14), seed: s.seed, chance: 100, scale: big ? 1.6 : 1 });
    }
  const switches = [...(map.gates ?? []), ...(map.mists ?? []), ...(map.darks ?? [])].flatMap((g) => g.switches);
  const out: Art[] = [];
  /** je Raum schon gezeigte Motive, damit sich nichts wiederholt */
  const shown = new Map<number, Set<number>>();
  let turn = 0;
  for (const f of free) {
    const len = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
    if (len < 1.1) continue;
    const t = [(f.b[0] - f.a[0]) / len, (f.b[1] - f.a[1]) / len];
    const n = Math.max(1, Math.round(len / 5.5));
    for (let i = 0; i < n; i++) {
      const r = hash32(f.seed, i, 3);
      if (r % 100 >= f.chance) continue;
      const seen = shown.get(f.room) ?? new Set<number>();
      shown.set(f.room, seen);
      if (seen.size >= ART_COUNT) seen.clear();
      // abwechselnd Plakat, Reiseplakat, Porträt; das nächste Motiv, das im Raum noch fehlt und Platz findet
      const kinds = [
        [0, 1, 2, 3],
        [8, 9, 10, 11],
        [4, 5, 6, 7],
      ];
      let done = false;
      for (let k = 0; k < 3 && !done; k++) {
        const group = kinds[(turn + k) % 3];
        const cell = group.map((_, q) => group[(q + (r >>> 9)) % 4]).find((q) => !seen.has(q));
        if (cell === undefined) continue;
        const wide = cell >= 8,
          w = (wide ? WIDE_W : TALL_W) * f.scale,
          h = (wide ? WIDE_H : TALL_H) * f.scale;
        const cy = Math.max(f.from + 0.1, f.floor + 1.68 - h / 2) + h / 2;
        if (cy + h / 2 + 0.12 > f.top) continue;
        for (const shift of [0, 0.35, -0.35, 0.7, -0.7, 1.4, -1.4]) {
          const u = ((i + 0.5) * len) / n + shift + (((r >>> 17) % 100) / 100 - 0.5) * 0.2;
          if (u - w / 2 < 0.18 || u + w / 2 > len - 0.18) continue;
          const c: [number, number, number] = [f.a[0] + t[0] * u, cy, f.a[1] + t[1] * u];
          if (!fits(c, w + 0.14, h + 0.14, t, f.n)) continue;
          out.push({ cell, c, n: f.n, w, h, framed: framed(cell) });
          seen.add(cell);
          turn++;
          done = true;
          break;
        }
      }
    }
  }
  return out;

  function fits(c: [number, number, number], w: number, h: number, t: number[], n: [number, number, number]) {
    if (switches.some((q) => Math.hypot(q.pos.x - c[0], q.pos.z - c[2]) < 0.6 + w / 2 && Math.abs(q.pos.y - c[1]) < 2.5)) return false;
    for (const a of [-1, -0.5, 0, 0.5, 1])
      for (const b of [-1, 0, 1]) {
        const x = c[0] + (a * t[0] * w) / 2,
          y = c[1] + (b * h) / 2,
          z = c[2] + (a * t[1] * w) / 2;
        if (!world.solid(x - n[0] * 0.03, y, z - n[2] * 0.03)) return false;
        // davor frei: kein Schrank, keine Treppe, keine Säule, die das Bild verdeckt
        for (const d of [0.04, 0.3, 0.55]) if (world.solid(x + n[0] * d, y, z + n[2] * d)) return false;
      }
    const e = 0.05;
    const lo = [0, 1, 2].map((k) => (k === 1 ? c[1] - h / 2 : c[k] - Math.abs((k ? t[1] : t[0]) * w) / 2 - Math.abs(n[k]) * e)),
      hi = [0, 1, 2].map((k) => (k === 1 ? c[1] + h / 2 : c[k] + Math.abs((k ? t[1] : t[0]) * w) / 2 + Math.abs(n[k]) * e));
    if (boxes.some((b) => [0, 1, 2].every((k) => b.min[k] < hi[k] && b.max[k] > lo[k]))) return false;
    if (decals.some((d) => d.n[1] === 0 && [0, 1, 2].every((k) => Math.abs(d.c[k] - c[k]) < Math.abs(d.u[k]) + Math.abs(d.v[k]) + (hi[k] - lo[k]) / 2))) return false;
    // Lampen, Leitungen, Banner und Schilder an der Wand
    return !map.decor.some((d) => Math.abs(d.pos.x - c[0]) < w / 2 + 0.6 && Math.abs(d.pos.z - c[2]) < w / 2 + 0.6 && d.pos.y > c[1] - 1.1 && d.pos.y < c[1] + 1.1);
  }
}

/** Rahmen und Klebestreifen */
export function drawFrames(k: PlaceKit, arts: readonly Art[], wood: boolean) {
  for (const a of arts) {
    k.place(a.c[0], a.c[1], a.c[2], Math.atan2(a.n[0], a.n[2]));
    if (!a.framed) continue;
    const m = wood ? 'oak' : 'blech',
      col = wood ? 0x8a6a4a : 0x23272d,
      b = 0.035;
    for (const s of [-1, 1]) {
      k.box(m, s * (a.w / 2 + b / 2), -a.h / 2 - b, 0.014, b, a.h + 2 * b, 0.028, col);
      k.box(m, 0, s > 0 ? a.h / 2 : -a.h / 2 - b, 0.013, a.w, b, 0.026, col, 0.92);
    }
  }
}

// ------------------------------------------------------------------ Bildtafel
const W = 2048,
  H = 2592,
  CW = 512,
  CH = 720,
  LW = 1024,
  LH = 576;
const FONT = "'Inter', system-ui, 'Segoe UI', Roboto, sans-serif";
const cellRect = (c: number): [number, number, number, number] => (c < 8 ? [(c % 4) * CW, Math.floor(c / 4) * CH, CW, CH] : [((c - 8) % 2) * LW, 2 * CH + Math.floor((c - 8) / 2) * LH, LW, LH]);

export function artGeometry(arts: readonly Art[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (const a of arts) {
    // „rechts“ aus Sicht des Betrachters
    const r = [a.n[2], 0, -a.n[0]],
      d = a.framed ? 0.012 : 0.005;
    const [x, y, w, h] = cellRect(a.cell);
    const base = pos.length / 3;
    for (const [s, t] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      pos.push(a.c[0] + (r[0] * s * a.w) / 2 + a.n[0] * d, a.c[1] + (t * a.h) / 2, a.c[2] + (r[2] * s * a.w) / 2 + a.n[2] * d);
      nor.push(...a.n);
      uv.push((s < 0 ? x + 3 : x + w - 3) / W, 1 - (t < 0 ? y + h - 3 : y + 3) / H);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const RAVEN = '#ff6a1a',
  AEGIS = '#19d3ff';

/** Text in Zeilen umbrechen und zeichnen; liefert die nächste freie Zeile */
function lines(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number): number {
  let row = '';
  for (const w of text.split(' ')) {
    const t = row ? `${row} ${w}` : w;
    if (g.measureText(t).width > max && row) {
      g.fillText(row, x, y);
      y += lh;
      row = w;
    } else row = t;
  }
  if (row) g.fillText(row, x, y);
  return y + lh;
}
/** größte Schrift, mit der `text` in `max` passt */
function fit(g: CanvasRenderingContext2D, weight: number, text: string, max: number, size: number) {
  g.font = `${weight} ${size}px ${FONT}`;
  const w = g.measureText(text).width;
  if (w > max) g.font = `${weight} ${Math.floor((size * max) / w)}px ${FONT}`;
}
/** gebrauchtes Papier: Knicke, vergilbter Rand */
function worn(g: CanvasRenderingContext2D, seed: number) {
  const r = (k: number) => (hash32(seed, k, 77) % 1000) / 1000;
  const v = g.createRadialGradient(CW / 2, CH / 2, CH * 0.3, CW / 2, CH / 2, CH * 0.68);
  v.addColorStop(0, 'rgba(60,40,20,0)');
  v.addColorStop(1, 'rgba(60,40,20,.28)');
  g.fillStyle = v;
  g.fillRect(0, 0, CW, CH);
  for (let i = 0; i < 3; i++) {
    const y = CH * (0.25 + i * 0.25) + (r(i) - 0.5) * 14;
    g.fillStyle = 'rgba(255,255,255,.10)';
    g.fillRect(0, y, CW, 2);
    g.fillStyle = 'rgba(0,0,0,.12)';
    g.fillRect(0, y + 2, CW, 2);
  }
}
/** Signal-Balken aus dem Logo */
function bars(g: CanvasRenderingContext2D, x: number, y: number, s: number, a: string, b: string) {
  for (const [dx, c] of [
    [0, a],
    [0.62, b],
  ] as const) {
    g.fillStyle = c;
    g.beginPath();
    g.moveTo(x + dx * s, y + s);
    g.lineTo(x + dx * s + s * 0.46, y);
    g.lineTo(x + dx * s + s * 0.76, y);
    g.lineTo(x + dx * s + s * 0.3, y + s);
    g.fill();
  }
}

type Draw = (g: CanvasRenderingContext2D) => void;
const POSTERS: Draw[] = [
  // STATIC: Sendeturm mit Wellen
  (g) => {
    g.fillStyle = '#0d1420';
    g.fillRect(0, 0, CW, CH);
    g.lineWidth = 9;
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = i % 2 ? RAVEN : AEGIS;
      g.globalAlpha = 1 - i * 0.09;
      g.beginPath();
      g.arc(CW / 2, 230, 34 + i * 34, Math.PI * 1.08, Math.PI * 1.92);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.strokeStyle = '#f2ead8';
    g.lineWidth = 7;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(CW / 2, 220);
      g.lineTo(CW / 2 + s * 62, 440);
      g.stroke();
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(CW / 2 - s * (14 + i * 14), 270 + i * 50);
        g.lineTo(CW / 2 + s * (28 + i * 14), 320 + i * 50);
        g.stroke();
      }
    }
    g.fillStyle = '#ff4a3a';
    g.beginPath();
    g.arc(CW / 2, 214, 15, 0, 7);
    g.fill();
    g.textAlign = 'center';
    g.fillStyle = '#f2ead8';
    fit(g, 900, 'STATIC', CW - 70, 118);
    g.fillText('STATIC', CW / 2, 562);
    g.fillStyle = RAVEN;
    g.font = `900 74px ${FONT}`;
    g.fillText(WORLD.freq, CW / 2, 632);
    g.fillStyle = '#f2ead8';
    g.font = `600 24px ${FONT}`;
    g.fillText('Eleven years on air. No supervision.', CW / 2, 678);
  },
  // KRAWALL: die Welle schlägt über das Blatt hinaus
  (g) => {
    g.fillStyle = RAVEN;
    g.fillRect(0, 0, CW, CH);
    g.lineJoin = 'miter';
    g.miterLimit = 20;
    for (const [w, c, k] of [
      [46, '#17110d', 1],
      [13, '#ffe7d4', 0.94],
    ] as const) {
      g.lineWidth = w;
      g.strokeStyle = c;
      wave(g, KRAWALL_WAVE, -30, 212, CW + 60, 205 * k);
    }
    g.fillStyle = '#17110d';
    g.fillRect(0, 436, CW, CH);
    g.textAlign = 'center';
    g.fillStyle = RAVEN;
    fit(g, 900, 'KRAWALL', CW - 56, 150);
    g.fillText('KRAWALL', CW / 2, 566);
    g.fillStyle = '#ffe7d4';
    fit(g, 800, 'TURN IT UP.', CW - 200, 52);
    g.fillText('TURN IT UP.', CW / 2, 634);
    g.font = `600 22px ${FONT}`;
    g.fillText('Das Signal gehört allen.', CW / 2, 680);
  },
  // DEAD AIR: eine gerade Linie auf leerem Schirm
  (g) => {
    g.fillStyle = '#0b1a25';
    g.fillRect(0, 0, CW, CH);
    g.strokeStyle = 'rgba(25,211,255,.13)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 15; i++) {
      g.beginPath();
      g.moveTo(0, 26 + i * 28);
      g.lineTo(CW, 26 + i * 28);
      g.moveTo(16 + i * 34, 26);
      g.lineTo(16 + i * 34, 418);
      g.stroke();
    }
    g.strokeStyle = AEGIS;
    g.lineWidth = 9;
    wave(g, DEAD_AIR_WAVE, -10, 222, CW + 20, 150);
    g.fillStyle = '#e9f6fb';
    g.textAlign = 'center';
    fit(g, 900, 'DEAD AIR', CW - 56, 150);
    g.fillText('DEAD AIR', CW / 2, 560);
    g.fillStyle = AEGIS;
    fit(g, 800, 'SILENCE KEEPS US ALIVE.', CW - 80, 52);
    g.fillText('SILENCE KEEPS US ALIVE.', CW / 2, 622);
    g.fillStyle = '#9db7c4';
    g.font = `600 22px ${FONT}`;
    g.fillText('Psst.', CW / 2, 672);
  },
  // THE DEAL
  (g) => {
    g.fillStyle = '#efe5cd';
    g.fillRect(0, 0, CW, CH);
    g.strokeStyle = '#26211a';
    g.lineWidth = 5;
    g.strokeRect(26, 26, CW - 52, CH - 52);
    g.fillStyle = '#26211a';
    g.textAlign = 'center';
    g.font = `700 26px ${FONT}`;
    g.fillText('SIGNAL BAY', CW / 2, 76);
    fit(g, 900, 'THE DEAL', CW - 100, 84);
    g.fillText('THE DEAL', CW / 2, 156);
    bars(g, CW / 2 - 44, 178, 62, RAVEN, '#0a8fb0');
    g.textAlign = 'left';
    let y = 312;
    for (const [i, t] of ['Gestritten wird draußen.', 'Fünf gegen fünf.', 'Wer gewinnt, bestimmt das Programm.', 'Danach trinken alle in derselben Bar.'].entries()) {
      g.fillStyle = RAVEN;
      g.font = `900 54px ${FONT}`;
      g.fillText(String(i + 1), 58, y + 12);
      g.fillStyle = '#26211a';
      g.font = `700 29px ${FONT}`;
      y = lines(g, t, 116, y - (t.length > 25 ? 14 : 0), CW - 170, 36) + (t.length > 25 ? 50 : 52);
    }
  },
];

const face = (g: CanvasRenderingContext2D, who: number, sheet: HTMLImageElement | null) => {
  const p = CAST[who];
  const dark = new THREE.Color(p.color).multiplyScalar(0.16).getStyle();
  g.fillStyle = p.color;
  g.fillRect(0, 0, CW, CH);
  // Strahlen hinter der Figur
  g.fillStyle = 'rgba(255,255,255,.16)';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + who;
    g.beginPath();
    g.moveTo(CW / 2, 330);
    g.lineTo(CW / 2 + Math.cos(a) * 700, 330 + Math.sin(a) * 700);
    g.lineTo(CW / 2 + Math.cos(a + 0.26) * 700, 330 + Math.sin(a + 0.26) * 700);
    g.fill();
  }
  if (sheet) {
    const w = sheet.width / 4,
      h = sheet.height / 3,
      s = 1.06;
    g.drawImage(sheet, p.look * w, (p.side - 1) * h, w, h, CW / 2 - (w * s) / 2, 505 - h * s + 40, w * s, h * s);
  }
  g.fillStyle = dark;
  g.fillRect(0, 505, CW, CH - 505);
  g.fillStyle = '#fff6e6';
  g.textAlign = 'center';
  fit(g, 900, p.name, CW - 70, 96);
  g.fillText(p.name, CW / 2, 592);
  g.font = `600 25px ${FONT}`;
  lines(g, p.line, CW / 2, 634, CW - 70, 32);
};

const travel = (g: CanvasRenderingContext2D, [, name, line]: (typeof TRAVEL)[number], art: HTMLImageElement | null) => {
  if (art) g.drawImage(art, 0, 0, art.width, art.height, 0, 0, LW, LH);
  else {
    const s = g.createLinearGradient(0, 0, 0, LH);
    s.addColorStop(0, '#2d4a63');
    s.addColorStop(1, '#d28a4e');
    g.fillStyle = s;
    g.fillRect(0, 0, LW, LH);
  }
  const s = g.createLinearGradient(0, LH * 0.55, 0, LH);
  s.addColorStop(0, 'rgba(8,12,18,0)');
  s.addColorStop(1, 'rgba(8,12,18,.86)');
  g.fillStyle = s;
  g.fillRect(0, LH * 0.55, LW, LH * 0.45);
  g.strokeStyle = '#f5ecd9';
  g.lineWidth = 14;
  g.strokeRect(7, 7, LW - 14, LH - 14);
  g.textAlign = 'left';
  g.fillStyle = '#fff6e6';
  g.font = `900 92px ${FONT}`;
  g.fillText(name, 52, LH - 88);
  g.font = `600 36px ${FONT}`;
  g.fillText(line, 56, LH - 40);
};

/** Zeichnet die Bildtafel einer Karte; Fotos kommen nach, sobald sie geladen sind. `half`: halbe Auflösung */
export function artTexture(mapId: string, half: boolean): THREE.CanvasTexture {
  const k = half ? 0.375 : 0.75;
  const cv = document.createElement('canvas');
  cv.width = W * k;
  cv.height = H * k;
  const g = cv.getContext('2d')!;
  const set = artSet(mapId);
  const paint = (cell: number, draw: Draw) => {
    const [x, y, w, h] = cellRect(cell);
    g.save();
    g.setTransform(k, 0, 0, k, x * k, y * k);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    draw(g);
    if (cell < 4) worn(g, cell);
    g.restore();
  };
  POSTERS.forEach((d, i) => paint(i, d));
  set.people.forEach((p, i) => paint(4 + i, (c) => face(c, p, null)));
  set.travel.forEach((t, i) => paint(8 + i, (c) => travel(c, t, null)));
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  let gone = false;
  tex.addEventListener('dispose', () => (gone = true));
  // Fotos: ein Bild, das nicht lädt, lässt die gezeichnete Fassung stehen
  const jobs = [
    getImage('cast/people.webp').then((s) => set.people.forEach((p, i) => paint(4 + i, (c) => face(c, p, s)))),
    ...set.travel.map((t, i) => getImage(`art/${t[0]}.webp`).then((s) => paint(8 + i, (c) => travel(c, t, s)))),
  ];
  void Promise.allSettled(jobs).then(() => {
    if (!gone) tex.needsUpdate = true;
  });
  return tex;
}
