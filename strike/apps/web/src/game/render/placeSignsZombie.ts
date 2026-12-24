import { COND, SANS, SERIF, disc, fill, rnd, text, tube, type Cell, type Ctx, type Paint } from './placeInk';

/** Schilder der unverwechselbaren Orte auf den Zombie-Karten (ZE Outbreak). Alle Namen und Filmtitel sind erfunden. */

/** Schmutz und Kratzer */
function grime(c: Ctx, w: number, h: number, seed: number, n = 30) {
  for (let i = 0; i < n; i++) fill(c, `rgba(${rnd(seed, i, 1) > 0.5 ? '50,34,20' : '14,14,16'},${0.05 + 0.12 * rnd(seed, i, 2)})`, rnd(seed, i, 3) * w, rnd(seed, i, 4) * h, 2 + rnd(seed, i, 5) * w * 0.05, 1 + rnd(seed, i, 6) * h * 0.06);
}
/** Jahrmarktschild: farbiger Grund mit Strahlen, Schrift mit dunkler Kontur, Rand aus Glühlampen (einige aus) */
const fair =
  (s: string, a: string, b: string, ink: string, seed: number): Paint =>
  (c, w, h) => {
    fill(c, a, 0, 0, w, h);
    c.fillStyle = b;
    for (let i = 0; i < 24; i += 2) {
      c.beginPath();
      c.moveTo(w / 2, h * 1.2);
      c.arc(w / 2, h * 1.2, w, Math.PI + (i * Math.PI) / 24, Math.PI + ((i + 1) * Math.PI) / 24);
      c.fill();
    }
    c.font = `700 ${h * 0.6}px ${SERIF}`;
    const m = c.measureText(s).width,
      size = Math.min(h * 0.6, (h * 0.6 * (w - h * 0.7)) / m);
    c.font = `700 ${size}px ${SERIF}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = '#1a0c10';
    c.lineWidth = size * 0.16;
    c.strokeText(s, w / 2, h * 0.53);
    c.fillStyle = ink;
    c.fillText(s, w / 2, h * 0.53);
    const step = h * 0.17;
    for (let x = step / 2, i = 0; x < w; x += step, i++)
      for (const y of [h * 0.07, h * 0.93]) {
        const dead = rnd(seed, i, y > h / 2 ? 1 : 2) < 0.22;
        if (!dead) disc(c, 'rgba(255,220,140,0.35)', x, y, h * 0.07);
        disc(c, dead ? '#4a3a2c' : '#fff3cf', x, y, h * 0.038);
      }
  };

const target: Paint = (c, w, h) => {
  fill(c, '#e8dcc0', 0, 0, w, h);
  for (const [r, col] of [[0.46, '#b0281c'], [0.36, '#f4ead2'], [0.26, '#b0281c'], [0.16, '#f4ead2'], [0.07, '#1a1a1a']] as const) disc(c, col, w / 2, h / 2, w * r);
  for (let i = 0; i < 9; i++) disc(c, '#0c0a08', w * (0.2 + 0.6 * rnd(7, i, 1)), h * (0.2 + 0.6 * rnd(7, i, 2)), 2.4);
};

const hub: Paint = (c, w, h) => {
  fill(c, '#101014', 0, 0, w, h);
  disc(c, '#7a1220', w / 2, h / 2, w * 0.49);
  c.fillStyle = '#ffcf4a';
  for (let i = 0; i < 12; i++) {
    c.save();
    c.translate(w / 2, h / 2);
    c.rotate((i * Math.PI) / 6);
    c.beginPath();
    c.moveTo(0, -w * 0.47);
    c.lineTo(w * 0.06, -w * 0.16);
    c.lineTo(-w * 0.06, -w * 0.16);
    c.fill();
    c.restore();
  }
  disc(c, '#fff0c0', w / 2, h / 2, w * 0.17);
  c.fillStyle = '#7a1220';
  text(c, '1987', w / 2, h / 2 + 2, w * 0.28, h * 0.13, SERIF);
};

const station: Paint = (c, w, h) => {
  fill(c, '#123a7c', 0, 0, w, h);
  fill(c, '#f2f4f6', 0, h * 0.86, w, h * 0.05);
  disc(c, '#e8b41c', h * 0.52, h * 0.45, h * 0.3);
  c.fillStyle = '#17130a';
  text(c, '4', h * 0.52, h * 0.47, h * 0.5, h * 0.42);
  c.fillStyle = '#f4f7fa';
  text(c, 'Marktplatz', h, h * 0.46, w - h * 2.4, h * 0.52, SANS, 'left');
  text(c, '→', w - h * 0.6, h * 0.42, h, h * 0.6);
};

const LINES: [string, [number, number][]][] = [
  ['#e8b41c', [[0.06, 0.62], [0.24, 0.62], [0.4, 0.46], [0.62, 0.46], [0.78, 0.62], [0.94, 0.62]]],
  ['#d23a2c', [[0.16, 0.2], [0.32, 0.36], [0.4, 0.46], [0.52, 0.62], [0.52, 0.88]]],
  ['#2f8a5a', [[0.08, 0.86], [0.3, 0.86], [0.44, 0.74], [0.62, 0.46], [0.74, 0.32], [0.92, 0.32]]],
  ['#3a7ad0', [[0.62, 0.18], [0.62, 0.46], [0.7, 0.74], [0.9, 0.86]]],
];
const metroMap: Paint = (c, w, h) => {
  fill(c, '#f2f3ee', 0, 0, w, h);
  fill(c, '#123a7c', 0, 0, w, h * 0.12);
  c.fillStyle = '#fff';
  text(c, 'LINIENNETZ', w * 0.03, h * 0.065, w * 0.4, h * 0.075, SANS, 'left');
  // Fluss
  c.strokeStyle = '#bcd8e8';
  c.lineWidth = h * 0.09;
  c.beginPath();
  c.moveTo(0, h * 0.4);
  c.bezierCurveTo(w * 0.3, h * 0.2, w * 0.45, h * 0.7, w, h * 0.52);
  c.stroke();
  c.lineJoin = c.lineCap = 'round';
  for (const [col, pts] of LINES) {
    c.strokeStyle = col;
    c.lineWidth = h * 0.026;
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)));
    c.stroke();
    for (const [x, y] of pts) disc(c, '#fff', x * w, y * h, h * 0.018), disc(c, '#222', x * w, y * h, h * 0.01);
  }
  c.fillStyle = '#22262a';
  for (const [s, x, y] of [['Messe', 0.06, 0.56], ['Hafen', 0.94, 0.56], ['Klinikum', 0.24, 0.69], ['Rathaus', 0.4, 0.39], ['Marktplatz', 0.62, 0.53], ['Zoo', 0.16, 0.27], ['Südkreuz', 0.52, 0.94], ['Werft', 0.92, 0.26], ['Nordtor', 0.62, 0.24]] as const) text(c, s, x * w + (x < 0.1 ? 14 : x > 0.9 ? -20 : 0), y * h, w * 0.16, h * 0.042, COND);
  // Warnung quer darüber gesprüht
  c.save();
  c.translate(w * 0.5, h * 0.55);
  c.rotate(-0.16);
  c.fillStyle = 'rgba(200,24,18,0.86)';
  text(c, 'GESPERRT', 0, 0, w * 0.8, h * 0.3, SANS);
  c.restore();
  grime(c, w, h, 9);
};

/** Evakuierungsplan mit Route, Stecknadeln und Zetteln */
const evacMap: Paint = (c, w, h) => {
  fill(c, '#7a5a3a', 0, 0, w, h);
  for (let i = 0; i < 300; i++) fill(c, `rgba(${rnd(3, i, 1) > 0.5 ? '40,24,12' : '160,120,80'},0.18)`, rnd(3, i, 2) * w, rnd(3, i, 3) * h, 5, 3);
  fill(c, '#e8e2cc', w * 0.03, h * 0.06, w * 0.62, h * 0.88);
  c.strokeStyle = 'rgba(60,70,80,0.5)';
  c.lineWidth = 2;
  for (let i = 0; i < 34; i++) c.strokeRect(w * (0.05 + 0.54 * rnd(5, i, 1)), h * (0.12 + 0.72 * rnd(5, i, 2)), w * (0.02 + 0.06 * rnd(5, i, 3)), h * (0.03 + 0.09 * rnd(5, i, 4)));
  c.strokeStyle = '#9cc4d8';
  c.lineWidth = h * 0.08;
  c.beginPath();
  c.moveTo(w * 0.17, h * 0.94);
  c.lineTo(w * 0.2, h * 0.06);
  c.stroke();
  const route: [number, number][] = [[0.1, 0.24], [0.42, 0.22], [0.56, 0.36], [0.56, 0.62], [0.4, 0.78], [0.1, 0.78]];
  c.strokeStyle = '#c8201a';
  c.lineWidth = 7;
  c.setLineDash([18, 10]);
  c.beginPath();
  route.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)));
  c.stroke();
  c.setLineDash([]);
  for (const [x, y] of route) disc(c, '#c8201a', x * w, y * h, 9), disc(c, '#ffb0a8', x * w - 3, y * h - 3, 3);
  c.fillStyle = '#22262a';
  text(c, 'EVAKUIERUNG · SEKTOR 7', w * 0.34, h * 0.115, w * 0.56, h * 0.075, COND);
  c.fillStyle = '#c8201a';
  text(c, 'HELIKOPTER 04:30', w * 0.2, h * 0.88, w * 0.3, h * 0.07, COND);
  // Zettel
  const notes: [number, number, number, string, string][] = [
    [0.69, 0.08, 0.05, '#f4e27a', 'Nicht über die\nHauptstraße!'],
    [0.84, 0.12, -0.06, '#f0ece0', 'Mara, wir sind\nam Fluss. – T.'],
    [0.7, 0.54, -0.04, '#cfe4f0', 'Tor 3 schließt\nnach 8 Sek.'],
    [0.85, 0.58, 0.07, '#f4c8c0', 'Munition:\nU-Bahn'],
  ];
  for (const [x, y, a, col, s] of notes) {
    c.save();
    c.translate(x * w + w * 0.06, y * h + h * 0.18);
    c.rotate(a);
    fill(c, 'rgba(0,0,0,0.3)', -w * 0.058, -h * 0.16, w * 0.125, h * 0.34);
    fill(c, col, -w * 0.063, -h * 0.17, w * 0.125, h * 0.34);
    c.fillStyle = '#24262c';
    s.split('\n').forEach((l, i) => text(c, l, 0, -h * 0.06 + i * h * 0.09, w * 0.11, h * 0.07, SERIF, 'center', 'italic 400'));
    disc(c, '#c8201a', 0, -h * 0.145, 6);
    c.restore();
  }
};

/** Kinoplakate: drei erfundene Filme */
const poster =
  (title: string, sub: string, sky: [string, string], art: (c: Ctx, w: number, h: number) => void): Paint =>
  (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, sky[0]);
    g.addColorStop(1, sky[1]);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    art(c, w, h);
    c.fillStyle = '#f6efe0';
    const words = title.split('\n');
    words.forEach((s, i) => text(c, s, w / 2, h * (0.76 + i * 0.09), w * 0.88, h * 0.09, SANS));
    text(c, sub, w / 2, h * 0.95, w * 0.86, h * 0.032, COND, 'center', '400');
  };
const lift = poster('DIE LETZTE\nETAGE', 'EIN FILM ÜBER 40 STOCKWERKE ANGST', ['#0d1a2c', '#7a1a1c'], (c, w, h) => {
  fill(c, '#05080e', w * 0.28, h * 0.08, w * 0.44, h * 0.6);
  for (let y = 0; y < 13; y++) for (let x = 0; x < 5; x++) fill(c, y === 2 && x === 3 ? '#ff4a30' : rnd(x, y, 3) > 0.7 ? '#ffd27a' : '#141c28', w * (0.31 + x * 0.08), h * (0.105 + y * 0.043), w * 0.05, h * 0.024);
});
const cape = poster('NACHT ÜBER\nKAP NORD', 'AB DONNERSTAG IM GROSSEN SAAL', ['#0a2438', '#2c6a74'], (c, w, h) => {
  disc(c, '#f4ecc8', w * 0.68, h * 0.22, w * 0.13);
  c.fillStyle = '#07141c';
  c.beginPath();
  c.moveTo(0, h * 0.68);
  c.lineTo(w * 0.3, h * 0.5);
  c.lineTo(w * 0.46, h * 0.62);
  c.lineTo(w, h * 0.68);
  c.fill();
  fill(c, '#e8e2d0', w * 0.27, h * 0.3, w * 0.07, h * 0.22);
  fill(c, '#c03024', w * 0.27, h * 0.36, w * 0.07, h * 0.05);
  c.fillStyle = 'rgba(255,240,180,0.32)';
  c.beginPath();
  c.moveTo(w * 0.31, h * 0.31);
  c.lineTo(w, h * 0.34);
  c.lineTo(w, h * 0.5);
  c.fill();
});
const rain = poster('ROTER\nREGEN', 'WER BLEIBT, WIRD NASS', ['#2a0608', '#a01a16'], (c, w, h) => {
  c.strokeStyle = 'rgba(255,90,70,0.5)';
  c.lineWidth = 2;
  for (let i = 0; i < 90; i++) {
    const x = rnd(i, 1, 1) * w,
      y = rnd(i, 2, 1) * h * 0.7;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x - 5, y + 26);
    c.stroke();
  }
  c.fillStyle = '#0c0204';
  c.beginPath();
  c.arc(w / 2, h * 0.34, w * 0.27, Math.PI, 0);
  c.fill();
  fill(c, '#0c0204', w * 0.485, h * 0.32, w * 0.03, h * 0.36);
  fill(c, '#0c0204', w * 0.42, h * 0.46, w * 0.16, h * 0.24);
});

/** Leuchtband des Kinos: schwarze Steckbuchstaben auf heller Fläche, einige fehlen */
const marquee: Paint = (c, w, h) => {
  fill(c, '#fbf2d8', 0, 0, w, h);
  for (const y of [0.36, 0.68]) fill(c, 'rgba(90,70,40,0.35)', 0, h * y, w, 2);
  c.fillStyle = '#16120e';
  text(c, 'DIE LETZTE ETAGE', w * 0.5, h * 0.2, w * 0.9, h * 0.25, COND);
  c.fillStyle = '#a81c14';
  text(c, 'ALLE VORST LLUNGEN F LLEN AUS', w * 0.5, h * 0.53, w * 0.92, h * 0.23, COND);
  c.fillStyle = '#16120e';
  text(c, 'BLEIBT ZU HAUSE', w * 0.5, h * 0.85, w * 0.6, h * 0.2, COND);
};
const astoria: Paint = (c, w, h) => {
  fill(c, '#1c0810', 0, 0, w, h);
  c.strokeStyle = '#ffcf6a';
  c.lineWidth = 5;
  c.strokeRect(7, 7, w - 14, h - 14);
  [...'ASTORIA'].forEach((s, i) => {
    if (i === 4) {
      c.fillStyle = '#3a2430';
      text(c, s, w / 2, h * (0.1 + i * 0.134), w * 0.7, h * 0.1);
    } else tube(c, s, w / 2, h * (0.1 + i * 0.134), w * 0.7, h * 0.1, '#ff4a6a');
  });
};

const tramDest: Paint = (c, w, h) => {
  fill(c, '#0a0c0c', 0, 0, w, h);
  c.fillStyle = '#ffc24a';
  text(c, '7  HAFEN', w / 2, h * 0.54, w * 0.92, h * 0.7, COND);
};

/** Gefahrenschild der Quarantäne (eigene Zeichnung: drei Ringe um einen Kern) */
const hazardSign: Paint = (c, w, h) => {
  fill(c, '#f0b81c', 0, 0, w, h);
  c.strokeStyle = '#17130c';
  c.lineWidth = w * 0.045;
  c.strokeRect(w * 0.04, h * 0.04, w * 0.92, h * 0.92);
  const cx = w / 2,
    cy = h * 0.4;
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 3;
    c.beginPath();
    c.arc(cx + Math.cos(a) * w * 0.13, cy + Math.sin(a) * w * 0.13, w * 0.14, 0, 7);
    c.stroke();
  }
  disc(c, '#17130c', cx, cy, w * 0.06);
  c.fillStyle = '#17130c';
  text(c, 'QUARANTÄNE', w / 2, h * 0.76, w * 0.84, h * 0.12);
  text(c, 'Zutritt verboten', w / 2, h * 0.88, w * 0.8, h * 0.075, COND);
  grime(c, w, h, 77);
};

/** Leuchtkasten: heller Grund, farbige Schrift */
const box =
  (bg: string, ink: string, s: string, sub = ''): Paint =>
  (c, w, h) => {
    fill(c, bg, 0, 0, w, h);
    c.fillStyle = ink;
    text(c, s, w / 2, h * (sub ? 0.4 : 0.54), w - h * 0.5, h * (sub ? 0.52 : 0.66));
    if (sub) text(c, sub, w / 2, h * 0.82, w - h * 0.6, h * 0.2, COND, 'center', '400');
  };

export const OUTBREAK: Record<string, Cell> = {
  fairName: { w: 1024, h: 196, paint: fair('RUMMEL AM FLUSS', '#8c1424', '#b02434', '#ffd86a', 1) },
  shoot: { w: 620, h: 120, paint: fair('SCHIESSBUDE', '#14406a', '#1c5a8c', '#ffe08a', 2) },
  candy: { w: 620, h: 120, paint: fair('ZUCKERWATTE', '#b03a78', '#d05a98', '#fff0f6', 3) },
  lots: { w: 620, h: 120, paint: fair('JEDES LOS GEWINNT', '#1c6a3a', '#2c8a50', '#ffe08a', 4) },
  kasse: { w: 256, h: 80, paint: fair('KASSE', '#8c1424', '#b02434', '#ffd86a', 5) },
  target: { w: 128, h: 128, paint: target },
  ferrisHub: { w: 256, h: 256, paint: hub },
  tramDest: { w: 300, h: 64, paint: tramDest },
  stationName: { w: 640, h: 104, paint: station },
  stationExit: { w: 300, h: 104, paint: box('#1a6a3c', '#f0fff4', 'AUSGANG →') },
  metroMap: { w: 620, h: 400, paint: metroMap },
  decon: { w: 620, h: 110, paint: box('#f4c21c', '#15130c', 'ENTSEUCHUNG', 'Arme heben · Augen schließen · langsam gehen') },
  marquee: { w: 900, h: 170, paint: marquee },
  astoria: { w: 120, h: 640, paint: astoria },
  poster0: { w: 240, h: 360, paint: lift },
  poster1: { w: 240, h: 360, paint: cape },
  poster2: { w: 240, h: 360, paint: rain },
  clinic: { w: 620, h: 104, paint: box('#c01c1c', '#fff6f2', 'NOTAUFNAHME') },
  evacMap: { w: 700, h: 380, paint: evacMap },
  quarantine: { w: 220, h: 260, paint: hazardSign },
  bridgeName: { w: 620, h: 100, paint: box('#1c4a34', '#f0f4ec', 'ALTE MARKTBRÜCKE') },
};

// ---------------------------------------------------------------------------------------------------------------------
// ZE Last Train und ZE Whiteout: kommen in die Atlanten „industrial“ und „arctic“

/** Fallblatt-Abfahrtstafel: alles gestrichen bis auf den letzten Zug */
const depBoard: Paint = (c, w, h) => {
  fill(c, '#101214', 0, 0, w, h);
  fill(c, '#1f3f7a', 0, 0, w, h * 0.17);
  c.fillStyle = '#f4f7fa';
  text(c, 'ABFAHRT', w * 0.03, h * 0.09, w * 0.4, h * 0.12, SANS, 'left');
  const rows: [string, string, string, string, boolean][] = [
    ['03:12', 'Hafen', '4', 'FÄLLT AUS', false],
    ['03:40', 'Nordtor', '2', 'FÄLLT AUS', false],
    ['04:05', 'Südkreuz', '3', 'FÄLLT AUS', false],
    ['04:30', 'LETZTER ZUG', '1', 'ALLE EINSTEIGEN', true],
  ];
  rows.forEach(([t, to, g, note, go], i) => {
    const y = h * (0.29 + i * 0.19);
    for (const [x, n] of [[0.03, 5], [0.21, 11], [0.63, 1], [0.7, 15]] as const) for (let j = 0; j < n; j++) fill(c, '#1c1f22', w * (x + j * 0.0182 * (n === 11 ? 2 : 1)), y - h * 0.07, w * 0.0164 * (n === 11 ? 2 : 1), h * 0.14);
    c.fillStyle = go ? '#ffd23a' : '#d8dcd8';
    text(c, t, w * 0.03, y, w * 0.13, h * 0.12, COND, 'left');
    text(c, to, w * 0.21, y, w * 0.38, h * 0.12, COND, 'left');
    text(c, g, w * 0.638, y, w * 0.03, h * 0.12, COND);
    c.fillStyle = go ? '#ffd23a' : '#ff6a50';
    text(c, note, w * 0.7, y, w * 0.28, h * 0.1, COND, 'left');
    fill(c, 'rgba(0,0,0,0.55)', 0, y - 1, w, 2);
  });
};
const hbf: Paint = (c, w, h) => {
  fill(c, '#1b2430', 0, 0, w, h);
  c.fillStyle = '#ffe9b8';
  text(c, 'INDUSTRIESTADT', w / 2, h * 0.52, w * 0.92, h * 0.72, SERIF);
};
const track1: Paint = (c, w, h) => {
  fill(c, '#1f3f7a', 0, 0, w, h);
  c.fillStyle = '#f4f7fa';
  text(c, 'Gleis', w * 0.33, h * 0.54, w * 0.5, h * 0.42);
  text(c, '1', w * 0.78, h * 0.54, w * 0.3, h * 0.82);
};
const timetable: Paint = (c, w, h) => {
  fill(c, '#f0e8c8', 0, 0, w, h);
  fill(c, '#d8b020', 0, 0, w, h * 0.11);
  c.fillStyle = '#17150f';
  text(c, 'Abfahrt', w / 2, h * 0.058, w * 0.8, h * 0.08);
  for (let i = 0; i < 24; i++) {
    const y = h * (0.15 + i * 0.034);
    c.fillStyle = '#2a2822';
    text(c, `${String(i % 24).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}`, w * 0.06, y, w * 0.2, h * 0.024, COND, 'left');
    fill(c, 'rgba(40,38,32,0.65)', w * 0.27, y - h * 0.007, w * (0.25 + 0.35 * rnd(i, 4, 8)), h * 0.012);
    if (rnd(i, 5, 8) > 0.35) fill(c, 'rgba(190,30,20,0.85)', w * 0.05, y - 1, w * 0.86, 2.5);
  }
};
export const LASTTRAIN: Record<string, Cell> = {
  depBoard: { w: 620, h: 250, paint: depBoard },
  hbfName: { w: 760, h: 100, paint: hbf },
  track1: { w: 200, h: 90, paint: track1 },
  timetable: { w: 200, h: 300, paint: timetable },
};

/** Flaggen erfundener Forschungsstationen */
const flag =
  (paint: Paint): Paint =>
  (c, w, h) => {
    paint(c, w, h);
    for (let x = 0; x < w; x += 6) fill(c, `rgba(0,0,0,${0.05 + 0.05 * Math.sin(x * 0.09)})`, x, 0, 6, h);
  };
const FLAGS: Paint[] = [
  (c, w, h) => (fill(c, '#12446a', 0, 0, w, h), fill(c, '#f4f6f8', 0, h * 0.42, w, h * 0.16), disc(c, '#e8b41c', w * 0.3, h * 0.5, h * 0.22)),
  (c, w, h) => {
    // Bergspitzen vor Orange
    fill(c, '#d8642c', 0, 0, w, h);
    c.fillStyle = '#f4ece0';
    c.beginPath();
    for (const [x, y] of [[0, 1], [0.3, 0.32], [0.46, 0.68], [0.64, 0.2], [1, 1]] as const) c.lineTo(x * w, y * h);
    c.fill();
  },
  (c, w, h) => (fill(c, '#f0b81c', 0, 0, w, h * 0.34), fill(c, '#1c2a34', 0, h * 0.34, w, h * 0.33), fill(c, '#e8ecee', 0, h * 0.67, w, h * 0.33)),
  (c, w, h) => {
    // sechsstrahliger Eiskristall
    fill(c, '#1f7a5a', 0, 0, w, h);
    c.strokeStyle = '#f4f6f0';
    c.lineWidth = 5;
    for (let i = 0; i < 6; i++) {
      c.save();
      c.translate(w / 2, h / 2);
      c.rotate((i * Math.PI) / 3);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(0, -h * 0.38);
      c.moveTo(-h * 0.1, -h * 0.34);
      c.lineTo(0, -h * 0.22);
      c.lineTo(h * 0.1, -h * 0.34);
      c.stroke();
      c.restore();
    }
  },
  (c, w, h) => {
    // Schrägteilung mit Polarstern
    fill(c, '#e8ecee', 0, 0, w, h);
    c.fillStyle = '#1a8a9a';
    c.beginPath();
    c.moveTo(0, h);
    c.lineTo(w, 0);
    c.lineTo(w, h);
    c.fill();
    c.fillStyle = '#f0b81c';
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        r = h * (i % 2 ? 0.07 : 0.24);
      c.lineTo(w * 0.28 + Math.sin(a) * r, h * 0.36 - Math.cos(a) * r);
    }
    c.fill();
  },
  (c, w, h) => {
    fill(c, '#4a2a6a', 0, 0, w, h);
    c.fillStyle = '#f0d060';
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8,
        r = h * (i % 2 ? 0.14 : 0.36);
      c.lineTo(w / 2 + Math.sin(a) * r, h / 2 - Math.cos(a) * r);
    }
    c.fill();
  },
];
const gridPanel: Paint = (c, w, h) => {
  fill(c, '#20302c', 0, 0, w, h);
  c.strokeStyle = '#d8e8d0';
  c.lineWidth = 4;
  for (const [x0, y0, x1, y1] of [[0.08, 0.3, 0.92, 0.3], [0.2, 0.3, 0.2, 0.8], [0.5, 0.3, 0.5, 0.8], [0.8, 0.3, 0.8, 0.8], [0.3, 0.1, 0.3, 0.3], [0.7, 0.1, 0.7, 0.3]] as const) {
    c.beginPath();
    c.moveTo(x0 * w, y0 * h);
    c.lineTo(x1 * w, y1 * h);
    c.stroke();
  }
  for (const [x, y, col] of [[0.3, 0.12, '#5aff8a'], [0.7, 0.12, '#ff5a3a'], [0.2, 0.55, '#5aff8a'], [0.5, 0.55, '#ffc24a'], [0.8, 0.55, '#ff5a3a']] as const) disc(c, '#0c1412', x * w, y * h, h * 0.075), disc(c, col, x * w, y * h, h * 0.05);
  c.fillStyle = '#d8e8d0';
  for (const [s, x, y] of [['G1', 0.38, 0.12], ['G2', 0.78, 0.12], ['HALLE', 0.2, 0.88], ['TUNNEL', 0.5, 0.88], ['TOR 2', 0.8, 0.88]] as const) text(c, s, x * w, y * h, w * 0.24, h * 0.095, COND);
};
const pole: Paint = (c, w, h) => {
  fill(c, '#f4f6f8', 0, 0, w, h);
  c.strokeStyle = '#c8302a';
  c.lineWidth = 8;
  c.strokeRect(8, 8, w - 16, h - 16);
  c.fillStyle = '#1c2a34';
  text(c, 'NÖRDLICHSTER PUNKT', w / 2, h * 0.36, w * 0.86, h * 0.26, COND);
  text(c, '78° 42′ N  ·  −41 °C', w / 2, h * 0.7, w * 0.8, h * 0.22, COND);
};
export const WHITEOUT: Record<string, Cell> = {
  ...Object.fromEntries(FLAGS.map((f, i) => [`flag${i}`, { w: 192, h: 124, paint: flag(f) }])),
  gridPanel: { w: 420, h: 240, paint: gridPanel },
  poleSign: { w: 420, h: 150, paint: pole },
  hangar: { w: 384, h: 90, paint: box('#e0701c', '#1a1408', 'RAUPE 3') },
};
