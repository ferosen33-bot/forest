import * as THREE from 'three';
import { COND, SANS, SERIF, disc, fill, rnd, text, tube, type Cell, type Ctx, type Paint } from './placeInk';
import { ARCTIC, INDUSTRIAL } from './placeSigns';
import { GARDEN } from './placeSignsGarden';
import { LASTTRAIN, OUTBREAK, WHITEOUT } from './placeSignsZombie';

/**
 * Schrift und Bilder der unverwechselbaren Orte: ein Atlas je Map-Thema (Canvas, zur Laufzeit gezeichnet, alle Namen
 * erfunden), dazu die Mosaikfliese. So brauchen alle Tafeln zusammen zwei Draw Calls (leuchtend, gedruckt).
 */
export type AtlasTheme = 'neon' | 'desert' | 'industrial' | 'arctic' | 'outbreak' | 'garden';
export const atlasTheme = (theme: string): AtlasTheme => (theme === 'neon' || theme === 'industrial' || theme === 'arctic' || theme === 'outbreak' || theme === 'garden' ? theme : 'desert');

/** Leuchtkasten eines Ladens: heller Verlauf mit Schrift und kleinem Zeichen links */
const shopHeader =
  (name: string, sub: string, a: string, b: string, ink: string, mark: (c: Ctx, x: number, y: number, r: number) => void): Paint =>
  (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    fill(c, 'rgba(255,255,255,0.35)', 0, 4, w, 3);
    fill(c, 'rgba(0,0,0,0.3)', 0, h - 6, w, 6);
    mark(c, h * 0.62, h / 2, h * 0.34);
    c.fillStyle = ink;
    text(c, name, h * 1.25, h * 0.5, w * 0.6, h * 0.62, SANS, 'left');
    c.globalAlpha = 0.85;
    text(c, sub, w - h * 0.35, h * 0.54, w * 0.24, h * 0.28, COND, 'right');
    c.globalAlpha = 1;
  };

const menu =
  (dish: string, price: string, col: string, n: number): Paint =>
  (c, w, h) => {
    fill(c, '#fff3da', 0, 0, w, h);
    fill(c, col, 0, 0, w, h * 0.16);
    fill(c, col, 0, h * 0.9, w, h * 0.1);
    // gezeichnete Schüssel
    const x = h * 0.72,
      y = h * 0.52,
      r = h * 0.3;
    disc(c, '#22384a', x, y, r * 1.12);
    disc(c, '#f7f1e2', x, y, r);
    disc(c, ['#b5561d', '#7a3d16', '#c9862e', '#a83a1a', '#d9b45a'][n % 5], x, y, r * 0.88);
    c.strokeStyle = '#f0d38a';
    c.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      c.beginPath();
      c.arc(x - r * 0.2 + i * 2, y + r * 0.1, r * (0.2 + i * 0.07), 0.4 + i, 2.6 + i);
      c.stroke();
    }
    disc(c, '#fff', x + r * 0.35, y - r * 0.3, r * 0.27);
    disc(c, '#f0a020', x + r * 0.35, y - r * 0.3, r * 0.15);
    for (let i = 0; i < 6; i++) disc(c, '#3f8a34', x - r * 0.45 + rnd(n, i, 1) * r * 0.4, y - r * 0.4 + rnd(n, i, 2) * r * 0.3, 3);
    c.fillStyle = '#241510';
    text(c, dish, h * 1.35, h * 0.44, w * 0.46, h * 0.36, SANS, 'left');
    c.fillStyle = '#a3241a';
    text(c, price, w - 12, h * 0.58, w * 0.22, h * 0.4, SANS, 'right');
  };

/** Noren: Stoffbahn mit Schriftzeichen je Bahn */
const noren =
  (bg: string, signs: string[]): Paint =>
  (c, w, h) => {
    fill(c, bg, 0, 0, w, h);
    for (let y = 0; y < h; y += 2) fill(c, `rgba(0,0,0,${0.05 + 0.05 * rnd(y, 3, 1)})`, 0, y, w, 1);
    const n = signs.length;
    signs.forEach((s, i) => {
      const x = (w * (i + 0.5)) / n;
      disc(c, '#f3ead6', x, h * 0.54, h * 0.34);
      c.fillStyle = bg;
      text(c, s, x, h * 0.57, h * 0.56, h * 0.46);
      if (i) fill(c, 'rgba(0,0,0,0.6)', (w * i) / n - 1, 0, 2, h);
    });
  };

