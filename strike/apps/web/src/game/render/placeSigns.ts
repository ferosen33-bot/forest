import { COND, SANS, SERIF, disc, fill, rnd, text, tube, type Cell, type Ctx, type Paint } from './placeInk';

/** Schilder und Anzeigen der unverwechselbaren Orte auf Ironworks (Industrie) und Frostline (Arktis). Alle Namen sind erfunden. */

/** Emailschild: farbiger Grund, heller Rand, Schrauben */
const plate =
  (bg: string, ink: string, lines: readonly (readonly [string, number, number])[], font = SANS, edge = ink): Paint =>
  (c, w, h) => {
    fill(c, bg, 0, 0, w, h);
    c.strokeStyle = edge;
    c.lineWidth = Math.max(3, h * 0.035);
    c.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
    c.fillStyle = ink;
    for (const [s, y, size] of lines) text(c, s, w / 2, h * y, w - h * 0.3, h * size, font);
    for (const x of [h * 0.12, w - h * 0.12]) for (const y of [h * 0.12, h * 0.88]) disc(c, 'rgba(0,0,0,0.45)', x, y, Math.max(2, h * 0.022));
    wear(c, w, h, w + h);
  };

/** Kratzer und Schmutz auf gedruckten Tafeln */
function wear(c: Ctx, w: number, h: number, seed: number) {
  for (let i = 0; i < 26; i++) fill(c, `rgba(${rnd(seed, i, 1) > 0.5 ? '60,34,18' : '20,20,22'},${0.05 + 0.1 * rnd(seed, i, 2)})`, rnd(seed, i, 3) * w, rnd(seed, i, 4) * h, 2 + rnd(seed, i, 5) * w * 0.05, 1 + rnd(seed, i, 6) * h * 0.05);
}

/** Bildschirm mit Rahmen, Kopfzeile und eigenem Inhalt */
const screen =
  (title: string, col: string, body: (c: Ctx, x: number, y: number, w: number, h: number) => void): Paint =>
  (c, w, h) => {
    fill(c, '#04090c', 0, 0, w, h);
    fill(c, col, 0, 0, w, h * 0.1);
    c.fillStyle = '#04090c';
    text(c, title, w * 0.03, h * 0.055, w * 0.7, h * 0.075, COND, 'left');
    text(c, '14:07', w * 0.97, h * 0.055, w * 0.2, h * 0.075, COND, 'right');
    body(c, w * 0.04, h * 0.15, w * 0.92, h * 0.8);
    for (let y = 0; y < h; y += 3) fill(c, 'rgba(0,0,0,0.22)', 0, y, w, 1);
  };

function curve(c: Ctx, x: number, y: number, w: number, h: number, col: string, seed: number, f = 2) {
  c.strokeStyle = col;
  c.lineWidth = 2.5;
  c.beginPath();
  for (let i = 0; i <= 60; i++) {
    const t = i / 60,
      v = 0.5 + 0.28 * Math.sin(t * 6.28 * f + seed) + 0.16 * (rnd(seed, i, 9) - 0.5);
    if (i) c.lineTo(x + t * w, y + h * (1 - v));
    else c.moveTo(x, y + h * (1 - v));
  }
  c.stroke();
}

const process = screen('LEITSTAND · OFEN 2', '#ffb03a', (c, x, y, w, h) => {
  const box = (bx: number, by: number, bw: number, bh: number, col: string, s: string) => {
    c.strokeStyle = col;
    c.lineWidth = 3;
    c.strokeRect(x + bx * w, y + by * h, bw * w, bh * h);
    c.fillStyle = col;
    text(c, s, x + (bx + bw / 2) * w, y + (by + bh / 2) * h, bw * w * 0.86, h * 0.1, COND);
  };
  box(0.02, 0.12, 0.2, 0.62, '#ff7a2a', 'OFEN 2');
  box(0.36, 0.38, 0.22, 0.3, '#ffd06a', 'PFANNE');
  box(0.72, 0.38, 0.24, 0.3, '#6ad0ff', 'KOKILLEN');
  for (const [a, b] of [[0.22, 0.36], [0.58, 0.72]] as const) fill(c, '#ff9a3a', x + a * w, y + 0.52 * h, (b - a) * w, 5);
  c.fillStyle = '#eaf4f8';
  text(c, '1 483 °C', x + w * 0.02, y + h * 0.9, w * 0.3, h * 0.13, SANS, 'left');
  c.fillStyle = '#6aff9a';
  text(c, 'ABSTICH BEREIT', x + w * 0.96, y + h * 0.9, w * 0.45, h * 0.1, COND, 'right');
});

