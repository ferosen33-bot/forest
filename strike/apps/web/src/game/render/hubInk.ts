import * as THREE from 'three';
import { MOVING_ALPHA } from './blending';
import { AMBIENT_TIME } from './ambient';

/** Beschriftung, Bildschirme und Leuchteffekte der Basis: alles auf eigenen Zeichenflächen, keine fremden Bilder */

export type Cell = readonly [u0: number, v0: number, u1: number, v1: number];
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export const FONT = '"Chakra Petch", "Segoe UI", sans-serif';
const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function finish(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** Schriften sind nach dem Laden der Seite meist schon da; sonst wird nachgezeichnet */
const fonts = () => Promise.all([...['500', '600', '700'].map((w) => `${w} 40px "Chakra Petch"`), '400 40px "Londrina Solid"', '400 40px "Covered By Your Grace"'].map((f) => document.fonts.load(f))).catch(() => undefined);

const seeded = (n: number) => () => {
  n = (Math.imul(n, 48271) + 11) & 0x7fffffff;
  return n / 0x7fffffff;
};

/** Ein Bogen für alle Schriftzüge und Zeichen; Felder werden der Reihe nach gepackt */
export class Ink {
  readonly tex: THREE.CanvasTexture;
  private c: HTMLCanvasElement;
  private jobs: (() => void)[] = [];
  /** Reihen: [Oberkante, Höhe, belegt bis] */
  private rows: [number, number, number][] = [];
  private top = 4;
  private seen = new Map<string, Cell>();
  constructor(
    readonly size = 2048,
    readonly height = 3456,
  ) {
    this.c = canvas(size, height);
    this.tex = finish(this.c);
  }
  cell(key: string, w: number, h: number, draw: Draw): Cell {
    const hit = this.seen.get(key);
    if (hit) return hit;
    // passende Reihe mit dem geringsten Verschnitt, sonst eine neue
    let row = this.rows.filter((r) => r[1] >= h && r[1] <= h * 1.35 + 8 && r[2] + w + 4 <= this.size).sort((a, b) => a[1] - b[1])[0];
    if (!row) {
      if (this.top + h > this.height) throw new Error(`Schriftbogen der Basis ist voll (${key})`);
      this.rows.push((row = [this.top, h, 4]));
      this.top += h + 8;
    }
    const x = row[2],
      y = row[0],
      S = this.size,
      T = this.height;
    this.jobs.push(() => {
      const g = this.c.getContext('2d')!;
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.clearRect(x, y, w, h);
      g.translate(x, y);
      draw(g, w, h);
      g.restore();
    });
    row[2] += w + 8;
    const cell: Cell = [x / S, 1 - (y + h) / T, (x + w) / S, 1 - y / T];
    this.seen.set(key, cell);
    return cell;
  }
  /** Einzeiler; liefert das Feld und das Seitenverhältnis */
  text(s: string, px: number, o: { color?: string; weight?: number; spacing?: number; /** andere Schrift */ font?: string; /** abgenutzte Farbe, 0 … 1 */ wear?: number } = {}): { cell: Cell; aspect: number } {
    const g = this.c.getContext('2d')!;
    const font = `${o.weight ?? 700} ${px}px ${o.font ? `${o.font}, ${FONT}` : FONT}`,
      sp = `${(o.spacing ?? 0.06) * px}px`;
    g.save();
    g.font = font;
    (g as unknown as { letterSpacing: string }).letterSpacing = sp;
    const w = Math.ceil(g.measureText(s).width * 1.04 + px * 0.3),
      h = Math.ceil(px * 1.24);
    g.restore();
    const cell = this.cell(`t:${s}:${px}:${o.color}:${o.weight}:${o.font}:${o.wear}`, w, h, (q) => {
      q.font = font;
      (q as unknown as { letterSpacing: string }).letterSpacing = sp;
      q.fillStyle = o.color ?? '#fff';
      q.textAlign = 'center';
      q.textBaseline = 'middle';
      q.fillText(s, w / 2 + (o.spacing ?? 0.06) * px * 0.5, h * 0.54, w - 4);
      if (!o.wear) return;
      // Farbe blättert in kleinen Schuppen ab, entlang der Maserung, und franst an den Rändern aus
      const r = seeded(s.length * 131 + s.charCodeAt(0));
      q.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < w * h * 0.012 * o.wear; i++) {
        const len = 2 + r() * r() * px * 0.32;
        q.globalAlpha = 0.25 + 0.75 * r();
        q.beginPath();
        q.ellipse(r() * w, r() * h, len, 0.5 + r() * 1.3, (r() - 0.5) * 0.12, 0, 7);
        q.fill();
      }
      for (let i = 0; i < 9 * o.wear; i++) {
        q.globalAlpha = 0.35;
        q.fillRect(0, r() * h, w, 0.6 + r());
      }
    });
    return { cell, aspect: w / h };
  }
  draw() {
    const go = () => {
      for (const j of this.jobs) j();
      this.tex.needsUpdate = true;
    };
    go();
    return fonts().then(go);
  }
}

