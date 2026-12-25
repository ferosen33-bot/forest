import { COND, SANS, SERIF, disc, fill, rnd, text, type Cell, type Ctx, type Paint } from './placeInk';

/** Schilder und Anzeigen auf Terrarium (Forschungsgarten). Alle Namen und Arten sind erfunden. */

const GREEN = '#1f6b4a',
  INK = '#17302a',
  PAPER = '#f3f7f1';

/** Blattzeichen der Anlage: Kreis, darin ein Blatt aus zwei Bögen */
export function leafMark(c: Ctx, x: number, y: number, r: number, bg: string, ink: string) {
  disc(c, bg, x, y, r);
  c.fillStyle = ink;
  c.beginPath();
  c.moveTo(x - r * 0.52, y + r * 0.5);
  c.quadraticCurveTo(x - r * 0.62, y - r * 0.5, x + r * 0.58, y - r * 0.58);
  c.quadraticCurveTo(x + r * 0.5, y + r * 0.62, x - r * 0.52, y + r * 0.5);
  c.fill();
  c.strokeStyle = bg;
  c.lineWidth = r * 0.09;
  c.beginPath();
  c.moveTo(x - r * 0.7, y + r * 0.68);
  c.quadraticCurveTo(x - r * 0.1, y + r * 0.1, x + r * 0.34, y - r * 0.34);
  c.stroke();
}

/** Wegweiser im Haus: heller Grund, grünes Zeichen, Titel und Zusatz */
const house =
  (title: string, sub: string, bg = PAPER, ink = INK, mark = GREEN): Paint =>
  (c, w, h) => {
    fill(c, bg, 0, 0, w, h);
    leafMark(c, h * 0.5, h * 0.5, h * 0.33, mark, bg);
    c.fillStyle = ink;
    text(c, title, h * 0.98, h * 0.42, w - h * 1.15, h * 0.42, SANS, 'left');
    c.globalAlpha = 0.72;
    text(c, sub, h, h * 0.75, w - h * 1.2, h * 0.19, COND, 'left');
    c.globalAlpha = 1;
  };

const screen =
  (title: string, col: string, body: (c: Ctx, w: number, h: number) => void): Paint =>
  (c, w, h) => {
    fill(c, '#04100d', 0, 0, w, h);
    fill(c, col, 0, 0, w, h * 0.13);
    c.fillStyle = '#04100d';
    text(c, title, w * 0.03, h * 0.07, w * 0.8, h * 0.09, COND, 'left');
    body(c, w, h);
    for (let y = 0; y < h; y += 3) fill(c, 'rgba(0,0,0,0.2)', 0, y, w, 1);
  };

function graph(c: Ctx, x: number, y: number, w: number, h: number, col: string, seed: number) {
  c.strokeStyle = col;
  c.lineWidth = 3;
  c.beginPath();
  for (let i = 0; i <= 50; i++) {
    const v = 0.5 + 0.3 * Math.sin(i * 0.22 + seed) + 0.14 * (rnd(seed, i, 4) - 0.5);
    if (i) c.lineTo(x + (i / 50) * w, y + h * (1 - v));
    else c.moveTo(x, y + h * (1 - v));
  }
  c.stroke();
}

const climate = screen('KUPPELKLIMA', '#5fe0a0', (c, w, h) => {
  c.fillStyle = '#d8ffe8';
  text(c, '27,4 °C', w * 0.05, h * 0.33, w * 0.4, h * 0.22, SANS, 'left');
  text(c, '88 %', w * 0.6, h * 0.33, w * 0.36, h * 0.22, SANS, 'left');
  c.fillStyle = '#7fd8ac';
  text(c, 'LUFT', w * 0.05, h * 0.5, w * 0.3, h * 0.09, COND, 'left');
  text(c, 'FEUCHTE', w * 0.6, h * 0.5, w * 0.3, h * 0.09, COND, 'left');
  graph(c, w * 0.05, h * 0.58, w * 0.9, h * 0.36, '#5fe0a0', 3);
});

const algaeScreen = screen('REAKTOR A', '#b8ff4a', (c, w, h) => {
  const v = [0.82, 0.64, 0.9, 0.71, 0.55];
  v.forEach((q, i) => {
    const x = w * (0.08 + i * 0.18);
    fill(c, 'rgba(184,255,74,0.15)', x, h * 0.24, w * 0.12, h * 0.56);
    fill(c, '#b8ff4a', x, h * (0.8 - 0.56 * q), w * 0.12, h * 0.56 * q);
  });
  c.fillStyle = '#e8ffc8';
  text(c, 'DICHTE 4,2 g/l', w * 0.5, h * 0.9, w * 0.9, h * 0.11, COND);
});

