// Augen in Nahaufnahme: Die Textur aus dem Modell ist nur 256 px groß (verschwommene Iris, aufgemalter
// Lichtpunkt). Hier entsteht eine scharfe Augentextur im selben UV-Layout (Iris in der Mitte): Iris mit
// Fasern, Krypten, hellerem Ring um die Pupille und dunklem Limbusring, Lederhaut mit feinen Äderchen.
// Darüber liegt eine nasse Hornhaut (Klarlack) – der Glanzpunkt kommt vom echten Licht und der Umgebung.
import * as THREE from 'three';
import type { EyeColor, Outfit } from './CharacterModel';

/** [Ring um die Pupille, Iris außen, Flecken] */
const IRIS: Record<EyeColor, [string, string, string]> = {
  dark: ['#4a2a10', '#1a0c04', '#6a3c14'],
  brown: ['#8a5520', '#3a1c08', '#b07a30'],
  hazel: ['#a0782c', '#3c4a22', '#c89a40'],
  green: ['#7a9a48', '#2a4626', '#b0a850'],
  blue: ['#8ab4d8', '#2a4a78', '#c0d8ec'],
  grey: ['#a4b0b8', '#3e4a54', '#d0d6da'],
};
export const EYE_COLORS = Object.keys(IRIS) as EyeColor[];

/** Augenfarbe: gewählt oder (für Passanten) fest aus dem Aussehen abgeleitet, damit alle dieselbe sehen */
export function eyeColorOf(o: Outfit): EyeColor {
  if (o.eyes && IRIS[o.eyes]) return o.eyes;
  let h = 2166136261;
  for (const ch of `${o.skin}|${o.hair}|${o.jacket}|${o.pants}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = ((h >>> 0) % 1000) / 1000;
  // dunkle Hauttöne meist dunkle Augen
  const dark = new THREE.Color(o.skin).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
  const table: [EyeColor, number][] = dark
    ? [['dark', 0.55], ['brown', 0.35], ['hazel', 0.1]]
    : [['brown', 0.35], ['dark', 0.12], ['hazel', 0.15], ['green', 0.12], ['blue', 0.2], ['grey', 0.06]];
  let acc = 0;
  for (const [c, p] of table) { acc += p; if (r < acc) return c; }
  return 'brown';
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function eyeTexture(color: EyeColor): THREE.CanvasTexture {
  const S = 512, c = S / 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const r = rng(color.length * 977 + 13);
  // außen (hinter den Lidern): Rosa
  g.fillStyle = '#c4857a';
  g.fillRect(0, 0, S, S);
  // Lederhaut: zur Mitte hell, zum Rand leicht rötlich-grau
  const sc = g.createRadialGradient(c, c, S * 0.05, c, c, S * 0.4);
  sc.addColorStop(0, '#f3eee6');
  sc.addColorStop(0.55, '#ece4da');
  sc.addColorStop(0.8, '#ddc8bc');
  sc.addColorStop(1, '#c4857a');
  g.fillStyle = sc;
  g.fillRect(0, 0, S, S);
  // feine Äderchen von außen nach innen
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    let rad = S * (0.36 + r() * 0.04), x = c + Math.cos(a) * rad, y = c + Math.sin(a) * rad;
    g.strokeStyle = `rgba(${150 + r() * 40},${40 + r() * 30},${40 + r() * 20},${0.12 + r() * 0.16})`;
    g.lineWidth = 0.6 + r() * 1.1;
    g.beginPath();
    g.moveTo(x, y);
    let aa = a + Math.PI;
    const end = S * (0.17 + r() * 0.08);
    while (rad > end) {
      aa += (r() - 0.5) * 0.9;
      const dx = Math.cos(aa) * 5, dy = Math.sin(aa) * 5;
      x += dx; y += dy;
      // immer grob zur Mitte
      const nr = Math.hypot(x - c, y - c);
      if (nr > rad) { x -= dx * 2; y -= dy * 2; aa = Math.atan2(c - y, c - x); }
      rad = Math.hypot(x - c, y - c);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const [inner, outer, fleck] = IRIS[color];
  const rI = S * 0.104, rP = rI * 0.36;
  // Grundfarbe der Iris
  const ig = g.createRadialGradient(c, c, rP, c, c, rI);
  ig.addColorStop(0, inner);
  ig.addColorStop(0.35, inner);
  ig.addColorStop(1, outer);
  g.fillStyle = ig;
  g.beginPath(); g.arc(c, c, rI, 0, Math.PI * 2); g.fill();
  // Fasern: radiale Striche, hell und dunkel
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2;
    const r0 = rP * (1 + r() * 0.3), r1 = rI * (0.55 + r() * 0.45);
    const light = r() < 0.5;
    g.strokeStyle = light ? fleck : outer;
    g.globalAlpha = 0.12 + r() * 0.25;
    g.lineWidth = 0.6 + r() * 1.3;
    const bend = (r() - 0.5) * 0.25;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    g.quadraticCurveTo(c + Math.cos(a + bend) * (r0 + r1) * 0.5, c + Math.sin(a + bend) * (r0 + r1) * 0.5, c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    g.stroke();
  }
  // Krypten (dunkle Mulden) im mittleren Ring
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2, rr = rI * (0.5 + r() * 0.3);
    g.fillStyle = outer;
    g.globalAlpha = 0.25 + r() * 0.25;
    g.beginPath();
    g.ellipse(c + Math.cos(a) * rr, c + Math.sin(a) * rr, rI * (0.04 + r() * 0.05), rI * (0.02 + r() * 0.03), a, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  // gezackter heller Ring um die Pupille (Krause)
  g.strokeStyle = fleck;
  g.globalAlpha = 0.45;
  g.lineWidth = 1.6;
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2, rr = rP * (1.45 + (r() - 0.5) * 0.25);
    if (i === 0) g.moveTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr); else g.lineTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr);
  }
  g.stroke();
  g.globalAlpha = 1;
  // dunkler Limbusring mit weichem Übergang in die Lederhaut
  const lg = g.createRadialGradient(c, c, rI * 0.78, c, c, rI * 1.08);
  lg.addColorStop(0, 'rgba(10,6,4,0)');
  lg.addColorStop(0.62, 'rgba(10,6,4,0.75)');
  lg.addColorStop(0.8, 'rgba(10,6,4,0.55)');
  lg.addColorStop(1, 'rgba(10,6,4,0)');
  g.fillStyle = lg;
  g.beginPath(); g.arc(c, c, rI * 1.08, 0, Math.PI * 2); g.fill();
  // Pupille mit weicher Kante
  const pg = g.createRadialGradient(c, c, rP * 0.8, c, c, rP * 1.12);
  pg.addColorStop(0, '#020202');
  pg.addColorStop(1, 'rgba(2,2,2,0)');
  g.fillStyle = pg;
  g.beginPath(); g.arc(c, c, rP * 1.12, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

const mats = new Map<string, THREE.MeshPhysicalMaterial>();
/** Augenmaterial je Farbe (geteilt); übernimmt die Normalen-Textur des Modells für die gewölbte Hornhaut */
export function eyeMaterial(src: THREE.MeshStandardMaterial, color: EyeColor): THREE.MeshPhysicalMaterial {
  const key = `${src.uuid}|${color}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshPhysicalMaterial({
      map: eyeTexture(color),
      normalMap: src.normalMap ?? null,
      roughness: 0.32,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.025,
      envMapIntensity: 1.1,
    });
    m.name = 'eyes';
    mats.set(key, m);
  }
  return m;
}
