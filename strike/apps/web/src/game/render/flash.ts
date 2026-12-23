import * as THREE from 'three';

const N = 2;
let source: THREE.CanvasTexture | null = null;

/**
 * Mündungsfeuer als Bilderbogen mit vier verschiedenen Flammen: heller Kern, wenige unregelmäßige Zungen, schwacher Schein.
 * Alle Kopien teilen sich ein Bild im Grafikspeicher.
 */
export function flashAtlas(): THREE.Texture {
  source ??= draw();
  const t = source.clone();
  t.repeat.setScalar(1 / N);
  return t;
}

/** Andere Flamme und Drehung wählen; `r` liefert Zufallszahlen von 0 bis 1 */
export function shuffleFlash(m: THREE.SpriteMaterial, r: () => number = Math.random) {
  m.map!.offset.set(Math.floor(r() * N) / N, Math.floor(r() * N) / N);
  m.rotation = (r() - 0.5) * 0.9;
}

function draw() {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S * N;
  const ctx = c.getContext('2d')!;
  // fester Zufall: sieht in jeder Sitzung gleich aus
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  ctx.globalCompositeOperation = 'lighter';
  for (let cell = 0; cell < N * N; cell++) {
    const ox = (cell % N) * S + S / 2,
      oy = Math.floor(cell / N) * S + S / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox - S / 2, oy - S / 2, S, S);
    ctx.clip();
    ctx.translate(ox, oy);
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.48);
    halo.addColorStop(0, 'rgba(255,176,96,0.3)');
    halo.addColorStop(0.3, 'rgba(255,150,70,0.1)');
    halo.addColorStop(0.6, 'rgba(255,140,60,0.025)');
    halo.addColorStop(1, 'rgba(255,130,50,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-S / 2, -S / 2, S, S);
    // Zungen: Mündungsbremsen blasen seitlich und nach oben, kaum nach unten
    const tongues = 5 + Math.floor(r() * 3);
    for (let i = 0; i < tongues; i++) {
      const a = (i / tongues) * Math.PI * 2 + (r() - 0.5) * 0.7;
      const down = Math.max(0, Math.sin(a));
      const len = S * (0.2 + r() * 0.26) * (1 - down * 0.5);
      const w = S * (0.03 + r() * 0.035);
      ctx.save();
      ctx.rotate(a);
      for (const [k, col] of [
        [1, '255,120,35'],
        [0.72, '255,190,90'],
        [0.42, '255,245,215'],
      ] as const) {
        const g = ctx.createLinearGradient(0, 0, len * k, 0);
        g.addColorStop(0, `rgba(${col},0.75)`);
        g.addColorStop(0.5, `rgba(${col},0.45)`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-w * 0.5, -w * k);
        ctx.quadraticCurveTo(len * k * 0.35, -w * k * (1.1 + r() * 0.8), len * k, (r() - 0.5) * w);
        ctx.quadraticCurveTo(len * k * 0.35, w * k * (1.1 + r() * 0.8), -w * 0.5, w * k);
        ctx.fill();
      }
      ctx.restore();
    }
    const core = ctx.createRadialGradient(0, 0, 0, 0, 0, S * 0.15);
    core.addColorStop(0, 'rgba(255,255,245,1)');
    core.addColorStop(0.45, 'rgba(255,232,170,0.85)');
    core.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, S * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