const poster =
  (hue: number, big: string, small: string, k: number): Paint =>
  (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w * 0.4, h);
    g.addColorStop(0, `hsl(${hue} 80% 16%)`);
    g.addColorStop(1, `hsl(${hue + 50} 85% 42%)`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // Sonne mit Streifen und Stadtsilhouette
    const sun = c.createLinearGradient(0, h * 0.2, 0, h * 0.62);
    sun.addColorStop(0, `hsl(${hue + 90} 95% 66%)`);
    sun.addColorStop(1, `hsl(${hue + 20} 95% 55%)`);
    c.fillStyle = sun;
    c.beginPath();
    c.arc(w / 2, h * 0.4, w * 0.3, 0, 7);
    c.fill();
    for (let i = 0; i < 5; i++) fill(c, `hsl(${hue + 8} 80% 20%)`, 0, h * (0.42 + i * 0.045), w, 2 + i * 2);
    for (let i = 0; i < 12; i++) {
      const bw = w / 12,
        bh = h * (0.08 + 0.2 * rnd(k, i, 4));
      fill(c, '#0a0c16', i * bw, h * 0.7 - bh, bw + 1, bh + h * 0.02);
      for (let j = 0; j < 5; j++) if (rnd(k, i, j + 9) > 0.45) fill(c, '#ffd98a', i * bw + 4 + (j % 2) * 9, h * 0.7 - bh + 6 + j * 9, 4, 4);
    }
    fill(c, '#0a0c16', 0, h * 0.7, w, h * 0.3);
    c.fillStyle = '#ffffff';
    text(c, big, w / 2, h * 0.81, w * 0.86, h * 0.12);
    c.globalAlpha = 0.8;
    text(c, small, w / 2, h * 0.92, w * 0.84, h * 0.05, COND);
    c.globalAlpha = 1;
  };