/** Gleisbild des Stellwerks: Gleise als Leuchtstreifen, Weichen, Signale */
const trackPlan: Paint = (c, w, h) => {
  fill(c, '#16201c', 0, 0, w, h);
  for (let i = 0; i < 32; i++) fill(c, 'rgba(0,0,0,0.3)', (i * w) / 32, 0, 1, h);
  for (let i = 0; i < 9; i++) fill(c, 'rgba(0,0,0,0.3)', 0, (i * h) / 9, w, 1);
  c.fillStyle = '#e8efe6';
  text(c, 'STELLWERK NORDHAFEN', w * 0.03, h * 0.12, w * 0.5, h * 0.11, COND, 'left');
  c.lineCap = 'round';
  const rail = (pts: [number, number][], col: string) => {
    c.strokeStyle = col;
    c.lineWidth = h * 0.035;
    c.beginPath();
    pts.forEach(([a, b], i) => (i ? c.lineTo(a * w, b * h) : c.moveTo(a * w, b * h)));
    c.stroke();
  };
  const pale = '#c8d2c4';
  rail([[0.04, 0.36], [0.96, 0.36]], pale);
  rail([[0.04, 0.58], [0.96, 0.58]], pale);
  rail([[0.04, 0.8], [0.7, 0.8]], pale);
  rail([[0.24, 0.58], [0.34, 0.36]], '#ffd34a');
  rail([[0.34, 0.36], [0.62, 0.36]], '#ffd34a');
  rail([[0.04, 0.58], [0.24, 0.58]], '#ffd34a');
  rail([[0.62, 0.8], [0.74, 0.58]], pale);
  rail([[0.74, 0.58], [0.9, 0.58]], '#ff4a3a');
  [0.14, 0.42, 0.56, 0.82].forEach((x, i) => {
    for (const y of [0.29, 0.51]) {
      disc(c, '#0c1210', x * w, y * h, h * 0.034);
      disc(c, (i + (y > 0.4 ? 1 : 0)) % 2 ? '#ff4a3a' : '#5aff8a', x * w, y * h, h * 0.022);
    }
  });
  c.fillStyle = '#e8efe6';
  ['GLEIS 1', 'GLEIS 2', 'KAI'].forEach((s, i) => text(c, s, w * 0.965, h * (0.29 + i * 0.22), w * 0.1, h * 0.07, COND, 'right'));
};

/** Kaffeemaschinen-Tafel der Hafenbar: Kreide auf Schwarz */
const barMenu: Paint = (c, w, h) => {
  fill(c, '#17191a', 0, 0, w, h);
  c.fillStyle = '#f2ead8';
  text(c, 'HEUTE', w / 2, h * 0.1, w * 0.7, h * 0.1, SERIF);
  fill(c, '#f2ead8', w * 0.2, h * 0.17, w * 0.6, 2);
  const list = [['Fischbrötchen', '4,50'], ['Labskaus', '9,00'], ['Pommes', '3,50'], ['Kaffee', '2,00'], ['Pils vom Fass', '4,00'], ['Rum-Tee', '4,50']];
  list.forEach(([a, b], i) => {
    c.fillStyle = i % 2 ? '#ffd58a' : '#f2ead8';
    text(c, a, w * 0.08, h * (0.27 + i * 0.12), w * 0.56, h * 0.075, SERIF, 'left', '400');
    text(c, b, w * 0.92, h * (0.27 + i * 0.12), w * 0.24, h * 0.075, SERIF, 'right', '400');
  });
};