/** Markenzeichen als Pfad, 64 × 64 wie in ui/brand.tsx */
export function brandPath(g: CanvasRenderingContext2D, x: number, y: number, s: number, a = '#ff6a1a', b = '#19d3ff', frame = '#fff') {
  g.save();
  g.translate(x, y);
  g.scale(s / 64, s / 64);
  const poly = (p: number[], fill?: string) => {
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.closePath();
    if (fill) (g.fillStyle = fill), g.fill();
  };
  poly([14, 4, 50, 4, 60, 14, 60, 50, 50, 60, 14, 60, 4, 50, 4, 14]);
  g.lineWidth = 2.6;
  g.strokeStyle = frame;
  g.stroke();
  poly([18, 46, 32, 16, 41, 16, 27, 46], a);
  poly([30, 50, 44, 20, 52, 20, 38, 50], b);
  g.restore();
}

const hexa = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

/** Große Anzeige über dem Tor der Arena */
export function arenaScreen(): THREE.CanvasTexture {
  const c = canvas(2048, 896),
    t = finish(c);
  const go = () => {
    const g = c.getContext('2d')!,
      W = c.width,
      H = c.height;
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#1b0a04');
    bg.addColorStop(0.5, '#3a1405');
    bg.addColorStop(1, '#120705');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    // schräge Balken wie im Markenzeichen
    for (let i = -4; i < 26; i++) {
      g.fillStyle = hexa(i % 5 === 0 ? 0x19d3ff : 0xff6a1a, i % 5 === 0 ? 0.1 : 0.045 + 0.07 * ((i * 7) % 3));
      g.beginPath();
      const x = i * 92;
      g.moveTo(x, H);
      g.lineTo(x + 300, 0);
      g.lineTo(x + 344, 0);
      g.lineTo(x + 44, H);
      g.fill();
    }
    brandPath(g, W / 2 - 130, 70, 260);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    (g as unknown as { letterSpacing: string }).letterSpacing = '22px';
    g.font = `700 236px ${FONT}`;
    g.fillStyle = '#fff4ea';
    g.fillText('SIGNAL ARENA', W / 2 + 11, 494, W - 120);
    g.fillStyle = '#ff7a2a';
    g.fillRect(180, 640, W - 360, 6);
    g.font = `600 108px ${FONT}`;
    g.fillStyle = '#ffb27c';
    g.fillText('RANKED  5 V 5', W / 2 + 11, 746);
    t.needsUpdate = true;
  };
  go();
  void fonts().then(go);
  return t;
}

/** Senkrechte Bahnen zwischen den Pfeilern der Arena */
export function arenaBanner(): THREE.CanvasTexture {
  const c = canvas(512, 1536),
    t = finish(c);
  const go = () => {
    const g = c.getContext('2d')!,
      W = c.width,
      H = c.height;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#ff6a1a');
    bg.addColorStop(0.42, '#9a3207');
    bg.addColorStop(1, '#1a0702');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 16; i++) {
      g.fillStyle = `rgba(255,255,255,${0.02 + 0.05 * ((i * 5) % 4)})`;
      g.beginPath();
      g.moveTo(-200, i * 130);
      g.lineTo(W + 40, i * 130 - 420);
      g.lineTo(W + 40, i * 130 - 370);
      g.lineTo(-200, i * 130 + 50);
      g.fill();
    }
    brandPath(g, 116, 150, 280, '#fff', '#ffd2b0');
    g.save();
    g.translate(W / 2, H * 0.66);
    g.rotate(-Math.PI / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    (g as unknown as { letterSpacing: string }).letterSpacing = '30px';
    g.font = `700 260px ${FONT}`;
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fillText('STRIKE', 15, 14, H * 0.6);
    g.restore();
    t.needsUpdate = true;
  };
  go();
  void fonts().then(go);
  return t;
}

