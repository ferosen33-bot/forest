import { COND, SANS, disc, fill, rnd, text, type Cell, type Ctx, type Paint } from './placeInk';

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

export const GARDEN: Record<string, Cell> = {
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