/** Schubladen des Samenarchivs: je Feld ein Etikett mit Nummer und erfundener Art */
const seeds: Paint = (c, w, h) => {
  const names = ['Glasfarn', 'Nebelranke', 'Bernsteinmoos', 'Silbergras', 'Tropfenblatt', 'Kuppelrebe', 'Basaltblume', 'Mondklette', 'Fächerwurz', 'Lichtdorn', 'Regenlilie', 'Zunderbeere'];
  fill(c, '#d9e2de', 0, 0, w, h);
  const nx = 8,
    ny = 8;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const x = (i * w) / nx,
        y = (j * h) / ny,
        r = rnd(i, j, 7);
      fill(c, `rgba(${r > 0.5 ? '255,255,255' : '40,70,60'},${0.05 + 0.1 * rnd(i, j, 8)})`, x + 2, y + 2, w / nx - 4, h / ny - 4);
      fill(c, 'rgba(20,40,34,0.75)', x, y, w / nx, 2);
      fill(c, 'rgba(20,40,34,0.75)', x, y, 2, h / ny);
      fill(c, '#fbfcf8', x + 9, y + 9, w / nx - 18, h / ny * 0.4);
      c.fillStyle = INK;
      text(c, `${String.fromCharCode(65 + j)}${i + 1}`, x + 13, y + 9 + (h / ny) * 0.2, 24, 15, SANS, 'left');
      text(c, names[Math.floor(rnd(i, j, 9) * names.length)], x + 40, y + 9 + (h / ny) * 0.2, w / nx - 54, 12, COND, 'left', '600');
      fill(c, '#5f6e68', x + w / nx / 2 - 14, y + (h / ny) * 0.68, 28, 6);
    }
};

const planterTag =
  (name: string, latin: string): Paint =>
  (c, w, h) => {
    fill(c, INK, 0, 0, w, h);
    c.fillStyle = '#eaf4ec';
    text(c, name, w / 2, h * 0.36, w * 0.9, h * 0.34, SANS);
    text(c, latin, w / 2, h * 0.72, w * 0.9, h * 0.22, COND, 'center', 'italic 400');
  };