/** Laufschrift: Kacheln in x, steht in einer Zeile */
export function ticker(parts: string[], color: number): THREE.CanvasTexture {
  const H = 96,
    c = canvas(4096, H),
    t = finish(c);
  t.wrapS = THREE.RepeatWrapping;
  const go = () => {
    const g = c.getContext('2d')!;
    g.fillStyle = '#05090d';
    g.fillRect(0, 0, c.width, H);
    g.textBaseline = 'middle';
    // so groß wie möglich, aber zwischen den Einträgen bleibt immer Platz
    const wide = (px: number) => ((g.font = `600 ${px}px ${FONT}`), parts.map((p) => g.measureText(p).width));
    let px = 66;
    while (px > 30 && wide(px).reduce((a, b) => a + b, 0) + parts.length * 110 > c.width) px -= 2;
    const w = wide(px),
      gap = (c.width - w.reduce((a, b) => a + b, 0)) / parts.length;
    let x = gap / 2;
    parts.forEach((p, i) => {
      g.fillStyle = i % 2 ? '#eaf6ff' : hexa(color);
      g.fillText(p, x, H * 0.54);
      g.fillStyle = '#ff6a1a';
      g.fillRect(x + w[i] + gap / 2 - 5, H / 2 - 5, 10, 10);
      x += w[i] + gap;
    });
    t.needsUpdate = true;
  };
  go();
  void fonts().then(go);
  return t;
}

export const OPEN_MODES = ['UNRANKED', 'DEATHMATCH', 'ARMS RACE', 'VS BOTS'];

