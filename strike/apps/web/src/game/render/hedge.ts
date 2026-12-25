import * as THREE from 'three';

let hedgeMat: THREE.MeshStandardMaterial | null = null;
/** Buchs-Hecke: prozedurale Blatttextur (viele kleine Blätter in Grüntönen) mit passender Bump-Map */
export function hedgeMaterial(): THREE.MeshStandardMaterial {
  if (hedgeMat) return hedgeMat;
  const S = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = col.height = bmp.width = bmp.height = S;
  const c = col.getContext('2d')!;
  const b = bmp.getContext('2d')!;
  c.fillStyle = '#1d3317';
  c.fillRect(0, 0, S, S);
  b.fillStyle = '#202020';
  b.fillRect(0, 0, S, S);
  let seed = 1234567;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * S,
      y = rnd() * S,
      r = 2 + rnd() * 3.2,
      a = rnd() * Math.PI;
    const l = rnd();
    const g = Math.round(58 + l * 70),
      rr = Math.round(34 + l * 42 + rnd() * 18),
      bb = Math.round(22 + l * 26);
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      c.fillStyle = `rgb(${rr},${g},${bb})`;
      c.beginPath();
      c.ellipse(x + ox, y + oy, r, r * 0.55, a, 0, Math.PI * 2);
      c.fill();
      const v = Math.round(90 + l * 165);
      b.fillStyle = `rgb(${v},${v},${v})`;
      b.beginPath();
      b.ellipse(x + ox, y + oy, r, r * 0.55, a, 0, Math.PI * 2);
      b.fill();
    }
  }
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  const bump = new THREE.CanvasTexture(bmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 1);
  hedgeMat = new THREE.MeshStandardMaterial({ name: 'hedge', map, bumpMap: bump, bumpScale: 3, roughness: 0.85 });
  return hedgeMat;
}