/** Lageplan der Anlage (Umrisse wie die Karte: x 1 m = 4 px) */
const plan: Paint = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#0e2a22');
  g.addColorStop(1, '#0a1c18');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(95,224,160,0.09)';
  c.lineWidth = 1;
  for (let x = 0; x < w; x += 26) c.strokeRect(x, -5, 26, h + 10);
  for (let y = 0; y < h; y += 26) c.strokeRect(-5, y, w + 10, 26);
  const s = (h * 0.86) / 124,
    X = (x: number) => w * 0.6 + x * s,
    Z = (z: number) => h * 0.52 + z * s;
  const block = (x0: number, z0: number, x1: number, z1: number, col: string, line = 'rgba(200,255,226,0.75)') => {
    fill(c, col, X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
    c.strokeStyle = line;
    c.lineWidth = 1.6;
    c.strokeRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);
  };
  for (const [a, b, d, e] of [[-53, 12, -36, 60], [-36, 52, 53, 60], [-53, -47, 53, -38], [40, 4, 54, 24]]) block(a, b, d, e, 'rgba(95,224,160,0.1)', 'rgba(95,224,160,0.3)');
  block(-53, -28, -28, -4, 'rgba(60,150,200,0.42)');
  block(26, -34, 56, -4, 'rgba(210,80,170,0.42)');
  for (const [a, b, d, e] of [[-10, 18, 10, 30], [-38, 4, -22, 12], [-28, -12, -22, -4], [22, -12, 26, -4], [-6, -30, 6, -18], [10, 18, 20, 28], [-36, -38, -24, -28], [10, -30, 20, -18], [16, 48, 40, 56], [40, 24, 52, 56]]) block(a, b, d, e, 'rgba(220,255,236,0.16)');
  disc(c, 'rgba(95,224,160,0.35)', X(0), Z(0), 22 * s);
  c.strokeStyle = '#a8ffd4';
  c.lineWidth = 2.4;
  c.beginPath();
  c.arc(X(0), Z(0), 25 * s, 0, 7);
  c.stroke();
  for (let i = 0; i < 12; i++) disc(c, i % 2 ? '#3f9a5c' : '#2c7a4c', X(Math.sin(i * 1.7) * 13), Z(Math.cos(i * 1.7) * 13), 3.2 * s);
  c.strokeStyle = '#ffd98a';
  c.setLineDash([9, 6]);
  c.beginPath();
  c.moveTo(X(-44.5), 0);
  c.lineTo(X(-44.5), h);
  c.stroke();
  c.setLineDash([]);
  const pin = (n: string, x: number, z: number, col: string) => {
    disc(c, col, X(x), Z(z), 13);
    c.fillStyle = '#06120e';
    text(c, n, X(x), Z(z) + 1, 22, 17, SANS);
  };
  pin('A', -42, -16, '#7ad0ff');
  pin('B', 42, -19, '#ff9ade');
  pin('1', 0, 0, '#a8ffd4');
  pin('2', 28, 52, '#ffd98a');
  pin('3', -30, 8, '#f2f7ee');
  c.fillStyle = '#eafff4';
  text(c, 'LAGEPLAN', w * 0.03, h * 0.1, w * 0.24, h * 0.085, SANS, 'left');
  c.fillStyle = '#7fd8ac';
  text(c, 'Forschungsgarten Terrarium', w * 0.03, h * 0.175, w * 0.25, h * 0.042, COND, 'left');
  [['1', 'Kuppel', '#a8ffd4'], ['A', 'Wasserwerk', '#7ad0ff'], ['B', 'Hydrokultur', '#ff9ade'], ['2', 'Samenarchiv', '#ffd98a'], ['3', 'Café', '#f2f7ee']].forEach(([n, s2, col], i) => {
    const y = h * (0.32 + i * 0.105);
    disc(c, col, w * 0.05, y, 12);
    c.fillStyle = '#06120e';
    text(c, n, w * 0.05, y + 1, 20, 15, SANS);
    c.fillStyle = '#d8f4e4';
    text(c, s2, w * 0.085, y + 1, w * 0.18, h * 0.05, COND, 'left');
  });
};