const clock: Paint = (c, w, h) => {
  fill(c, '#14181b', 0, 0, w, h);
  const r = w * 0.47;
  disc(c, '#f7f2e2', w / 2, h / 2, r);
  for (let i = 0; i < 60; i++) {
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate((i * Math.PI) / 30);
    fill(c, '#14181b', i % 5 ? -1 : -3, -r * 0.95, i % 5 ? 2 : 6, i % 5 ? r * 0.07 : r * 0.17);
    c.restore();
  }
  for (const [a, l, b] of [[2.12 * (Math.PI / 6), 0.55, 9], [7 * (Math.PI / 30), 0.82, 6]]) {
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(a);
    fill(c, '#14181b', -b / 2, -r * l, b, r * (l + 0.12));
    c.restore();
  }
  disc(c, '#c8281c', w / 2, h / 2, 6);
};

/** Pfeilschild am Wegweiser */
const arrow =
  (city: string, km: string, bg: string, ink: string): Paint =>
  (c, w, h) => {
    fill(c, bg, 0, 0, w, h);
    for (let i = 0; i < 9; i++) fill(c, `rgba(0,0,0,${0.04 + 0.06 * rnd(city.length, i, 3)})`, 0, rnd(city.length, i, 4) * h, w, 2);
    c.fillStyle = ink;
    text(c, city, h * 0.35, h * 0.54, w * 0.6, h * 0.62, COND, 'left');
    text(c, km, w - h * 0.3, h * 0.56, w * 0.3, h * 0.5, COND, 'right');
  };

