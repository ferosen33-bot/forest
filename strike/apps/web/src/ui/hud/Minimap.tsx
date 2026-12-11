import { useEffect, useRef } from 'react';
import type { MapDef } from '@strike/shared';
import type { Game } from '../../game/Game';

const SIZE = 220;

function renderBase(map: MapDef, scale: number, ox: number, oz: number) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE * 2;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  g.fillStyle = 'rgba(10,14,20,0.75)';
  g.fillRect(0, 0, SIZE, SIZE);
  const px = (x: number) => (x - ox) * scale;
  const pz = (z: number) => (z - oz) * scale;
  // Boden/Gänge: begehbare Flächen hell, hohe Wände dunkel
  const brushes = [...map.brushes].filter((b) => b.mat !== 'clip' && b.style !== 'proxy').sort((a, b) => a.max.y - b.max.y);
  for (const b of brushes) {
    const h = b.max.y - b.min.y;
    const top = b.max.y;
    if (h < 0.3 && top < 0.5) g.fillStyle = 'rgba(120,130,140,0.55)';
    else if (top > 2.6) g.fillStyle = 'rgba(30,34,40,0.95)';
    else g.fillStyle = `rgba(${90 + top * 20},${95 + top * 20},${105 + top * 18},0.85)`;
    g.fillRect(px(b.min.x), pz(b.min.z), Math.max(1, (b.max.x - b.min.x) * scale), Math.max(1, (b.max.z - b.min.z) * scale));
  }
  for (const r of map.ramps) {
    g.fillStyle = 'rgba(140,150,160,0.7)';
    g.fillRect(px(r.min.x), pz(r.min.z), (r.max.x - r.min.x) * scale, (r.max.z - r.min.z) * scale);
  }
  for (const s of map.bombsites) {
    const x = px(s.zone.min.x),
      z = pz(s.zone.min.z),
      w = (s.zone.max.x - s.zone.min.x) * scale,
      h = (s.zone.max.z - s.zone.min.z) * scale;
    g.fillStyle = 'rgba(255,90,60,0.22)';
    g.fillRect(x, z, w, h);
    g.strokeStyle = 'rgba(255,120,80,0.9)';
    g.strokeRect(x, z, w, h);
    g.fillStyle = '#ffb199';
    g.font = 'bold 14px system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s.name, x + w / 2, z + h / 2);
  }
  return c;
}

/** Minimap (Norden oben). Zeigt Mitspieler immer, Gegner nur wenn sie gerade in deinem Sichtfeld sichtbar sind. */
export function Minimap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let base: HTMLCanvasElement | null = null;
    let baseMap: MapDef | null = null;
    let scale = 1,
      ox = 0,
      oz = 0;
    let last = 0;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 66) return;
      last = t;
      const cv = ref.current;
      if (!cv) return;
      const { map, points } = game.minimapData();
      if (!map) return;
      if (map !== baseMap) {
        const w = map.bounds.max.x - map.bounds.min.x,
          d = map.bounds.max.z - map.bounds.min.z;
        scale = (SIZE - 8) / Math.max(w, d);
        ox = map.bounds.min.x - (SIZE / scale - w) / 2;
        oz = map.bounds.min.z - (SIZE / scale - d) / 2;
        base = renderBase(map, scale, ox, oz);
        baseMap = map;
      }
      const g = cv.getContext('2d')!;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, SIZE, SIZE);
      if (base) g.drawImage(base, 0, 0, SIZE, SIZE);
      for (const p of points) {
        const x = (p.x - ox) * scale,
          z = (p.z - oz) * scale;
        g.save();
        g.translate(x, z);
        if (p.kind === 'bomb') {
          g.fillStyle = '#ff3b2f';
          g.fillRect(-4, -3, 8, 6);
          g.restore();
          continue;
        }
        // yaw 0 = -Z (oben); positive yaw dreht nach links
        g.rotate(-p.yaw);
        g.fillStyle = p.kind === 'me' ? '#ffffff' : p.kind === 'mate' ? '#4dc3ff' : p.kind === 'npc' ? '#7dff4d' : '#ff4d4d';
        g.beginPath();
        g.moveTo(0, -6);
        g.lineTo(4, 4);
        g.lineTo(-4, 4);
        g.closePath();
        g.fill();
        g.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return <canvas ref={ref} className="minimap" width={SIZE * 2} height={SIZE * 2} style={{ width: SIZE, height: SIZE }} />;
}
