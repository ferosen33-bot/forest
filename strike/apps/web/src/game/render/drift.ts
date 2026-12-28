import * as THREE from 'three';
import type { MapDef, ThemeId } from '@strike/shared';
import { PHOTO_TEXTURES } from './assetManifest.gen';
import { loadTexture } from './assets';
import { rainHeightField, type HeightField } from './rain';
import { DRIFT } from './textures';

/**
 * Zweite Schicht auf Böden unter freiem Himmel: Sand, Erde oder Schnee sammelt sich an Wänden und Deckungen, die Mitte
 * der Wege bleibt freigelaufen. Hier entsteht die Karte dafür (Abstand zur nächsten Wand + Höhe der obersten Fläche),
 * gemischt wird im Boden-Shader (`textures.ts`, W_DRIFT).
 */
interface DriftSpec {
  tex: 'sand' | 'snow' | 'dirt';
  /** Farbfaktor auf die Textur */
  tint: number;
  /** Schwelle in der freien Fläche: kleiner = mehr Flecken */
  threshold: number;
  /** Zuschlag direkt an der Wand und Reichweite in Metern */
  edge: number;
  reach: number;
  /** Übergangsbreite: groß = verweht, klein = scharfe Schneekante */
  soft: number;
  /** Höhe der Schicht in Metern (Relief an der Kante) */
  height: number;
  /** Farbe freigelaufener Stellen, wo der Belag selbst lose ist (Sand, Schnee) */
  trod: number;
}

const DRIFTS: Partial<Record<ThemeId | 'storm', DriftSpec>> = {
  desert: { tex: 'sand', tint: 0xfff6ea, threshold: 0.7, edge: 0.34, reach: 0.9, soft: 0.09, height: 0.012, trod: 0xe6dfd4 },
  industrial: { tex: 'dirt', tint: 0x8f9296, threshold: 0.68, edge: 0.32, reach: 0.9, soft: 0.07, height: 0.01, trod: 0xcfcac2 },
  neon: { tex: 'dirt', tint: 0x7a7a80, threshold: 0.8, edge: 0.3, reach: 0.45, soft: 0.05, height: 0.008, trod: 0xcccccc },
  arctic: { tex: 'snow', tint: 0xffffff, threshold: 0.6, edge: 0.4, reach: 1.1, soft: 0.03, height: 0.045, trod: 0xb4bec9 },
  storm: { tex: 'snow', tint: 0xffffff, threshold: 0.5, edge: 0.45, reach: 1.8, soft: 0.05, height: 0.05, trod: 0xc2ccd8 },
  outbreak: { tex: 'dirt', tint: 0xc8b8a4, threshold: 0.68, edge: 0.34, reach: 0.9, soft: 0.06, height: 0.012, trod: 0xcabfb2 },
  garden: { tex: 'dirt', tint: 0x9aa483, threshold: 0.76, edge: 0.3, reach: 0.5, soft: 0.07, height: 0.008, trod: 0xd6d4c8 },
  ruins: { tex: 'dirt', tint: 0xd8ccba, threshold: 0.62, edge: 0.34, reach: 1.1, soft: 0.06, height: 0.014, trod: 0xcabfb2 },
};

/** Stufe, ab der eine Kante als Wand zählt (Bordsteine und Treppenstufen nicht) */
const STEP = 0.55;
export const DRIFT_MAX = 4;

/**
 * Abstand jeder Zelle zur nächsten Kante (höchstens DRIFT_MAX) und Höhe der obersten Fläche. Wandzellen am Rand
 * bekommen die Höhe des Bodens davor, damit die weiche Abtastung die Schicht bis an die Wand reichen lässt.
 */
export function driftField(h: HeightField): { dist: Float32Array; level: Float32Array } {
  const { nx, nz, cell, data } = h;
  const dist = new Float32Array(nx * nz),
    level = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let low = data[k];
      if (i > 0) low = Math.min(low, data[k - 1]);
      if (i < nx - 1) low = Math.min(low, data[k + 1]);
      if (j > 0) low = Math.min(low, data[k - nx]);
      if (j < nz - 1) low = Math.min(low, data[k + nx]);
      level[k] = low;
      dist[k] = data[k] - low > STEP ? 0 : DRIFT_MAX;
    }
  // Abstand in zwei Durchgängen (Chamfer 1/√2), Zellmitten → halbe Zelle abziehen
  const D = cell * Math.SQRT2;
  const relax = (k: number, i: number, j: number, di: number, dj: number, w: number) => {
    const a = i + di,
      b = j + dj;
    if (a < 0 || b < 0 || a >= nx || b >= nz) return;
    const v = dist[b * nx + a] + w;
    if (v < dist[k]) dist[k] = v;
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      relax(k, i, j, -1, 0, cell), relax(k, i, j, 0, -1, cell), relax(k, i, j, -1, -1, D), relax(k, i, j, 1, -1, D);
    }
  for (let j = nz - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      relax(k, i, j, 1, 0, cell), relax(k, i, j, 0, 1, cell), relax(k, i, j, 1, 1, D), relax(k, i, j, -1, 1, D);
    }
  for (let k = 0; k < dist.length; k++) dist[k] = Math.max(0, dist[k] - cell / 2);
  return { dist, level };
}

/** Schaltet die zweite Bodenschicht für eine Map ein (`on = false`: niedrige Effektstufe) und gibt die Karte zurück */
export function setupDrift(map: MapDef, on: boolean): THREE.Texture | null {
  const spec = on ? DRIFTS[map.storm ? 'storm' : map.theme] : undefined;
  DRIFT.on.value = 0;
  DRIFT.field.value = null;
  if (!spec) return null;
  const h = rainHeightField(map);
  const f = driftField(h);
  const px = new Uint16Array(h.nx * h.nz * 2);
  for (let i = 0; i < f.dist.length; i++) {
    px[i * 2] = THREE.DataUtils.toHalfFloat(f.dist[i]);
    px[i * 2 + 1] = THREE.DataUtils.toHalfFloat(f.level[i]);
  }
  const tex = new THREE.DataTexture(px, h.nx, h.nz, THREE.RGFormat, THREE.HalfFloatType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  DRIFT.on.value = spec.tex === 'snow' ? 2 : 1;
  DRIFT.field.value = tex;
  DRIFT.min.value.set(h.min[0], h.min[1]);
  DRIFT.size.value.set(h.size[0], h.size[1]);
  DRIFT.map.value = loadTexture(`textures/${spec.tex}_col.webp`, true, 8);
  DRIFT.nrm.value = loadTexture(`textures/${spec.tex}_nrm.jpg`, false, 8);
  DRIFT.scale.value = 1 / PHOTO_TEXTURES[spec.tex].tile[0];
  DRIFT.tint.value.set(spec.tint);
  DRIFT.trod.value.set(spec.trod);
  DRIFT.par.value.set(spec.threshold, spec.edge, spec.reach, spec.soft);
  DRIFT.height.value = spec.height;
  return tex;
}