const NEON: Record<string, Cell> = {
  metro: {
    w: 1024,
    h: 112,
    paint: (c, w, h) => {
      fill(c, '#0c1420', 0, 0, w, h);
      fill(c, '#ff2fa0', 0, h - 12, w, 12);
      disc(c, '#ff2fa0', 74, h / 2 - 5, 38);
      disc(c, '#ffffff', 74, h / 2 - 5, 30);
      c.fillStyle = '#ff2fa0';
      text(c, '7', 74, h / 2 - 2, 40, 50);
      c.fillStyle = '#ffffff';
      text(c, 'METRO  STADTPARK', 136, h / 2 - 3, 560, 58, SANS, 'left');
      c.fillStyle = '#29e6ff';
      text(c, 'LINIE 7 · AUSGANG B', w - 24, h / 2 - 3, 300, 34, COND, 'right');
    },
  },
  stationName: {
    w: 512,
    h: 112,
    paint: (c, w, h) => {
      fill(c, '#f4f4ef', 0, 0, w, h);
      fill(c, '#ff2fa0', 0, h * 0.72, w, h * 0.14);
      disc(c, '#f4f4ef', w / 2, h * 0.79, 14);
      disc(c, '#ff2fa0', w / 2, h * 0.79, 9);
      c.fillStyle = '#12161c';
      text(c, 'STADTPARK', w / 2, h * 0.36, w * 0.7, h * 0.42);
    },
  },
  closed: {
    w: 512,
    h: 84,
    paint: (c, w, h) => {
      fill(c, '#0a0a0a', 0, 0, w, h);
      c.fillStyle = '#ffb02e';
      text(c, 'LETZTER ZUG 23:48', w / 2, h * 0.3, w * 0.92, h * 0.4, "'DejaVu Sans Mono', monospace");
      text(c, 'NÄCHSTER ZUG 05:10', w / 2, h * 0.73, w * 0.92, h * 0.34, "'DejaVu Sans Mono', monospace");
      for (let y = 0; y < h; y += 4) fill(c, 'rgba(0,0,0,0.45)', 0, y, w, 1);
      for (let x = 0; x < w; x += 4) fill(c, 'rgba(0,0,0,0.35)', x, 0, 1, h);
    },
  },
  map: {
    w: 512,
    h: 352,
    paint: (c, w, h) => {
      fill(c, '#f2f4f2', 0, 0, w, h);
      fill(c, '#17324a', 0, 0, w, 40);
      c.fillStyle = '#ffffff';
      text(c, 'LINIENPLAN', 20, 21, 300, 26, SANS, 'left');
      const lines: [string, [number, number][]][] = [
        ['#ff2fa0', [[30, 300], [150, 300], [210, 230], [330, 230], [400, 150], [490, 150]]],
        ['#1fa7c9', [[40, 90], [160, 90], [240, 170], [330, 170], [430, 280], [490, 280]]],
        ['#e8a020', [[270, 60], [270, 250], [220, 320]]],
        ['#3da35a', [[60, 200], [180, 200], [270, 120], [470, 90]]],
      ];
      for (const [col, pts] of lines) {
        c.strokeStyle = col;
        c.lineWidth = 9;
        c.lineJoin = 'round';
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
        for (const [x, y] of pts) disc(c, '#17324a', x, y, 8), disc(c, '#ffffff', x, y, 5);
      }
      c.fillStyle = '#17324a';
      for (const [s, x, y] of [['Hafen', 38, 322], ['Stadtpark', 214, 252], ['Nordtor', 408, 132], ['Messe', 44, 70], ['Alter Markt', 278, 190], ['Westbahn', 50, 222]] as const) text(c, s, x, y, 120, 17, COND, 'left');
    },
  },
  ticket: {
    w: 256,
    h: 200,
    paint: (c, w, h) => {
      fill(c, '#0e2a44', 0, 0, w, h);
      fill(c, '#29a7d8', 0, 0, w, 34);
      c.fillStyle = '#ffffff';
      text(c, 'FAHRKARTEN', w / 2, 18, w * 0.8, 22);
      for (let i = 0; i < 6; i++) {
        fill(c, ['#e8eef2', '#ffd35a', '#e8eef2'][i % 3], 14 + (i % 3) * 78, 48 + Math.floor(i / 3) * 56, 70, 46);
        c.fillStyle = '#10263a';
        text(c, ['2,40', '3,10', '7,50', '1,20', '9,80', '24 h'][i], 49 + (i % 3) * 78, 72 + Math.floor(i / 3) * 56, 60, 24);
      }
      fill(c, '#38c172', 14, 164, 228, 26);
      c.fillStyle = '#ffffff';
      text(c, 'WEITER', w / 2, 178, 100, 17);
    },
  },
  ad1: { w: 256, h: 352, paint: poster(300, 'NACHTFLUG', 'JEDEN FREITAG · DACHTERRASSE', 3) },
  ad2: { w: 256, h: 352, paint: poster(180, 'KAZE 4', 'DER NEUE ROLLER · AB SOFORT', 8) },
  menu0: { w: 512, h: 112, paint: menu('SHOYU', '8,50', '#a3241a', 0) },
  menu1: { w: 512, h: 112, paint: menu('MISO', '9,00', '#a3241a', 1) },
  menu2: { w: 512, h: 112, paint: menu('TONKOTSU', '9,80', '#a3241a', 2) },
  menu3: { w: 512, h: 112, paint: menu('SCHARF', '9,50', '#a3241a', 3) },
  menu4: { w: 512, h: 112, paint: menu('GYOZA', '5,20', '#a3241a', 4) },
  norenRed: { w: 512, h: 96, paint: noren('#9c1f1a', ['拉', '麺', '拉', '麺', '拉']) },
  norenBlue: { w: 512, h: 96, paint: noren('#1b3a66', ['夜', '市', '夜', '市', '夜']) },
  yataiMenu: {
    w: 512,
    h: 160,
    paint: (c, w, h) => {
      fill(c, '#ffe9bf', 0, 0, w, h);
      ['YAKITORI 3,50', 'TAKOYAKI 4,80', 'GEDÄMPFTE BUNS 4,20', 'TEE 2,00'].forEach((s, i) => {
        fill(c, i % 2 ? '#fff8e6' : '#f8d48c', 6 + (i % 2) * (w / 2), 6 + Math.floor(i / 2) * (h / 2), w / 2 - 12, h / 2 - 12);
        c.fillStyle = '#3a1410';
        text(c, s, w * (i % 2 ? 0.75 : 0.25), h * (i < 2 ? 0.25 : 0.75), w * 0.42, 30);
      });
    },
  },
  laundry: { w: 1024, h: 116, paint: shopHeader('WASCHSALON', '24 STUNDEN', '#d9f6ff', '#6fd0f0', '#0c3a58', (c, x, y, r) => { disc(c, '#0c3a58', x, y, r); disc(c, '#bdefff', x, y, r * 0.72); disc(c, '#2f8fc0', x, y + r * 0.2, r * 0.45); }) },
  flowers: { w: 1024, h: 116, paint: shopHeader('HANA', 'BLUMEN', '#ffe3ef', '#ff9cc4', '#5a1236', (c, x, y, r) => { for (let i = 0; i < 6; i++) disc(c, '#e0407e', x + Math.cos(i * 1.047) * r * 0.55, y + Math.sin(i * 1.047) * r * 0.55, r * 0.38); disc(c, '#ffd84a', x, y, r * 0.32); }) },
  records: { w: 1024, h: 116, paint: (c, w, h) => { fill(c, '#140a22', 0, 0, w, h); disc(c, '#2a2a30', h * 0.62, h / 2, h * 0.4); disc(c, '#ffb02e', h * 0.62, h / 2, h * 0.15); disc(c, '#140a22', h * 0.62, h / 2, 5); tube(c, 'PLATTE 9', w * 0.42, h * 0.52, w * 0.5, 72, '#b46bff'); tube(c, 'AN- UND VERKAUF', w * 0.82, h * 0.54, w * 0.28, 32, '#29e6ff'); } },
  pharmacy: { w: 1024, h: 116, paint: shopHeader('APOTHEKE', 'NACHTDIENST', '#e9fff0', '#8ff0b0', '#0a4a26', (c, x, y, r) => { fill(c, '#12a050', x - r, y - r * 0.33, r * 2, r * 0.66); fill(c, '#12a050', x - r * 0.33, y - r, r * 0.66, r * 2); }) },
  covers: {
    w: 768,
    h: 256,
    paint: (c, w, h) => {
      const n = 9,
        s = w / n;
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < n; i++) {
          const k = i + j * n,
            hue = rnd(k, 7, 1) * 360,
            x = i * s + 3,
            y = j * (h / 3) + 3,
            q = s - 6;
          fill(c, `hsl(${hue} ${40 + rnd(k, 2, 2) * 50}% ${18 + rnd(k, 3, 3) * 50}%)`, x, y, q, h / 3 - 6);
          const m = Math.floor(rnd(k, 4, 4) * 4);
          const col = `hsl(${hue + 140} 80% 62%)`;
          if (m === 0) for (let r = 0; r < 4; r++) disc(c, r % 2 ? `hsl(${hue} 60% 25%)` : col, x + q / 2, y + q / 2, q * (0.42 - r * 0.1));
          else if (m === 1) for (let r = 0; r < 5; r++) fill(c, col, x + 8 + r * 15, y + 14 + r * 6, 8, q - 28);
          else if (m === 2) { c.fillStyle = col; c.beginPath(); c.moveTo(x + q / 2, y + 8); c.lineTo(x + q - 8, y + q - 12); c.lineTo(x + 8, y + q - 12); c.fill(); }
          else { fill(c, col, x, y + q * 0.55, q, q * 0.2); disc(c, '#fff3', x + q * 0.7, y + q * 0.3, q * 0.18); }
          c.fillStyle = '#ffffffcc';
          text(c, ['NACHT', 'ECHO', 'VOLT', 'KAZE', 'LUNA', 'TAPE', 'BLAU'][k % 7], x + 6, y + h / 3 - 18, q - 12, 14, COND, 'left');
        }
    },
  },
  drugs: {
    w: 768,
    h: 256,
    paint: (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#c8dcd0');
      g.addColorStop(1, '#8fb0a0');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let j = 0; j < 4; j++) {
        let x = 4;
        const y = (j * h) / 4;
        while (x < w - 10) {
          const k = Math.round(x) + j * 1000,
            bw = 14 + rnd(k, 1, 1) * 24,
            bh = 26 + rnd(k, 2, 2) * 28;
          const ink = ['#1f7fc0', '#d0362f', '#1f8f4c', '#e08a10', '#5a4ab0', '#c0387a', '#1c9aa0'][Math.floor(rnd(k, 4, 4) * 7)];
          const full = rnd(k, 3, 3) > 0.45;
          for (let r = 0; r < 1 + Math.floor(rnd(k, 6, 6) * 3) && x < w - 14; r++) {
            fill(c, full ? ink : '#f6f8f4', x, y + h / 4 - 8 - bh, bw, bh);
            fill(c, full ? '#f6f8f4' : ink, x, y + h / 4 - 8 - bh * 0.62, bw, bh * 0.26);
            fill(c, 'rgba(0,20,10,0.35)', x + bw - 1.5, y + h / 4 - 8 - bh, 1.5, bh);
            x += bw + 1;
          }
          x += 2 + (rnd(k, 5, 5) > 0.85 ? 14 : 0);
        }
        fill(c, '#9fb8ac', 0, y + h / 4 - 8, w, 5);
        fill(c, 'rgba(20,50,40,0.18)', 0, y + h / 4 - 3, w, 6);
      }
    },
  },
  open: { w: 192, h: 64, paint: (c, w, h) => { fill(c, '#0c0a14', 0, 0, w, h); tube(c, 'OFFEN', w / 2, h * 0.54, w * 0.8, 36, '#ff5a3a'); } },
  notice: {
    w: 256,
    h: 128,
    paint: (c, w, h) => {
      fill(c, '#f7fbff', 0, 0, w, h);
      c.fillStyle = '#0c3a58';
      ['WASCHEN 4,00', 'TROCKNEN 1,50', 'SEIFE 0,80'].forEach((s, i) => text(c, s, 14, 26 + i * 38, w - 28, 26, SANS, 'left'));
    },
  },
};