/** Blatt aus dem Herbarium: gemalte Pflanze, Bleistiftnotizen, Etikett. Arten sind erfunden. */
const herb =
  (kind: 0 | 1 | 2 | 3, name: string, latin: string, sheet: string): Paint =>
  (c, w, h) => {
    fill(c, '#f1ead8', 0, 0, w, h);
    for (let i = 0; i < 240; i++) fill(c, `rgba(120,96,56,${0.015 + 0.03 * rnd(i, kind, 51)})`, rnd(i, 1, kind) * w, rnd(i, 2, kind) * h, 3 + 26 * rnd(i, 3, kind), 1 + 3 * rnd(i, 4, kind));
    const leaf = (x: number, y: number, a: number, len: number, wide: number, col: string) => {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      const g = c.createLinearGradient(0, -wide, 0, wide);
      g.addColorStop(0, col);
      g.addColorStop(0.48, col);
      g.addColorStop(0.52, 'rgba(20,46,24,0.92)');
      g.addColorStop(1, col);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(len * 0.38, -wide * 1.25, len, 0);
      c.quadraticCurveTo(len * 0.38, wide * 1.25, 0, 0);
      c.fill();
      c.strokeStyle = 'rgba(232,240,200,0.55)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(len * 0.94, 0);
      for (let q = 1; q < 6; q++) {
        const u = (len * q) / 7;
        c.moveTo(u, 0), c.lineTo(u + len * 0.1, -wide * 0.52), c.moveTo(u, 0), c.lineTo(u + len * 0.1, wide * 0.52);
      }
      c.stroke();
      c.restore();
    };
    const stem = (pts: number[], wd: number, col = '#4c6b34') => {
      c.strokeStyle = col;
      c.lineWidth = wd;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(pts[0], pts[1]);
      c.bezierCurveTo(pts[2], pts[3], pts[4], pts[5], pts[6], pts[7]);
      c.stroke();
    };
    const at = (p: number[], t: number): [number, number, number] => {
      const q = (a: number, b: number, d: number, e: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * d + t ** 3 * e;
      const e = 0.01,
        x = q(p[0], p[2], p[4], p[6]),
        y = q(p[1], p[3], p[5], p[7]);
      const t2 = t + e;
      const q2 = (a: number, b: number, d: number, f: number) => (1 - t2) ** 3 * a + 3 * (1 - t2) ** 2 * t2 * b + 3 * (1 - t2) * t2 * t2 * d + t2 ** 3 * f;
      return [x, y, Math.atan2(q2(p[1], p[3], p[5], p[7]) - y, q2(p[0], p[2], p[4], p[6]) - x)];
    };
    const X = (u: number) => u * w,
      Y = (v: number) => v * h;
    // Wurzeln
    for (let i = 0; i < 9; i++) stem([X(0.5), Y(0.7), X(0.5 + (i - 4) * 0.02), Y(0.74), X(0.5 + (i - 4) * 0.045), Y(0.74 + 0.02 * rnd(i, 1, 52)), X(0.5 + (i - 4) * 0.05), Y(0.78 + 0.035 * rnd(i, 2, 52))], 1.6, '#8a6a44');
    if (kind === 0) {
      // Farn: gefiederte Wedel
      for (const [ex, ey, cx] of [[0.24, 0.2, 0.44], [0.5, 0.1, 0.5], [0.77, 0.19, 0.56], [0.14, 0.44, 0.36], [0.87, 0.42, 0.64]]) {
        const p = [X(0.5), Y(0.7), X(0.5), Y(0.5), X(cx), Y(ey + 0.12), X(ex), Y(ey)];
        stem(p, 2.4);
        for (let i = 3; i < 23; i++) {
          const [x, y, a] = at(p, i / 23),
            l = w * 0.13 * Math.sin(Math.PI * (0.12 + 0.86 * (1 - i / 23)));
          for (const s of [-1, 1]) leaf(x, y, a + s * 1.12, l, l * 0.13, i % 3 ? '#4f7f38' : '#5f8f42');
        }
      }
    } else if (kind === 1) {
      // Lilie: große Blätter, Blüte
      for (const [a, l] of [[-2.5, 0.42], [-0.62, 0.44], [-2.15, 0.36], [-0.98, 0.37]]) leaf(X(0.5), Y(0.66), a, w * l, w * 0.07, '#47774a');
      const p = [X(0.5), Y(0.7), X(0.47), Y(0.5), X(0.55), Y(0.36), X(0.51), Y(0.22)];
      stem(p, 4.5);
      for (let i = 0; i < 7; i++) {
        const a = -Math.PI / 2 + (i - 3) * 0.5;
        leaf(X(0.51), Y(0.225), a, w * 0.25, w * 0.045, i % 2 ? '#d8708a' : '#e58ba0');
      }
      for (let i = 0; i < 5; i++) stem([X(0.51), Y(0.225), X(0.51), Y(0.18), X(0.51 + (i - 2) * 0.03), Y(0.15), X(0.51 + (i - 2) * 0.05), Y(0.13)], 1.5, '#c8a030'), disc(c, '#e8b830', X(0.51 + (i - 2) * 0.05), Y(0.128), 4);
    } else if (kind === 2) {
      // Ranke mit Herzblättern und Beeren
      const p = [X(0.5), Y(0.7), X(0.1), Y(0.5), X(0.95), Y(0.36), X(0.4), Y(0.09)];
      stem(p, 3.4, '#6a5a34');
      for (let i = 1; i < 13; i++) {
        const [x, y, a] = at(p, i / 13);
        leaf(x, y, a + (i % 2 ? 1.15 : -1.15), w * (0.2 - 0.008 * i), w * (0.075 - 0.002 * i), i % 3 ? '#557f36' : '#7d9a3c');
        if (i % 3 === 1) for (let q = 0; q < 4; q++) disc(c, q % 2 ? '#7a2f52' : '#93406a', x + (q - 1.5) * 8, y + 11 + (q % 2) * 7, 6);
      }
    } else {
      // Sukkulente mit Ausläufern
      for (let r = 5; r > 0; r--) for (let i = 0; i < 6 + r * 2; i++) leaf(X(0.5), Y(0.45), (i / (6 + r * 2)) * 6.283 + r * 0.4, w * (0.07 + r * 0.056), w * (0.026 + r * 0.007), ['#8fae6a', '#7ba064', '#6b925c', '#5d8456', '#4f764e'][r - 1]);
      stem([X(0.5), Y(0.7), X(0.5), Y(0.62), X(0.5), Y(0.55), X(0.5), Y(0.5)], 6);
    }
    // Schnitt und Notizen
    c.fillStyle = 'rgba(70,60,44,0.8)';
    text(c, sheet, X(0.08), Y(0.05), w * 0.4, h * 0.028, SERIF, 'left', 'italic 400');
    text(c, 'fol.', X(0.8), Y(0.6), w * 0.2, h * 0.026, SERIF, 'left', 'italic 400');
    stem([X(0.79), Y(0.59), X(0.75), Y(0.57), X(0.72), Y(0.55), X(0.68), Y(0.52)], 1, 'rgba(70,60,44,0.6)');
    fill(c, '#fbf8ee', X(0.1), Y(0.84), w * 0.8, h * 0.12);
    c.strokeStyle = 'rgba(70,60,44,0.55)';
    c.lineWidth = 1.5;
    c.strokeRect(X(0.1), Y(0.84), w * 0.8, h * 0.12);
    c.fillStyle = '#2b2a22';
    text(c, name, X(0.5), Y(0.882), w * 0.72, h * 0.042, SERIF, 'center', '700');
    text(c, latin, X(0.5), Y(0.93), w * 0.72, h * 0.03, SERIF, 'center', 'italic 400');
  };

/** Weißwandtafel im Labor */
const white: Paint = (c, w, h) => {
  fill(c, '#f5f8f6', 0, 0, w, h);
  for (let i = 0; i < 14; i++) fill(c, 'rgba(60,90,110,0.03)', rnd(i, 1, 61) * w, rnd(i, 2, 61) * h, 160 * rnd(i, 3, 61), 30);
  const line = (col: string, pts: number[], wd = 3) => {
    c.strokeStyle = col;
    c.lineWidth = wd;
    c.lineJoin = c.lineCap = 'round';
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) c.lineTo(pts[i] * w, pts[i + 1] * h);
    c.stroke();
  };
  const HAND = "'Comic Sans MS', 'Segoe Print', 'DejaVu Sans', cursive";
  c.fillStyle = '#1c4fa0';
  text(c, 'Wuchs Reihe B', w * 0.05, h * 0.1, w * 0.4, h * 0.085, HAND, 'left', '600');
  line('#1c4fa0', [0.05, 0.16, 0.36, 0.155], 2);
  line('#26302c', [0.07, 0.24, 0.07, 0.72, 0.42, 0.72]);
  line('#2f7a48', [0.07, 0.69, 0.13, 0.66, 0.19, 0.57, 0.25, 0.46, 0.31, 0.38, 0.4, 0.33]);
  line('#b03028', [0.07, 0.7, 0.14, 0.69, 0.21, 0.65, 0.28, 0.62, 0.4, 0.6]);
  c.fillStyle = '#2f7a48';
  text(c, 'rosa Licht', w * 0.27, h * 0.31, w * 0.2, h * 0.055, HAND, 'left', '600');
  c.fillStyle = '#b03028';
  text(c, 'weiß', w * 0.34, h * 0.55, w * 0.2, h * 0.055, HAND, 'left', '600');
  c.fillStyle = '#26302c';
  text(c, 'Tage', w * 0.36, h * 0.785, w * 0.2, h * 0.05, HAND, 'left', '600');
  ['6 CO₂ + 6 H₂O', '→ C₆H₁₂O₆ + 6 O₂'].forEach((s, i) => text(c, s, w * 0.5, h * (0.12 + i * 0.1), w * 0.46, h * 0.075, HAND, 'left', '600'));
  c.fillStyle = '#1c4fa0';
  ['□ pH-Sonden eichen', '☑ Pumpe 3 tauschen', '□ Proben ins Archiv', '□ Düsen spülen'].forEach((s, i) => text(c, s, w * 0.5, h * (0.38 + i * 0.1), w * 0.3, h * 0.06, HAND, 'left', '600'));
  // Blatt mit Maßpfeil
  line('#2f7a48', [0.86, 0.86, 0.84, 0.7, 0.86, 0.5, 0.9, 0.38, 0.94, 0.5, 0.96, 0.7, 0.9, 0.84, 0.86, 0.86]);
  line('#2f7a48', [0.86, 0.86, 0.9, 0.62, 0.9, 0.4], 2);
  for (const [x, y, col] of [[0.09, 0.84, '#ffe27a'], [0.19, 0.85, '#ffb3c4'], [0.29, 0.835, '#b8f0a8']] as const) {
    fill(c, 'rgba(0,0,0,0.12)', x * w + 3, y * h + 3, w * 0.075, h * 0.13);
    fill(c, col, x * w, y * h, w * 0.075, h * 0.13);
    for (let i = 0; i < 3; i++) line('rgba(40,40,40,0.6)', [x + 0.01, y + 0.03 + i * 0.035, x + 0.055 - 0.01 * i, y + 0.03 + i * 0.035], 1.6);
  }
};