const radar: Paint = (c, w, h) => {
  fill(c, '#020a06', 0, 0, w, h);
  const x = w / 2,
    y = h / 2,
    r = w * 0.47;
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#0c5a34');
  g.addColorStop(1, '#04180e');
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
  // Schweif des Suchstrahls
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(90,255,150,${0.02 + 0.014 * i})`;
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, r, -1.9 + i * 0.028, -1.87 + i * 0.028);
    c.fill();
  }
  c.strokeStyle = 'rgba(120,255,170,0.55)';
  c.lineWidth = 1.5;
  for (const q of [0.25, 0.5, 0.75, 1]) {
    c.beginPath();
    c.arc(x, y, r * q, 0, 7);
    c.stroke();
  }
  for (let i = 0; i < 12; i++) {
    c.beginPath();
    c.moveTo(x + Math.cos(i * 0.5236) * r * 0.08, y + Math.sin(i * 0.5236) * r * 0.08);
    c.lineTo(x + Math.cos(i * 0.5236) * r, y + Math.sin(i * 0.5236) * r);
    c.stroke();
  }
  for (const [a, q, s] of [[-1.1, 0.62, 5], [-0.5, 0.36, 4], [1.9, 0.78, 6], [2.5, 0.5, 4]]) disc(c, '#d8ffe4', x + Math.cos(a) * r * q, y + Math.sin(a) * r * q, s);
  c.fillStyle = '#b8ffd0';
  ['000', '090', '180', '270'].forEach((s, i) => text(c, s, x + Math.sin((i * Math.PI) / 2) * r * 0.88, y - Math.cos((i * Math.PI) / 2) * r * 0.88, 40, h * 0.06, COND));
};

/** Lagekarte: Höhenlinien, Station, Flugspuren */
const situation: Paint = (c, w, h) => {
  fill(c, '#03121c', 0, 0, w, h);
  c.lineWidth = 1.6;
  for (let k = 0; k < 9; k++) {
    c.strokeStyle = `rgba(70,190,230,${0.55 - k * 0.04})`;
    for (const [cx, cy, s] of [[0.3, 0.58, 1], [0.72, 0.4, 0.8]] as const) {
      c.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * 6.283,
          r = (0.05 + k * 0.034) * s * (1 + 0.22 * Math.sin(a * 3 + cx * 9) + 0.12 * Math.sin(a * 5 + k * 0.3));
        const px = (cx + Math.cos(a) * r) * w,
          py = cy * h + Math.sin(a) * r * w * 0.8;
        if (i) c.lineTo(px, py);
        else c.moveTo(px, py);
      }
      c.stroke();
    }
  }
  for (let i = 1; i < 10; i++) fill(c, 'rgba(120,220,255,0.12)', (i * w) / 10, 0, 1, h);
  for (let i = 1; i < 6; i++) fill(c, 'rgba(120,220,255,0.12)', 0, (i * h) / 6, w, 1);
  c.strokeStyle = '#ffb04a';
  c.setLineDash([12, 8]);
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(w * 0.05, h * 0.2);
  c.quadraticCurveTo(w * 0.4, h * 0.1, w * 0.72, h * 0.4);
  c.stroke();
  c.setLineDash([]);
  disc(c, '#ff5a3a', w * 0.72, h * 0.4, 9);
  disc(c, '#7affb0', w * 0.3, h * 0.58, 9);
  c.fillStyle = '#e8f8ff';
  text(c, 'STATION 07', w * 0.325, h * 0.58, w * 0.2, h * 0.075, COND, 'left');
  text(c, 'KONTAKT', w * 0.745, h * 0.4, w * 0.2, h * 0.075, COND, 'left');
  text(c, 'LUFTRAUM NORD · 78° N', w * 0.03, h * 0.09, w * 0.5, h * 0.09, COND, 'left');
  c.fillStyle = '#7ad8ff';
  text(c, '−31 °C   WIND 14 M/S', w * 0.97, h * 0.92, w * 0.5, h * 0.075, COND, 'right');
};

/** Eisbär mit Bierkrug: gezeichnetes Wirtshausschild */
const bearSign: Paint = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0b2036');
  g.addColorStop(1, '#17456a');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  const x = h * 0.62,
    y = h * 0.54,
    r = h * 0.3;
  for (const s of [-1, 1]) {
    disc(c, '#e9f2f7', x + s * r * 0.75, y - r * 0.8, r * 0.34);
    disc(c, '#9db8c8', x + s * r * 0.75, y - r * 0.8, r * 0.18);
  }
  disc(c, '#f6fbfd', x, y, r);
  c.fillStyle = '#dfeaf0';
  c.beginPath();
  c.ellipse(x, y + r * 0.42, r * 0.5, r * 0.36, 0, 0, 7);
  c.fill();
  disc(c, '#10181f', x, y + r * 0.22, r * 0.15);
  for (const s of [-1, 1]) disc(c, '#10181f', x + s * r * 0.36, y - r * 0.14, r * 0.09);
  tube(c, 'ZUM EISBÄREN', w * 0.6, h * 0.42, w * 0.66, h * 0.36, '#4ac8ff');
  c.fillStyle = '#ffcf7a';
  text(c, 'KANTINE · BAR · SEIT 1987', w * 0.6, h * 0.78, w * 0.6, h * 0.16, COND);
};

export const INDUSTRIAL: Record<string, Cell> = {
  gateName: {
    w: 1024,
    h: 128,
    paint: (c, w, h) => {
      fill(c, '#1a2226', 0, 0, w, h);
      fill(c, '#e08a2a', 0, h - 12, w, 12);
      fill(c, '#e08a2a', 0, 0, w, 6);
      c.fillStyle = '#ffe2b0';
      text(c, 'EISENWERK NORD', w / 2, h * 0.5, w * 0.86, h * 0.66);
    },
  },
  gateBack: { w: 1024, h: 128, paint: plate('#1a2226', '#c8ccc4', [['GLÜCK AUF · FEIERABEND', 0.52, 0.5]], COND, '#7a4a20') },
  clock: { w: 200, h: 200, paint: clock },
  furnaceName: { w: 512, h: 160, paint: plate('#b8301c', '#fff0dc', [['OFEN 2', 0.42, 0.56], ['SCHMELZE 1500 °C', 0.8, 0.2]]) },
  warnHot: { w: 256, h: 256, paint: warnHot },
  shipName: {
    w: 1024,
    h: 144,
    paint: (c, w, h) => {
      fill(c, '#efece0', 0, 0, w, h);
      c.fillStyle = '#1b2f45';
      text(c, 'NORDSTERN', w / 2, h * 0.52, w * 0.84, h * 0.86);
      wear(c, w, h, 77);
    },
  },
  draft: {
    w: 72,
    h: 256,
    paint: (c, w, h) => {
      fill(c, '#7a2018', 0, 0, w, h);
      c.fillStyle = '#f0e6da';
      ['8', '7', '6', '5', '4'].forEach((s, i) => text(c, s, w / 2, h * (0.12 + i * 0.19), w * 0.6, h * 0.15));
    },
  },
  barName: {
    w: 1024,
    h: 144,
    paint: (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#12343c');
      g.addColorStop(1, '#0a1c22');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      tube(c, 'KAIKANTE', w * 0.44, h * 0.52, w * 0.64, h * 0.62, '#ffa83a');
      c.fillStyle = '#eaf6f2';
      text(c, 'BAR · IMBISS', w * 0.97, h * 0.5, w * 0.17, h * 0.28, COND, 'right');
    },
  },
  craneLoad: { w: 256, h: 64, paint: plate('#e8b020', '#17150f', [['TRAGLAST 32 t', 0.54, 0.56]], COND) },
  gatePass: { w: 320, h: 144, paint: plate('#f0ece0', '#1c3a34', [['PFORTE 1', 0.34, 0.36], ['Ausweis bitte vorzeigen', 0.72, 0.2]], COND) },
  barMenu: { w: 256, h: 360, paint: barMenu },
  trackPlan: { w: 1024, h: 340, paint: trackPlan },
  process: { w: 420, h: 280, paint: process },
  trend: {
    w: 420,
    h: 280,
    paint: screen('TEMPERATUR · DRUCK', '#5ad0ff', (c, x, y, w, h) => {
      for (let i = 0; i < 6; i++) fill(c, 'rgba(140,210,240,0.2)', x, y + (i * h) / 5, w, 1);
      curve(c, x, y, w, h, '#ff8a3a', 1);
      curve(c, x, y, w, h, '#5affb0', 4, 1.4);
      curve(c, x, y, w, h, '#5ad0ff', 7, 3);
    }),
  },
  locoNumber: { w: 384, h: 96, paint: plate('#c89a1c', '#1a1a18', [['WERKBAHN 07', 0.53, 0.56]], COND) },
  leverPlates: {
    w: 512,
    h: 48,
    paint: (c, w, h) => {
      fill(c, '#1c2226', 0, 0, w, h);
      for (let i = 0; i < 12; i++) {
        fill(c, i % 4 ? '#ece6d4' : '#d83a26', (i + 0.1) * (w / 12), 6, w / 15, h - 12);
        c.fillStyle = i % 4 ? '#1a1a1a' : '#fff';
        text(c, String(i + 1), (i + 0.5) * (w / 12), h * 0.54, w / 20, h * 0.5);
      }
    },
  },
};

function warnHot(c: Ctx, w: number, h: number) {
  fill(c, '#f2b81c', 0, 0, w, h);
  c.fillStyle = '#17150f';
  c.beginPath();
  c.moveTo(w / 2, h * 0.08);
  c.lineTo(w * 0.94, h * 0.76);
  c.lineTo(w * 0.06, h * 0.76);
  c.fill();
  c.fillStyle = '#f2b81c';
  c.beginPath();
  c.moveTo(w / 2, h * 0.2);
  c.lineTo(w * 0.84, h * 0.71);
  c.lineTo(w * 0.16, h * 0.71);
  c.fill();
  c.strokeStyle = '#17150f';
  c.lineWidth = w * 0.035;
  for (const x of [0.4, 0.5, 0.6]) {
    c.beginPath();
    c.moveTo(w * x, h * 0.6);
    c.bezierCurveTo(w * (x - 0.05), h * 0.52, w * (x + 0.05), h * 0.47, w * x, h * 0.38);
    c.stroke();
  }
  fill(c, '#17150f', w * 0.34, h * 0.63, w * 0.32, h * 0.03);
  text(c, 'HEISS', w / 2, h * 0.88, w * 0.8, h * 0.16);
}

const CITIES: [string, string, string, string][] = [
  ['ROSTHAVEN', '1 940 km', '#c8462c', '#fff4e4'],
  ['TOKIO', '6 870 km', '#f0e6cc', '#1c2a38'],
  ['BERLIN', '2 860 km', '#e0a02c', '#1c1c1c'],
  ['NORDPOL', '1 330 km', '#2c6a9a', '#f4faff'],
  ['HAWAII', '9 010 km', '#2f8a6a', '#f4fff8'],
];

export const ARCTIC: Record<string, Cell> = {
  ...Object.fromEntries(CITIES.map(([a, b, bg, ink], i) => [`way${i}`, { w: 384, h: 72, paint: arrow(a, b, bg, ink) }])),
  bunker: {
    w: 1024,
    h: 144,
    paint: (c, w, h) => {
      fill(c, '#2a3438', 0, 0, w, h);
      for (let i = -2; i < 34; i++) {
        c.fillStyle = i % 2 ? '#e0a81c' : '#15181a';
        c.beginPath();
        const x = (i * w) / 32;
        c.moveTo(x, h);
        c.lineTo(x + 22, h - 22);
        c.lineTo(x + 22 + w / 32, h - 22);
        c.lineTo(x + w / 32, h);
        c.fill();
      }
      c.fillStyle = '#f2f4ee';
      text(c, 'KOMMANDO 07', w * 0.5, h * 0.42, w * 0.72, h * 0.62);
      wear(c, w, h, 41);
    },
  },
  doorNumber: {
    w: 256,
    h: 256,
    paint: (c, w, h) => {
      fill(c, '#5a666a', 0, 0, w, h);
      c.fillStyle = '#f0f2ec';
      text(c, '07', w / 2, h * 0.54, w * 0.9, h * 0.9);
      wear(c, w, h, 19);
    },
  },
  bear: { w: 1024, h: 210, paint: bearSign },
  radar: { w: 256, h: 256, paint: radar },
  situation: { w: 1024, h: 460, paint: situation },
  telemetry: {
    w: 360,
    h: 260,
    paint: screen('TELEMETRIE', '#6ae0ff', (c, x, y, w, h) => {
      for (let i = 0; i < 5; i++) fill(c, 'rgba(140,220,250,0.18)', x, y + (i * h) / 4, w, 1);
      curve(c, x, y, w, h * 0.5, '#6affb8', 3, 5);
      curve(c, x, y + h * 0.5, w, h * 0.5, '#ffc05a', 8, 2);
    }),
  },
  mammoth: {
    w: 512,
    h: 128,
    paint: (c, w, h) => {
      fill(c, '#12303c', 0, 0, w, h);
      fill(c, '#5ad0e8', 0, 0, 10, h);
      c.fillStyle = '#f0f8fa';
      text(c, 'WOLLHAARMAMMUT', w * 0.06, h * 0.32, w * 0.86, h * 0.32, SANS, 'left');
      c.fillStyle = '#a8d8e4';
      text(c, 'Fund 07 · Bohrung B · 28 000 Jahre im Eis', w * 0.06, h * 0.68, w * 0.88, h * 0.2, COND, 'left', '400');
    },
  },
  iceStore: { w: 512, h: 96, paint: plate('#e6f0f4', '#12445c', [['EISKERNLAGER  −36 °C', 0.54, 0.52]], COND) },
  greenhouse: { w: 512, h: 96, paint: plate('#1f5a34', '#eafff0', [['GEWÄCHSHAUS', 0.54, 0.6]]) },
  subName: { w: 384, h: 80, paint: plate('#1c2c38', '#ffd23a', [['TAUCHBOOT ORCA 3', 0.54, 0.52]], COND) },
  derrick: { w: 384, h: 96, paint: plate('#c8462c', '#fff4e4', [['BOHRUNG B · 3 212 m', 0.54, 0.5]], COND) },
};