const DESERT: Record<string, Cell> = {
  gas: {
    w: 1024,
    h: 72,
    paint: (c, w, h) => {
      fill(c, '#a2301c', 0, 0, w, h);
      fill(c, '#f3e3bf', 0, 0, w, 6);
      fill(c, '#f3e3bf', 0, h - 6, w, 6);
      c.fillStyle = '#ffffff';
      for (const x of [w * 0.14, w * 0.86]) {
        // Palme mit Sonne als Markenzeichen
        disc(c, '#f2b13a', x, h * 0.5, 25);
        c.strokeStyle = '#1d5c50';
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(x - 3, h * 0.84);
        c.quadraticCurveTo(x + 4, h * 0.6, x, h * 0.38);
        c.stroke();
        for (let i = 0; i < 6; i++) {
          c.beginPath();
          c.moveTo(x, h * 0.38);
          const a = -0.3 + i * 0.75;
          c.quadraticCurveTo(x + Math.cos(a) * 13, h * 0.38 - 12, x + Math.cos(a) * 21, h * 0.38 + Math.sin(a) * 9);
          c.stroke();
        }
      }
      c.fillStyle = '#fff6df';
      text(c, 'OASE TANKSTELLE', w / 2, h * 0.53, w * 0.56, h * 0.6);
    },
  },
  prices: {
    w: 256,
    h: 768,
    paint: (c, w, h) => {
      fill(c, '#173f3a', 0, 0, w, h);
      disc(c, '#f2b13a', w / 2, 112, 74);
      c.strokeStyle = '#173f3a';
      c.lineWidth = 13;
      c.beginPath();
      c.moveTo(w / 2 - 8, 186);
      c.quadraticCurveTo(w / 2 + 14, 130, w / 2, 86);
      c.stroke();
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.moveTo(w / 2, 86);
        const a = -0.3 + i * 0.75;
        c.quadraticCurveTo(w / 2 + Math.cos(a) * 38, 54, w / 2 + Math.cos(a) * 60, 86 + Math.sin(a) * 28);
        c.stroke();
      }
      c.fillStyle = '#fff3d6';
      text(c, 'OASE', w / 2, 236, 210, 74);
      (
        [
          ['SUPER', '1,42'],
          ['DIESEL', '1,18'],
          ['STROM', '0,34'],
        ] as const
      ).forEach(([n, p], i) => {
        const y = 300 + i * 116;
        fill(c, '#0b1513', 14, y, w - 28, 104);
        c.fillStyle = '#e8dcc0';
        text(c, n, 26, y + 22, 200, 25, COND, 'left');
        c.fillStyle = '#ffb238';
        text(c, p, w - 26, y + 66, 200, 66, "'DejaVu Sans Mono', monospace", 'right');
      });
      c.fillStyle = '#f2b13a';
      text(c, 'SHOP · WASSER · LUFT', w / 2, 690, 220, 26, COND);
      fill(c, '#a2301c', 0, h - 26, w, 26);
    },
  },
  fuelshop: { w: 1024, h: 116, paint: (c, w, h) => { fill(c, '#1d5c50', 0, 0, w, h); fill(c, '#f3e3bf', 0, 8, w, 5); fill(c, '#f3e3bf', 0, h - 13, w, 5); c.fillStyle = '#fff3d6'; text(c, 'OASE SHOP', w * 0.36, h * 0.53, w * 0.5, h * 0.62); c.fillStyle = '#f2b13a'; text(c, 'KALTE GETRÄNKE · EIS', w * 0.8, h * 0.54, w * 0.34, h * 0.3, COND); } },
  open: { w: 192, h: 64, paint: (c, w, h) => { fill(c, '#a2301c', 0, 0, w, h); c.fillStyle = '#fff3d6'; text(c, 'OFFEN', w / 2, h * 0.54, w * 0.8, 38); } },
  goods: {
    w: 768,
    h: 384,
    paint: (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#fff4dc');
      g.addColorStop(1, '#c9b48e');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      for (let j = 0; j < 5; j++) {
        const y = ((j + 1) * h) / 5;
        let x = 4;
        while (x < w - 12) {
          const k = Math.round(x) + j * 997,
            hue = rnd(k, 1, 1) * 360,
            t = Math.floor(rnd(k, 2, 2) * 3);
          const col = `hsl(${hue} 70% ${36 + rnd(k, 3, 3) * 24}%)`,
            run = 2 + Math.floor(rnd(k, 5, 5) * 4);
          for (let r = 0; r < run && x < w - 16; r++) {
            if (t === 0) fill(c, col, x, y - 50, 18, 42), fill(c, '#ffffffbb', x + 2, y - 36, 14, 12), (x += 20);
            else if (t === 1) fill(c, col, x + 4, y - 58, 5, 14), fill(c, col, x, y - 46, 13, 38), fill(c, '#ffffff99', x, y - 34, 13, 12), (x += 16);
            else fill(c, col, x, y - 40, 34, 32), fill(c, '#ffe07a', x + 6, y - 32, 22, 10), (x += 37);
          }
          x += 4;
        }
        fill(c, '#7a6a4e', 0, y - 8, w, 6);
        fill(c, 'rgba(50,34,14,0.25)', 0, y - 2, w, 8);
      }
    },
  },
  cafe: { w: 768, h: 112, paint: (c, w, h) => { fill(c, '#6b2a1c', 0, 0, w, h); c.strokeStyle = '#e8c987'; c.lineWidth = 4; c.strokeRect(10, 10, w - 20, h - 20); c.fillStyle = '#f7deae'; text(c, 'Café am Brunnen', w / 2, h * 0.52, w * 0.8, h * 0.58, SERIF, 'center', 'italic 700'); } },
  board: {
    w: 256,
    h: 384,
    paint: (c, w, h) => {
      fill(c, '#23282a', 0, 0, w, h);
      for (let i = 0; i < 40; i++) fill(c, 'rgba(255,255,255,0.025)', rnd(i, 1, 1) * w, rnd(i, 2, 2) * h, 60 * rnd(i, 3, 3), 26);
      c.fillStyle = '#f4efe2';
      text(c, 'Heute', w / 2, 44, 190, 50, SERIF, 'center', 'italic 700');
      fill(c, '#f4efe2', 48, 76, 160, 2);
      ['Minztee   1,20', 'Mokka   1,50', 'Baklava   2,00', 'Linsensuppe   3,80', 'Schischa   6,00'].forEach((s, i) => text(c, s, w / 2, 112 + i * 46, 214, 25, SERIF, 'center', '400'));
      c.fillStyle = '#ffd27a';
      text(c, 'Bis Mitternacht', w / 2, 352, 200, 26, SERIF, 'center', 'italic 400');
    },
  },
};