export const GARDEN: Record<string, Cell> = {
  plan: { w: 700, h: 405, paint: plan },
  herb0: { w: 330, h: 440, paint: herb(0, 'Glasfarn', 'Vitreopteris lucida', 'Blatt 14') },
  herb1: { w: 330, h: 440, paint: herb(1, 'Regenlilie', 'Pluvilium roseum', 'Blatt 27') },
  herb2: { w: 330, h: 440, paint: herb(2, 'Nebelranke', 'Nebulivitis scandens', 'Blatt 31') },
  herb3: { w: 330, h: 440, paint: herb(3, 'Basaltrose', 'Petrosemper viridis', 'Blatt 40') },
  white: { w: 640, h: 320, paint: white },
  dome: { w: 1024, h: 160, paint: house('TERRARIUM', 'Forschungsgarten unter Glas') },
  water: { w: 760, h: 140, paint: house('WASSERWERK', 'Algenreaktoren · Aufbereitung · A', PAPER, INK, '#2b6f9a') },
  hydro: { w: 760, h: 140, paint: house('HYDROKULTUR', 'Pflanzhalle · B', PAPER, INK, '#a03a86') },
  archive: { w: 760, h: 140, paint: house('SAMENARCHIV', 'Lagerung bei −18 °C', PAPER, INK, '#8a6a2a') },
  mist: { w: 380, h: 120, paint: house('BEWÄSSERUNG', 'Kuppel · Düsen 1–4', '#12382c', '#eaf6ee', '#5fe0a0') },
  gate: { w: 380, h: 120, paint: house('SCHOTT', 'Taste schließt und öffnet', '#3a2a10', '#fff0d0', '#f0a83a') },
  climate: { w: 420, h: 260, paint: climate },
  algaeScreen: { w: 420, h: 260, paint: algaeScreen },
  // Bildschirme von Leitstand und Labor (controldesk, labbench)
  process: { w: 420, h: 280, paint: algaeScreen },
  trend: { w: 420, h: 280, paint: climate },
  telemetry: { w: 360, h: 260, paint: climate },
  seeds: { w: 1000, h: 800, paint: seeds },
  // Kreidetafel des Cafés
  board: {
    w: 256,
    h: 384,
    paint: (c, w, h) => {
      fill(c, '#1f2a26', 0, 0, w, h);
      for (let i = 0; i < 40; i++) fill(c, 'rgba(255,255,255,0.025)', rnd(i, 1, 4) * w, rnd(i, 2, 5) * h, 60 * rnd(i, 3, 6), 26);
      c.fillStyle = '#eef6ee';
      text(c, 'Glashaus-Café', w / 2, 46, 216, 34, SANS);
      fill(c, '#5fe0a0', 48, 76, 160, 3);
      ['Kräutertee   2,00', 'Kaffee   2,40', 'Salat aus Halle B   5,80', 'Algenkeks   1,50', 'Suppe   4,20'].forEach((s, i) => text(c, s, w / 2, 116 + i * 45, 220, 23, COND, 'center', '500'));
      c.fillStyle = '#b8ff9a';
      text(c, 'Heute frisch geerntet', w / 2, 352, 214, 23, COND, 'center', 'italic 500');
    },
  },
  tag0: { w: 300, h: 100, paint: planterTag('Schirmpalme', 'Umbraria alta') },
  tag1: { w: 300, h: 100, paint: planterTag('Fensterblatt', 'Lucifolia magna') },
  tag2: { w: 300, h: 100, paint: planterTag('Kuppelfarn', 'Vitreopteris') },
  line: {
    w: 620,
    h: 110,
    paint: (c, w, h) => {
      fill(c, INK, 0, 0, w, h);
      fill(c, '#5fe0a0', h * 0.2, h * 0.25, h * 0.9, h * 0.5);
      c.fillStyle = INK;
      text(c, 'M1', h * 0.65, h * 0.52, h * 0.8, h * 0.4, SANS);
      c.fillStyle = '#eafff2';
      text(c, 'KUPPELBAHNHOF', h * 1.35, h * 0.52, w - h * 1.6, h * 0.5, SANS, 'left');
    },
  },
};
