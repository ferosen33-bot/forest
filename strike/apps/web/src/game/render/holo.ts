import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import type { BombsiteDef } from '@strike/shared';

/**
 * Holografische Markierungen im Near-Future-Stil (alles prozedural):
 * - Boden-Emblem: Buchstabe in einem gefasten Rahmen, leuchtend
 * - Umrandung der Zone mit Eckwinkeln
 * - schwebendes Platzschild mit Projektorstrahl
 * Additiv gemischt, wirft keine Schatten und hat keine Kollision.
 */

const SIGNAL = '#ff6a1a';
const AEGIS = '#19d3ff';

function chamferPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number) {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w - c, y);
  g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x + c, y + h);
  g.lineTo(x, y + h - c);
  g.lineTo(x, y + c);
  g.closePath();
}

const texCache = new Map<string, THREE.CanvasTexture>();

/** Emblem-Textur: gefaster Rahmen, Buchstabe, Scanlines. panel = schwebendes Schild (mit Kopfzeile) */
export function holoTexture(letter: string, panel: boolean): THREE.CanvasTexture {
  const key = `${letter}:${panel}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  if (panel) {
    chamferPath(g, 18, 18, S - 36, S - 36, 34);
    g.fillStyle = 'rgba(255,106,26,0.12)';
    g.fill();
  }
  g.lineWidth = panel ? 7 : 9;
  g.strokeStyle = SIGNAL;
  g.shadowColor = SIGNAL;
  g.shadowBlur = 14;
  chamferPath(g, 18, 18, S - 36, S - 36, 34);
  g.stroke();
  // Innenrahmen (cyan, dünn)
  g.lineWidth = 2;
  g.strokeStyle = AEGIS;
  g.shadowColor = AEGIS;
  chamferPath(g, 36, 36, S - 72, S - 72, 24);
  g.stroke();
  // Buchstabe
  g.shadowColor = SIGNAL;
  g.shadowBlur = 18;
  g.fillStyle = SIGNAL;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${panel ? 150 : 170}px "Chakra Petch", "Segoe UI", sans-serif`;
  g.fillText(letter, S / 2, S / 2 + (panel ? 14 : 8));
  if (panel) {
    g.shadowBlur = 0;
    g.font = '600 22px "Chakra Petch", "Segoe UI", sans-serif';
    g.fillStyle = AEGIS;
    g.fillText(letter === 'H' ? 'LANDEPLATZ' : 'BOMBENPLATZ', S / 2, 58);
  }
  // Scanlines
  g.shadowBlur = 0;
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < S; y += 4) g.fillRect(0, y, S, 1.5);
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

function additive(map: THREE.Texture | null, color: number, opacity: number) {
  return new THREE.MeshBasicMaterial({
    map,
    color,
    transparent: true,
    opacity,
    ...STEADY_GLOW,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
}

/** Boden-Emblem (ersetzt die alte Bodenschrift). size = Kantenlänge in m */
export function holoFloorEmblem(letter: string, size: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), additive(holoTexture(letter, false), 0xffffff, 0.95));
  m.rotation.x = -Math.PI / 2;
  m.userData.noShadow = true;
  m.renderOrder = 2;
  return m;
}

/** Warnlampe: Helligkeit 0,12–1, die weich an- und abschwillt. Hartes An/Aus wirkt im Augenwinkel wie ein Bildfehler */
export const softPulse = (phase: number) => 0.12 + 0.88 * THREE.MathUtils.smoothstep(Math.sin(phase), -0.5, 0.8);

export interface SiteHolo {
  group: THREE.Group;
  animate: (t: number) => void;
}

/** Umrandung, Eckwinkel, schwebendes Schild und Projektorstrahl für einen Bombenplatz */
export function buildSiteHolo(site: BombsiteDef, groundY: number, center: { x: number; z: number }): SiteHolo {
  const g = new THREE.Group();
  g.name = 'siteHolo';
  const { min, max } = site.zone;
  const y = groundY + 0.035;
  const w = max.x - min.x,
    d = max.z - min.z;
  // Umrandung: gestrichelte Linie (Streifen) entlang der Zonengrenze
  const lineMat = additive(null, 0x19d3ff, 0.55);
  const cornerMat = additive(null, 0xff6a1a, 0.95);
  const strips: THREE.BufferGeometry[] = [];
  const corners: THREE.BufferGeometry[] = [];
  const strip = (list: THREE.BufferGeometry[], x0: number, z0: number, x1: number, z1: number, wd: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) return;
    const p = new THREE.PlaneGeometry(len, wd);
    p.rotateX(-Math.PI / 2);
    p.rotateY(-Math.atan2(z1 - z0, x1 - x0));
    p.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    list.push(p);
  };
  const dashed = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.floor(len / 1.2));
    for (let i = 0; i < n; i++) {
      const a = (i + 0.15) / n,
        b = (i + 0.75) / n;
      strip(strips, x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, x0 + (x1 - x0) * b, z0 + (z1 - z0) * b, 0.07);
    }
  };
  const cl = Math.min(1.4, w / 4, d / 4);
  dashed(min.x + cl, min.z, max.x - cl, min.z);
  dashed(min.x + cl, max.z, max.x - cl, max.z);
  dashed(min.x, min.z + cl, min.x, max.z - cl);
  dashed(max.x, min.z + cl, max.x, max.z - cl);
  for (const [cx, cz, sx, sz] of [
    [min.x, min.z, 1, 1],
    [max.x, min.z, -1, 1],
    [min.x, max.z, 1, -1],
    [max.x, max.z, -1, -1],
  ] as const) {
    strip(corners, cx, cz, cx + sx * cl, cz, 0.14);
    strip(corners, cx, cz, cx, cz + sz * cl, 0.14);
  }
  const merge = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (!list.length) return;
    const pos: number[] = [];
    for (const geo of list) {
      const ng = geo.index ? geo.toNonIndexed() : geo;
      pos.push(...(ng.getAttribute('position').array as Float32Array));
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(bg, mat);
    m.userData.noShadow = true;
    m.renderOrder = 2;
    g.add(m);
  };
  merge(strips, lineMat);
  merge(corners, cornerMat);

  // Schwebendes Schild (immer zur Kamera gedreht)
  const panelY = groundY + 3.1;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: holoTexture(site.name, true), transparent: true, opacity: 0.9, ...STEADY_GLOW, depthWrite: false, toneMapped: false }),
  );
  sprite.scale.set(1.5, 1.5, 1);
  sprite.position.set(center.x, panelY, center.z);
  g.add(sprite);
  // Projektor: kleiner Sockel-Ring am Boden + feiner Strahl nach oben
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.18, panelY - groundY - 0.7, 10, 1, true), additive(null, 0x19d3ff, 0.18));
  beam.position.set(center.x, groundY + (panelY - groundY - 0.7) / 2, center.z);
  beam.userData.noShadow = true;
  g.add(beam);
  return {
    group: g,
    animate: (t: number) => {
      // ruhiges Leuchten: Sprünge in der Helligkeit sehen im Spiel wie ein Darstellungsfehler aus
      (sprite.material as THREE.SpriteMaterial).opacity = 0.88 + Math.sin(t * 1.1) * 0.04;
      sprite.position.y = panelY + Math.sin(t * 1.4) * 0.06;
      cornerMat.opacity = 0.8 + Math.sin(t * 1.4) * 0.08;
    },
  };
}