const SHEETS: Record<AtlasTheme, Record<string, Cell>> = { neon: NEON, desert: DESERT, industrial: { ...INDUSTRIAL, ...LASTTRAIN }, arctic: { ...ARCTIC, ...WHITEOUT }, outbreak: OUTBREAK, garden: GARDEN };
const SIZE = 2048,
  PAD = 4;
const placed = new Map<AtlasTheme, Map<string, [number, number]>>();
/** Felder dicht anordnen (höchste zuerst) */
function layout(theme: AtlasTheme) {
  let l = placed.get(theme);
  if (l) return l;
  placed.set(theme, (l = new Map()));
  // Höhenlinie: Stücke [von x, belegt bis y]; jedes Feld kommt an die oberste freie Stelle
  let line: [number, number][] = [[0, 0]];
  for (const [name, c] of Object.entries(SHEETS[theme]).sort((a, b) => b[1].h - a[1].h || b[1].w - a[1].w)) {
    const w = c.w + 2 * PAD,
      h = c.h + 2 * PAD;
    let best: [number, number] | null = null;
    for (const [x] of line) {
      if (x + w > SIZE) continue;
      const y = Math.max(...line.filter(([a], i) => a < x + w && (line[i + 1]?.[0] ?? SIZE) > x).map((q) => q[1]));
      if (y + h <= SIZE && (!best || y < best[1])) best = [x, y];
    }
    if (!best) throw new Error(`Schilder-Atlas ${theme} ist voll (${name})`);
    const [x, y] = best,
      after = line.filter(([a]) => a <= x + w).at(-1)![1];
    line = [...line.filter(([a]) => a < x), [x, y + h], ...(x + w < SIZE && !line.some(([a]) => a === x + w) ? [[x + w, after] as [number, number]] : []), ...line.filter(([a]) => a >= x + w)];
    l.set(name, [x + PAD, y + PAD]);
  }
  return l;
}
/** UV-Rechteck eines Felds: u0, v0 (unten), u1, v1 (oben) */
export function atlasCell(theme: AtlasTheme, name: string): [number, number, number, number] {
  const p = layout(theme).get(name),
    c = SHEETS[theme][name];
  if (!p || !c) throw new Error(`Kein Schild „${name}“ (${theme})`);
  return [p[0] / SIZE, 1 - (p[1] + c.h) / SIZE, (p[0] + c.w) / SIZE, 1 - p[1] / SIZE];
}