/** Tafeln der Ruhmeshalle und Auskunft: gezeichnete Sinnbilder, bewusst ohne erfundene Zahlen und Namen */
export function boardFace(id: string, title: string): Draw {
  return (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1d1a16');
    bg.addColorStop(1, '#0b0a09');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const gold = '#ffd890',
      dim = 'rgba(255,216,144,0.28)';
    g.strokeStyle = dim;
    g.lineWidth = 3;
    g.strokeRect(14, 14, w - 28, h - 28);
    const cx = w / 2,
      cy = h * 0.42,
      u = w / 10;
    g.lineWidth = u * 0.16;
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = g.fillStyle = gold;
    if (id === 'leaderboard') {
      for (const [i, k] of [[-1, 1.7], [0, 2.7], [1, 1.1]] as const) g.fillRect(cx + i * u * 1.9 - u * 0.8, cy + u * 1.8 - k * u, u * 1.6, k * u);
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5,
          r = i % 2 ? u * 0.42 : u;
        g.lineTo(cx + Math.cos(a) * r, cy - u * 2.2 + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    } else if (id === 'profile') {
      g.beginPath();
      for (let i = 0; i < 6; i++) g.lineTo(cx + Math.cos((i * Math.PI) / 3 + Math.PI / 6) * u * 2.7, cy + Math.sin((i * Math.PI) / 3 + Math.PI / 6) * u * 2.7);
      g.closePath();
      g.stroke();
      g.beginPath();
      g.arc(cx, cy - u * 0.7, u * 0.75, 0, 7);
      g.fill();
      g.beginPath();
      g.arc(cx, cy + u * 1.6, u * 1.45, Math.PI, 0);
      g.fill();
    } else if (id === 'stats') {
      const v = [0.9, 1.6, 1.2, 2.4, 2, 3.2];
      v.forEach((k, i) => {
        g.fillStyle = i === 5 ? gold : 'rgba(255,216,144,0.5)';
        g.fillRect(cx + (i - 3) * u + u * 0.14, cy + u * 1.8 - k * u, u * 0.72, k * u);
      });
      g.beginPath();
      v.forEach((k, i) => g.lineTo(cx + (i - 2.5) * u, cy + u * 1.2 - k * u));
      g.stroke();
    } else if (id === 'replays') {
      g.beginPath();
      g.arc(cx, cy, u * 2.3, -0.9, Math.PI * 1.55);
      g.stroke();
      g.beginPath();
      g.moveTo(cx - u * 0.7, cy - u * 1.1);
      g.lineTo(cx + u * 1.2, cy);
      g.lineTo(cx - u * 0.7, cy + u * 1.1);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(cx + u * 0.6, cy - u * 2.9);
      g.lineTo(cx + u * 1.55, cy - u * 1.75);
      g.lineTo(cx + u * 0.2, cy - u * 1.35);
      g.closePath();
      g.fill();
    } else {
      g.font = `700 ${u * 6}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = '#7fe6ff';
      g.fillText('i', cx, cy + u * 0.4);
      g.strokeStyle = '#19d3ff';
      g.beginPath();
      g.arc(cx, cy, u * 3, 0, 7);
      g.stroke();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff6e4';
    g.font = `700 ${Math.round(w / 9)}px ${FONT}`;
    g.fillText(title, cx, h * 0.78, w * 0.84);
    g.fillStyle = dim;
    g.fillRect(w * 0.3, h * 0.85, w * 0.4, 3);
  };
}

/** Sinnbild auf den Toren ohne Kartenbild */
export function gateIcon(id: string, color: number): Draw {
  return (g, w, h) => {
    g.strokeStyle = g.fillStyle = hexa(color);
    const cx = w / 2,
      cy = h / 2,
      u = Math.min(w, h) / 10;
    g.lineWidth = u * 0.42;
    g.lineCap = 'round';
    if (id === 'training') {
      for (const r of [3.6, 2.2]) g.beginPath(), g.arc(cx, cy, u * r, 0, 7), g.stroke();
      g.beginPath();
      g.arc(cx, cy, u * 0.8, 0, 7);
      g.fill();
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.beginPath(), g.moveTo(cx + x * u * 2.9, cy + y * u * 2.9), g.lineTo(cx + x * u * 4.6, cy + y * u * 4.6), g.stroke();
    } else if (id === 'tutorial') {
      for (let i = 0; i < 3; i++) {
        g.globalAlpha = 0.4 + i * 0.3;
        g.beginPath();
        g.moveTo(cx - u * 3.4 + i * u * 2.2, cy - u * 2.4);
        g.lineTo(cx - u * 1.2 + i * u * 2.2, cy);
        g.lineTo(cx - u * 3.4 + i * u * 2.2, cy + u * 2.4);
        g.stroke();
      }
    } else if (id === 'nades') {
      g.beginPath();
      g.setLineDash([u * 0.5, u * 0.9]);
      g.moveTo(cx - u * 4, cy + u * 3.2);
      g.quadraticCurveTo(cx - u * 0.6, cy - u * 5.4, cx + u * 2.4, cy + u * 1.2);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.arc(cx + u * 2.7, cy + u * 2.2, u * 1.3, 0, 7);
      g.fill();
      g.fillRect(cx + u * 2.3, cy + u * 0.3, u * 0.8, u * 0.9);
    } else brandPath(g, cx - u * 3.6, cy - u * 3.6, u * 7.2);
  };
}

// ------------------------------------------------------------------ Leuchtmaterialien

const TIME = AMBIENT_TIME;
const HASH = /* glsl */ `
float hh(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float hn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }`;

/** Tor: Blick in die Karte dahinter (verschiebt sich mit dem Standpunkt), davor ein dünnes Kraftfeld */
export function gateMaterial(color: number, size: [number, number], pic: THREE.Texture | null, icon: { tex: THREE.Texture; cell: Cell } | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uT: TIME,
      uCol: { value: new THREE.Color(color) },
      uSize: { value: new THREE.Vector2(...size) },
      uPic: { value: pic },
      uHas: { value: pic ? 1 : 0 },
      uIcon: { value: icon?.tex ?? null },
      uCell: { value: new THREE.Vector4(...(icon?.cell ?? [0, 0, 0, 0])) },
      uNear: { value: 0 },
    },
    vertexShader: /* glsl */ `
varying vec2 vUv; varying vec3 vL;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vL = (vec4(w.xyz - cameraPosition, 0.0) * modelMatrix).xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
uniform float uT, uHas, uNear; uniform vec3 uCol; uniform vec2 uSize; uniform sampler2D uPic, uIcon; uniform vec4 uCell;
varying vec2 vUv; varying vec3 vL;
${HASH}
void main() {
  vec2 m = (vUv - 0.5) * uSize; // Meter ab Mitte
  float edge = min(min(vUv.x, 1.0 - vUv.x) * uSize.x, (1.0 - vUv.y) * uSize.y), foot = vUv.y * uSize.y;
  float n = hn(m * 1.3 + vec2(uT * 0.13, -uT * 0.32)) * 0.6 + hn(m * 3.7 + vec2(-uT * 0.2, -uT * 0.7)) * 0.4;
  float ripple = sin(length(m - vec2(0.0, -0.3)) * 5.0 - uT * 2.1) * 0.5 + 0.5;
  vec3 col;
  if (uHas > 0.5) {
    vec2 shift = clamp(vL.xy / max(0.6, -vL.z), -1.6, 1.6) * 0.09;
    vec2 q = (vUv - 0.5) * 0.8 + 0.5 + shift + (vec2(n, hn(m * 2.1 + 5.0 + uT * 0.21)) - 0.5) * 0.012;
    q.x = 0.5 + (q.x - 0.5) * uSize.x / uSize.y * 0.5625; // Ausschnitt aus dem Breitbild
    col = texture2D(uPic, q).rgb * 1.25;
    col += uCol * (0.05 + 0.07 * smoothstep(0.55, 0.9, n));
  } else {
    float deep = 1.0 - smoothstep(0.0, 1.0, length(m / uSize) * 1.7);
    // Winkel, die nach innen laufen
    float chev = fract((abs(m.x) * 0.62 - m.y * 0.32 + uT * 0.32));
    chev = smoothstep(0.42, 0.5, chev) * smoothstep(0.62, 0.54, chev);
    col = uCol * (0.045 + 0.1 * n + 0.2 * chev * (0.3 + deep));
    vec2 iq = m / min(uSize.x, uSize.y) * 1.35 + vec2(0.5, 0.44);
    if (uCell.z > 0.0 && all(greaterThan(iq, vec2(0.0))) && all(lessThan(iq, vec2(1.0)))) {
      vec4 ic = texture2D(uIcon, mix(uCell.xy, uCell.zw, iq));
      col = mix(col, ic.rgb * 1.5, ic.a * 0.95);
    }
  }
  col += uCol * (1.5 * exp(-edge * 5.5) + 0.7 * exp(-foot * 2.6) * (0.6 + 0.4 * ripple)) * (0.8 + uNear * 0.8);
  col += uCol * 0.05 * (0.5 + 0.5 * sin((m.y + uT * 0.35) * 42.0));
  gl_FragColor = vec4(col, ${MOVING_ALPHA.toFixed(1)});
}`,
  });
}

/** Leuchtwand: Bild mit sichtbarem Punktraster aus der Nähe, optional laufend */
export function ledMaterial(map: THREE.Texture, o: { pitch: number; gain?: number; scroll?: number; sweep?: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uT: TIME, uMap: { value: map }, uP: { value: new THREE.Vector4(o.pitch, o.gain ?? 1.5, o.scroll ?? 0, o.sweep ?? 0) } },
    vertexShader: /* glsl */ `
attribute vec2 meters; varying vec2 vUv, vM;
void main() { vUv = uv; vM = meters; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform float uT; uniform sampler2D uMap; uniform vec4 uP; varying vec2 vUv, vM;
void main() {
  vec3 c = texture2D(uMap, vUv + vec2(uT * uP.z, 0.0)).rgb;
  vec2 g = vM / uP.x, d = fract(g) - 0.5;
  float px = max(fwidth(g.x), fwidth(g.y)), dot2 = smoothstep(0.5, 0.18, length(d)) * 1.9;
  c *= mix(dot2, 1.0, smoothstep(0.18, 0.55, px));
  float s = fract((vM.x * 0.06 + vM.y * 0.1) - uT * 0.16);
  c *= 1.0 + uP.w * smoothstep(0.82, 0.96, s) * smoothstep(1.0, 0.97, s);
  gl_FragColor = vec4(c * uP.y, 1.0);
}`,
  });
}

/** Lichtlinie im Boden mit laufenden Lichtpunkten in Wegrichtung */
export function pathMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexColors: true,
    uniforms: { uT: TIME },
    vertexShader: /* glsl */ `
varying vec2 vUv; varying vec3 vC;
void main() { vUv = uv; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform float uT; varying vec2 vUv; varying vec3 vC;
void main() {
  float d = abs(vUv.y), w = fwidth(vUv.y);
  float core = smoothstep(0.075 + w, 0.075, d), halo = exp(-d * d * 14.0) * 0.16;
  float s = fract(vUv.x / 9.0 - uT * 0.22), pulse = smoothstep(0.72, 0.97, s) * smoothstep(1.0, 0.985, s);
  gl_FragColor = vec4(vC * (core * (0.55 + 2.1 * pulse) + halo * (0.8 + 1.2 * pulse)), 1.0);
}`,
  });
}

/** Schwebendes Leuchtbild (Hologramm) aus dem Schriftbogen */
export function holoMaterial(map: THREE.Texture, gain = 1.3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    uniforms: { uT: TIME, uMap: { value: map }, uGain: { value: gain } },
    vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vP; void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform float uT, uGain; uniform sampler2D uMap; varying vec2 vUv; varying vec3 vP;
void main() {
  vec4 c = texture2D(uMap, vUv);
  float line = 0.72 + 0.28 * sin(vP.y * 34.0 - uT * 3.0), roll = smoothstep(0.94, 1.0, sin(vP.y * 1.1 - uT * 1.3) * 0.5 + 0.5);
  gl_FragColor = vec4(c.rgb * c.a * uGain * (line + roll * 0.6), 0.0);
}`,
  });
}

/**
 * Pflaster: Plattenfugen, Ringe um das Becken und leichte Farbunterschiede. Liegt dünn über dem Boden und
 * multipliziert nur – Licht und Schatten kommen unverändert vom Boden darunter. Fugen sind in jeder Entfernung glatt.
 */
export function pavingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
attribute float kind; varying vec2 vW; varying float vK;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; vK = kind; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
varying vec2 vW; varying float vK;
${HASH}
// Anteil einer Linie der Breite w im Bildpunkt, d = Abstand zur Mitte, px = Größe des Bildpunkts
float ln(float d, float w, float px) { return clamp((w * 0.5 + px * 0.5 - d) / px, 0.0, 1.0) * min(1.0, w / px); }
float cellLine(float x, float size, float w) { float px = max(fwidth(x), 1e-4); return ln(abs(fract(x / size + 0.5) - 0.5) * size, w, px); }
void main() {
  vec3 k = vec3(1.0);
  float r = length(vW), joint, tint;
  if (vK < 0.5 && r < 21.5) {
    // Ringe um das Becken, Platten im Verband
    float ring = floor((r - 0.4) / 1.5), a = atan(vW.y, vW.x), n = floor(6.2832 * (ring + 0.9) * 1.5 / 2.2);
    float s = a / 6.2832 * n + 0.5 * mod(ring, 2.0), arc = 6.2832 * r / n;
    float pa = max(length(vec2(dFdx(vW.x), dFdx(vW.y))), length(vec2(dFdy(vW.x), dFdy(vW.y))));
    joint = max(cellLine(r - 0.4, 1.5, 0.022), ln(abs(fract(s) - 0.5 - sign(fract(s) - 0.5) * 0.5) * arc, 0.022, pa));
    tint = hh(vec2(mod(floor(s), n), ring));
    k = mix(vec3(0.86, 0.87, 0.9), vec3(1.08, 1.06, 1.02), tint);
    float pr = max(fwidth(r), 1e-4);
    k = mix(k, vec3(0.34, 0.36, 0.4), clamp((0.36 - abs(r - 14.86)) / pr + 0.5, 0.0, 1.0));
    k = mix(k, vec3(0.34, 0.36, 0.4), clamp((0.3 - abs(r - 21.2)) / pr + 0.5, 0.0, 1.0));
    k = mix(k, vec3(1.25, 0.86, 0.5), ln(abs(r - 15.4), 0.05, pr));
  } else {
    vec2 size = vK > 1.5 ? vec2(1.2, 0.6) : vec2(2.0, 1.0);
    float row = floor(vW.y / size.y);
    joint = max(cellLine(vW.y - size.y * 0.0, size.y, 0.018), cellLine(vW.x + 0.5 * size.x * mod(row, 2.0), size.x, 0.018));
    tint = hh(vec2(floor(vW.x / size.x + 0.5 * mod(row, 2.0) + 0.5), row));
    k = mix(vec3(0.87, 0.88, 0.9), vec3(1.07, 1.05, 1.02), tint);
    if (vK < 0.5) {
      // dunkle Bänder auf den Achsen des Platzes
      float px = max(fwidth(vW.x), fwidth(vW.y));
      float band = max(clamp((0.2 - abs(abs(vW.x) - 3.4)) / px + 0.5, 0.0, 1.0), clamp((0.2 - abs(abs(vW.y + 2.0) - 3.4)) / px + 0.5, 0.0, 1.0));
      k = mix(k, vec3(0.4, 0.42, 0.45), band);
    }
  }
  float far = smoothstep(0.35, 1.2, max(fwidth(vW.x), fwidth(vW.y)));
  k = mix(k, vec3(0.98), far * 0.7);
  k *= 1.0 - 0.62 * joint;
  // breite, weiche Flecken: Regen, Schritte
  k *= 0.93 + 0.12 * hn(vW * 0.16) * hn(vW * 0.7 + 4.0) * 2.0;
  gl_FragColor = vec4(k, 1.0);
}`,
  });
}

/** Schriftzug auf den Flanken des Luftschiffs */
export function airshipLettering(): THREE.CanvasTexture {
  const c = canvas(1280, 256),
    t = finish(c);
  const go = () => {
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    brandPath(g, 90, 28, 200, '#ff6a1a', '#19d3ff', '#ffffff');
    g.font = `700 196px ${FONT}`;
    g.textBaseline = 'middle';
    (g as unknown as { letterSpacing: string }).letterSpacing = '26px';
    g.fillStyle = '#ffffff';
    g.fillText('SIGNAL', 340, 138, 880);
    t.needsUpdate = true;
  };
  go();
  void fonts().then(go);
  return t;
}

/** Gitterkugel über dem Auskunftstresen */
export function globeTexture(): THREE.CanvasTexture {
  const c = canvas(1024, 512),
    t = finish(c),
    g = c.getContext('2d')!;
  t.wrapS = THREE.RepeatWrapping;
  g.strokeStyle = 'rgba(120,225,255,0.55)';
  g.lineWidth = 2;
  for (let i = 0; i <= 24; i++) g.strokeRect((i * 1024) / 24, -4, 0.01, 520);
  for (let i = 1; i < 12; i++) g.strokeRect(-4, (i * 512) / 12, 1032, 0.01);
  // erfundene Küsten als Punktraster
  g.fillStyle = 'rgba(150,240,255,0.95)';
  for (let y = 40; y < 472; y += 9)
    for (let x = 0; x < 1024; x += 9) {
      const u = (x / 1024) * Math.PI * 2,
        v = y / 90;
      const n = Math.sin(u * 2 + 1.3) * Math.cos(v * 1.4) + 0.6 * Math.sin(u * 5 + v * 2.1) + 0.35 * Math.cos(u * 9 - v * 3.7);
      if (n > 0.42) g.fillRect(x, y, 4.5, 4.5);
    }
  t.needsUpdate = true;
  return t;
}
