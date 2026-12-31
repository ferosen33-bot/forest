import * as THREE from 'three';
import { assetTexture } from '../assets';

/** Oberflächen der Bauten auf LOWTIDE, nach Aufnahmen in 4K (tools/assets/convert_lowtide.py) */
export const LOW_MATS = {
  /** von Sonne und Salz ausgeblichenes Holz, Maserung senkrecht im Bild */
  drift: { tile: 0.62, tone: [108, 99, 89], mean: [0.151, 0.126, 0.098] },
  /** Bretter mit blauer Farbe, die abblättert: sechs waagerechte Bretter je Bild */
  teal: { tile: 1, tone: [89, 105, 107], mean: [0.099, 0.143, 0.148] },
  /** Altholz in allen Farben, Bretter senkrecht */
  scrap: { tile: 1.4, tone: [117, 97, 81], mean: [0.18, 0.12, 0.079] },
  /** Wellblech, Wellen senkrecht: 16 je Bild */
  /** Eisen mit altem Lack: die Vertexfarbe tönt nur den Lack, der Rost darunter bleibt braun (blau in der Mischkarte) */
  lack: { tile: 2, tone: [227, 225, 222], mean: [0.9, 0.877, 0.86] },
  tin: { tile: 1.8, tone: [121, 120, 118], mean: [0.195, 0.189, 0.182] },
} as const;
export type LowMat = keyof typeof LOW_MATS;

export function lowtideMaterials(): { of: Map<string, THREE.Material>; dispose(): void } {
  const of = new Map<string, THREE.Material>(),
    tex: THREE.Texture[] = [];
  for (const [id, q] of Object.entries(LOW_MATS)) {
    const img = (s: string, srgb: boolean, pack: 'color' | 'normal', tone: readonly [number, number, number]) => {
      const t = assetTexture(`land/${id}_${s}`, { srgb, pack, tone, anisotropy: 16, ofMap: true, limit: 2048 });
      tex.push(t);
      return t;
    };
    const mix = img('m.jpg', false, 'color', [225, 200, id === 'tin' ? 120 : 0]),
      m = new THREE.MeshStandardMaterial({ vertexColors: true, map: img('c.webp', true, 'color', q.tone), normalMap: img('n.jpg', false, 'normal', [128, 128, 255]), aoMap: mix, roughnessMap: mix, metalnessMap: mix, metalness: id === 'tin' ? 0.8 : 0, roughness: 1, side: id === 'tin' ? THREE.DoubleSide : THREE.FrontSide });
    if (id === 'lack') {
      m.metalnessMap = null;
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= mix( vColor.rgb, vec3( 1.0 ), texture2D( roughnessMap, vRoughnessMapUv ).b );');
      };
      m.customProgramCacheKey = () => 'low:lack';
    }
    m.name = `low:${id}`;
    of.set(id, m);
  }
  return {
    of,
    dispose: () => {
      for (const t of tex) t.dispose();
      for (const m of of.values()) m.dispose();
    },
  };
}