const textures = new Map<string, THREE.CanvasTexture>();
function canvas(key: string, size: number, paint: Paint) {
  const hit = textures.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  paint(cv.getContext('2d')!, size, size);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  textures.set(key, t);
  return t;
}
export function atlasTexture(theme: AtlasTheme) {
  return canvas(`atlas:${theme}`, SIZE, (c) => {
    c.fillStyle = '#101010';
    c.fillRect(0, 0, SIZE, SIZE);
    for (const [name, [x, y]] of layout(theme)) {
      const cell = SHEETS[theme][name];
      c.save();
      c.beginPath();
      c.rect(x, y, cell.w, cell.h);
      c.clip();
      c.translate(x, y);
      cell.paint(c, cell.w, cell.h);
      c.restore();
    }
  });
}

/** Zellige: Sternmuster aus glasierten Tonfliesen mit Fugen, kachelbar (1 Kachel = 4 Sterne) */
export function zelligeTexture() {
  const t = canvas('zellige', 512, (c, w) => {
    const n = 4,
      s = w / n;
    fill(c, '#d8ccb2', 0, 0, w, w); // Fugen
    const poly = (cx: number, cy: number, pts: number, r0: number, r1: number, rot: number, col: string) => {
      c.fillStyle = col;
      c.beginPath();
      for (let k = 0; k < pts * 2; k++) {
        const a = rot + (k * Math.PI) / pts,
          r = k % 2 ? r1 : r0;
        c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      c.fill();
    };
    const tone = (base: [number, number, number], k: number) => `hsl(${base[0] + (rnd(k, 1, 7) - 0.5) * 10} ${base[1]}% ${base[2] + (rnd(k, 2, 7) - 0.5) * 9}%)`;
    const BLUE: [number, number, number] = [212, 62, 30],
      TEAL: [number, number, number] = [176, 52, 32],
      CREAM: [number, number, number] = [42, 42, 82],
      OCHRE: [number, number, number] = [36, 72, 48];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const k = (i % n) + (j % n) * 17;
        const x = (i + 0) * s,
          y = (j + 0) * s;
        // Kreuzstück zwischen den Sternen
        poly(x, y, 4, s * 0.36, s * 0.18, Math.PI / 4, tone(TEAL, k + 50));
        poly(x, y, 4, s * 0.12, s * 0.1, 0, tone(OCHRE, k + 90));
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = i + j * 17,
          x = (i + 0.5) * s,
          y = (j + 0.5) * s;
        poly(x, y, 8, s * 0.47, s * 0.35, Math.PI / 8, tone(BLUE, k));
        poly(x, y, 8, s * 0.33, s * 0.24, Math.PI / 8, tone(CREAM, k + 20));
        poly(x, y, 8, s * 0.21, s * 0.14, Math.PI / 8, tone((i + j) % 2 ? OCHRE : TEAL, k + 40));
        poly(x, y, 8, s * 0.09, s * 0.07, 0, tone(CREAM, k + 60));
      }
    // Glanzunterschiede und Abplatzer
    for (let i = 0; i < 240; i++) {
      c.fillStyle = rnd(i, 5, 5) > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(40,24,8,0.07)';
      c.fillRect(rnd(i, 1, 3) * w, rnd(i, 2, 3) * w, 14 + rnd(i, 3, 3) * 26, 10 + rnd(i, 4, 3) * 20);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Glasierte Wandfliesen (10 × 20 cm im Verband) mit Fugen, kachelbar: 8 × 16 Fliesen auf 1,6 m */
export function kachelTexture() {
  const t = canvas('kachel', 1024, (c, w) => {
    fill(c, '#a9aaa4', 0, 0, w, w);
    const tw = w / 8,
      th = w / 16;
    for (let j = 0; j < 16; j++)
      for (let i = -1; i < 8; i++) {
        const k = ((i + 8) % 8) + j * 31,
          x = i * tw + (j % 2) * (tw / 2) + 2,
          y = j * th + 2,
          l = 91 + (rnd(k, 1, 9) - 0.5) * 7;
        const g = c.createLinearGradient(0, y, 0, y + th);
        g.addColorStop(0, `hsl(48 12% ${l + 4}%)`);
        g.addColorStop(0.2, `hsl(48 12% ${l}%)`);
        g.addColorStop(1, `hsl(44 14% ${l - 6}%)`);
        c.fillStyle = g;
        c.fillRect(x, y, tw - 4, th - 4);
        if (rnd(k, 2, 9) > 0.93) fill(c, 'rgba(70,60,44,0.22)', x, y, tw - 4, th - 4);
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Akustikdecke: weiße, fein gelochte Platten 60 × 60 cm in Aluschienen (1 Kachel = 4 × 4 Platten) */
export function ceilingTexture() {
  const t = canvas('akustik', 1024, (c, w) => {
    fill(c, '#e9ebe6', 0, 0, w, w);
    const s = w / 4;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const v = 231 + Math.round(9 * rnd(i, j, 31));
        fill(c, `rgb(${v},${v + 1},${v - 4})`, i * s, j * s, s, s);
        for (let q = 0; q < 900; q++) fill(c, `rgba(60,66,60,${0.1 + 0.22 * rnd(q, i, 32)})`, i * s + 7 + rnd(q, i * 4 + j, 33) * (s - 14), j * s + 7 + rnd(q, i * 4 + j, 34) * (s - 14), 1.6, 1.6);
      }
    for (let i = 0; i <= 4; i++)
      for (const [x, y, a, b] of [[i * s - 5, 0, 10, w], [0, i * s - 5, w, 10]]) {
        fill(c, 'rgba(70,78,74,0.55)', x - (a === 10 ? 2 : 0), y - (b === 10 ? 2 : 0), a + (a === 10 ? 4 : 0), b + (b === 10 ? 4 : 0));
        fill(c, '#f4f6f2', x, y, a, b);
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Möbelstoff: Leinwandbindung mit unregelmäßigem Garn, kachelbar */
export function fabricTexture() {
  const t = canvas('stoff', 512, (c, w) => {
    fill(c, '#d8d8d4', 0, 0, w, w);
    const s = 8;
    for (let i = 0; i < w / s; i++)
      for (let j = 0; j < w / s; j++) {
        const warp = (i + j) % 2,
          v = 0.5 + 0.35 * rnd(warp ? i : j, warp, 41) + 0.25 * rnd(i, j, 42);
        const g = warp ? c.createLinearGradient(i * s, 0, (i + 1) * s, 0) : c.createLinearGradient(0, j * s, 0, (j + 1) * s);
        const m = Math.round(150 + 85 * v);
        g.addColorStop(0, `rgb(${m * 0.66},${m * 0.66},${m * 0.64})`);
        g.addColorStop(0.5, `rgb(${m},${m},${m * 0.98})`);
        g.addColorStop(1, `rgb(${m * 0.62},${m * 0.62},${m * 0.6})`);
        c.fillStyle = g;
        c.fillRect(i * s, j * s, s, s);
      }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Blick durch ein Fenster in eine Halle, 4 × 4 m, Boden unten: Holztäfelung, Pfeiler, Bänke, Hängelampen. Absichtlich nur
 * 128 Bildpunkte – hinter altem Glas ist alles weich. Wird mit der Raumhelligkeit multipliziert.
 */
export function hallTexture() {
  const t = canvas('halle', 128, (c, w) => {
    const m = w / 4; // Bildpunkte je Meter
    const g = c.createLinearGradient(0, 0, 0, w);
    for (const [at, col] of [[0, '#4a3c30'], [0.3, '#b49a7c'], [0.66, '#8f7658'], [0.7, '#4c3626'], [0.97, '#3a291d'], [1, '#241a14']] as const) g.addColorStop(at, col);
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
    // Türen und Pfeiler an der Rückwand
    fill(c, 'rgba(40,28,20,0.6)', 0.35 * m, 1.7 * m, 0.7 * m, 2.1 * m);
    fill(c, 'rgba(40,28,20,0.6)', 2.75 * m, 1.7 * m, 0.7 * m, 2.1 * m);
    fill(c, 'rgba(225,200,165,0.35)', 1.5 * m, 0.5 * m, 0.24 * m, 3.4 * m);
    fill(c, 'rgba(225,200,165,0.35)', 3.75 * m, 0.5 * m, 0.24 * m, 3.4 * m);
    for (let i = 0; i < 5; i++) fill(c, 'rgba(20,14,10,0.5)', i * 0.8 * m, 0, 0.1 * m, 0.45 * m);
    // Bänke und Gepäck vor dem Fenster
    fill(c, 'rgba(18,12,8,0.8)', 1.1 * m, 3.35 * m, 1.7 * m, 0.09 * m);
    fill(c, 'rgba(18,12,8,0.7)', 1.1 * m, 3.05 * m, 1.7 * m, 0.08 * m);
    for (const x of [1.15, 1.9, 2.7]) fill(c, 'rgba(18,12,8,0.8)', x * m, 3.05 * m, 0.06 * m, 0.85 * m);
    fill(c, 'rgba(30,22,30,0.85)', 3.2 * m, 3.4 * m, 0.4 * m, 0.5 * m);
    // Lampen mit Schein
    for (const [x, y] of [[0.9, 1.15], [2.45, 0.95], [3.5, 1.3]]) {
      const l = c.createRadialGradient(x * m, y * m, 0, x * m, y * m, 0.95 * m);
      l.addColorStop(0, 'rgba(255,250,235,1)');
      l.addColorStop(0.1, 'rgba(255,238,205,0.9)');
      l.addColorStop(0.3, 'rgba(255,220,170,0.3)');
      l.addColorStop(1, 'rgba(255,210,150,0)');
      c.fillStyle = l;
      c.fillRect((x - 1) * m, (y - 1) * m, 2 * m, 2 * m);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Maschendraht: Rauten aus verdrilltem Draht auf durchsichtigem Grund, kachelbar (1 Kachel = 8 × 8 Maschen) */
export function meshTexture() {
  const t = canvas('mesh', 512, (c, w) => {
    c.clearRect(0, 0, w, w);
    const n = 8,
      s = w / n;
    for (const [col, lw, o] of [
      ['rgba(58,64,68,0.75)', 3.4, 1],
      ['rgba(150,158,162,0.8)', 1.7, 0],
    ] as const) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      for (let i = -n; i <= 2 * n; i++)
        for (const q of [-1, 1]) {
          c.beginPath();
          c.moveTo(i * s, o);
          c.lineTo((i + q * n) * s, w + o);
          c.stroke();
        }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Handgefärbtes Tuch: Webstruktur, Falten, ungleichmäßige Farbe, dunkler Saum (Farbe kommt aus den Eckpunkten) */
export function clothTexture() {
  return canvas('tuch', 512, (c, w) => {
    fill(c, '#d8d4cc', 0, 0, w, w);
    for (let i = 0; i < 26; i++) {
      const x = rnd(i, 1, 21) * w,
        r = 14 + rnd(i, 2, 21) * 40;
      const g = c.createLinearGradient(x - r, 0, x + r, 0);
      const a = i % 2 ? '255,255,250' : '30,20,14';
      g.addColorStop(0, `rgba(${a},0)`);
      g.addColorStop(0.5, `rgba(${a},${0.1 + 0.12 * rnd(i, 3, 21)})`);
      g.addColorStop(1, `rgba(${a},0)`);
      c.fillStyle = g;
      c.fillRect(x - r, 0, 2 * r, w);
    }
    for (let i = 0; i < 60; i++) disc(c, `rgba(${i % 2 ? '255,250,240' : '40,26,18'},0.045)`, rnd(i, 4, 21) * w, rnd(i, 5, 21) * w, 20 + rnd(i, 6, 21) * 70);
    for (let y = 0; y < w; y += 2) fill(c, `rgba(0,0,0,${0.03 + 0.05 * rnd(y, 7, 21)})`, 0, y, w, 1);
    for (let x = 0; x < w; x += 2) fill(c, `rgba(0,0,0,${0.03 + 0.05 * rnd(x, 8, 21)})`, x, 0, 1, w);
    for (const [x, y, a, b] of [[0, 0, w, 12], [0, w - 12, w, 12], [0, 0, 10, w], [w - 10, 0, 10, w]]) fill(c, 'rgba(20,12,8,0.28)', x, y, a, b);
  });
}
