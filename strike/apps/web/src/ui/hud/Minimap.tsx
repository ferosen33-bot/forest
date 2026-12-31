import { useEffect, useRef } from 'react';
import { CONTROLS, darkOff, gateStep, type GrenadeKind, type MapDef, worldBounds } from '@strike/shared';
import type { Game } from '../../game/Game';
import { NADE_COLOR } from '../../game/render/nadeOverlay';
import { settings } from '../../settings';
import { drawLevel, LEVEL_DY, RADAR_PPM, UPPER_Y } from './radar';

const SIZE = 220;
const COLOR = { me: '#ffffff', mate: '#4dc3ff', npc: '#7dff4d', enemy: '#ff4d4d', bomb: '#ff3b2f' } as const;

/**
 * Minimap: folgt dem Spieler und dreht mit (beides abschaltbar). Zeigt Mitspieler immer, Gegner nur, wenn sie gerade
 * in deinem Sichtfeld sichtbar sind. Wer auf einer anderen Ebene steht, ist blasser und hat einen Pfeil.
 */
export function Minimap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    let levels: [HTMLCanvasElement, HTMLCanvasElement] | null = null;
    let baseMap: MapDef | null = null;
    let last = 0,
      shown = '';
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (t - last < 33) return;
      last = t;
      const cv = ref.current;
      if (!cv) return;
      const { map, points, place: name, ct } = game.minimapData();
      if (!map) return;
      if (map !== baseMap) {
        levels = [drawLevel(map, 0), drawLevel(map, 1)];
        baseMap = map;
      }
      if (name !== shown && place.current) place.current.textContent = shown = name;
      const { radarZoom, radarRotate } = settings.get();
      const { min, max } = worldBounds(map);
      const me = points.find((p) => p.kind === 'me');
      const follow = !!me && radarZoom > 1.05;
      // Wer mitläuft, sieht überall denselben Maßstab, auch wenn zur Karte noch Gelände gehört
      const span = follow ? map.bounds : { min, max };
      const whole = Math.max(span.max.x - span.min.x, span.max.z - span.min.z);
      // Bildpunkte je Meter; Mitte = Spieler oder Mitte der Map
      const scale = ((SIZE - 8) / whole) * (follow ? radarZoom : 1);
      const cx = follow ? me.x : (min.x + max.x) / 2,
        cz = follow ? me.z : (min.z + max.z) / 2;
      const rot = follow && radarRotate ? me.yaw : 0;
      const g = cv.getContext('2d')!;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.fillStyle = 'rgba(8,12,18,0.72)';
      g.clearRect(0, 0, SIZE, SIZE);
      g.fillRect(0, 0, SIZE, SIZE);
      g.save();
      g.translate(SIZE / 2, SIZE / 2);
      g.rotate(rot);
      const f = scale / RADAR_PPM;
      const up = !!me && me.y > UPPER_Y - 0.4;
      const ox = (min.x - cx) * scale,
        oz = (min.z - cz) * scale;
      levels!.forEach((c, i) => {
        g.globalAlpha = !me || (i === 1) === up ? 1 : i === 1 ? 0.62 : 0.5;
        g.drawImage(c, ox, oz, c.width * f, c.height * f);
      });
      g.globalAlpha = 1;
      const X = (x: number) => (x - cx) * scale,
        Z = (z: number) => (z - cz) * scale;
      for (const { name: n, zone: z } of map.bombsites) {
        const x = X(z.min.x),
          y = Z(z.min.z),
          w = (z.max.x - z.min.x) * scale,
          h = (z.max.z - z.min.z) * scale;
        g.fillStyle = 'rgba(255,90,60,0.2)';
        g.fillRect(x, y, w, h);
        g.strokeStyle = 'rgba(255,120,80,0.9)';
        g.lineWidth = 1;
        g.strokeRect(x, y, w, h);
        g.save();
        g.translate(x + w / 2, y + h / 2);
        g.rotate(-rot);
        g.fillStyle = '#ffd0bf';
        g.font = `bold ${follow ? 18 : 14}px system-ui`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(n, 0, 0);
        g.restore();
      }
      // Curfew: Behälter (hell = noch voll) und das Gleis mit dem Zug
      const cf = map.curfew;
      if (cf) {
        const t = cf.train,
          at = game.trainAt();
        g.strokeStyle = 'rgba(255,209,102,0.35)';
        g.lineWidth = 1.5;
        g.setLineDash([4, 3]);
        g.beginPath();
        g.moveTo(X(t.portal), Z(t.z));
        g.lineTo(X(t.stop + t.length / 2), Z(t.z));
        g.stroke();
        g.setLineDash([]);
        if (at !== null) {
          const a = Math.max(t.portal, at - t.length / 2),
            b = at + t.length / 2;
          if (b > a) {
            g.fillStyle = '#ffd166';
            g.fillRect(X(a), Z(t.z - t.half), (b - a) * scale, t.half * 2 * scale);
          }
        }
        cf.boxes.forEach((b, i) => {
          const h = b.kind === 2 ? 4.4 : b.kind === 1 ? 3.3 : 2.4;
          g.fillStyle = game.boxEmpty(i) ? 'rgba(150,160,175,0.35)' : b.kind === 2 ? '#ffd166' : '#e8c98a';
          g.save();
          g.translate(X(b.pos.x), Z(b.pos.z));
          g.rotate(b.kind === 0 ? 0 : Math.PI / 4);
          g.fillRect(-h, -h, h * 2, h * 2);
          g.restore();
        });
      }
      // Basis: Stationen in ihrer Farbe
      for (const q of map.hub?.stations ?? []) {
        g.fillStyle = `#${q.color.toString(16).padStart(6, '0')}`;
        g.beginPath();
        g.arc(X(q.pos.x), Z(q.pos.z), q.gate ? 4.5 : 3.4, 0, Math.PI * 2);
        g.fill();
      }
      // Lichtschalter: dunkler Bereich
      map.darks?.forEach((q, i) => {
        if (!darkOff(map, ct, i)) return;
        const { min, max } = q.zone;
        g.fillStyle = 'rgba(4,6,18,0.72)';
        g.fillRect(X(min.x), Z(min.z), (max.x - min.x) * scale, (max.z - min.z) * scale);
      });
      // Tore: beide Flügel, grün in der Laibung (offen) bis rot in der Mitte (zu); Rolltor über die ganze Breite,
      // Vorhänge gestrichelt, weil man hindurchgehen kann
      map.gates?.forEach((q, i) => {
        const f = gateStep(ct?.[i]) / CONTROLS.steps,
          roll = q.kind === 'roll',
          half = (q.a1 - q.a0) / 2,
          w = roll && f > 0 ? half : Math.max(0.5, f * half);
        g.setLineDash(q.kind === 'veil' ? [3, 2] : []);
        g.strokeStyle = f >= 1 ? '#ff5a40' : f > 0 ? '#ffb020' : '#3affa0';
        g.lineWidth = Math.max(2.5, scale * 0.9);
        g.beginPath();
        for (const [a, b] of [[q.a0, q.a0 + w], [q.a1 - w, q.a1]])
          if (q.axis === 'x') g.moveTo(X(a), Z(q.c)), g.lineTo(X(b), Z(q.c));
          else g.moveTo(X(q.c), Z(a)), g.lineTo(X(q.c), Z(b));
        g.stroke();
      });
      g.setLineDash([]);
      const nades = game.nades;
      if (nades) {
        const dot = (p: { x: number; z: number }, r: number, kind: GrenadeKind, fill: boolean) => {
          g.beginPath();
          g.arc(X(p.x), Z(p.z), r, 0, Math.PI * 2);
          g.fillStyle = g.strokeStyle = NADE_COLOR[kind];
          g.lineWidth = 1.6;
          if (fill) g.fill();
          else g.stroke();
        };
        for (const o of nades.spots) dot(o.from, o.site ? 2.6 : 3.6, o.kind, true);
        if (nades.target) dot(nades.target, 5, nades.kind, false);
      }
      if (me) {
        // Sichtfeld
        g.save();
        g.translate(X(me.x), Z(me.z));
        g.rotate(-me.yaw);
        const grad = g.createRadialGradient(0, 0, 4, 0, 0, 62);
        grad.addColorStop(0, 'rgba(255,255,255,0.28)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, 62, -Math.PI / 2 - 0.78, -Math.PI / 2 + 0.78);
        g.fill();
        g.restore();
      }
      const R = SIZE / 2 - 7;
      for (const p of points) {
        let x = X(p.x),
          z = Z(p.z);
        // außerhalb des Ausschnitts: am Rand festhalten (nur Mitspieler und Bombe)
        const c = Math.cos(rot),
          s = Math.sin(rot);
        const sx = x * c - z * s,
          sz = x * s + z * c;
        const m = Math.max(Math.abs(sx), Math.abs(sz));
        if (m > R) {
          if (p.kind === 'npc') continue;
          x *= R / m;
          z *= R / m;
        }
        const dy = me ? p.y - me.y : 0;
        const other = p.kind !== 'me' && Math.abs(dy) > LEVEL_DY;
        g.save();
        g.translate(x, z);
        g.globalAlpha = other ? 0.72 : 1;
        g.fillStyle = p.kind === 'me' ? COLOR.me : (p.color ?? COLOR[p.kind]);
        if (other) {
          // Pfeil nach oben/unten, immer aufrecht
          g.save();
          g.rotate(-rot);
          const d = dy > 0 ? -1 : 1;
          g.beginPath();
          g.moveTo(7, d * 5);
          g.lineTo(10.5, 0);
          g.lineTo(3.5, 0);
          g.closePath();
          g.fill();
          g.restore();
        }
        if (p.kind === 'bomb') {
          g.rotate(-rot);
          g.fillRect(-4, -3, 8, 6);
          g.restore();
          continue;
        }
        // yaw 0 = −Z (oben); positive yaw dreht nach links
        g.rotate(-p.yaw);
        g.strokeStyle = 'rgba(0,0,0,0.75)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(0, -6.5);
        g.lineTo(4.6, 4.6);
        g.lineTo(0, 2.6);
        g.lineTo(-4.6, 4.6);
        g.closePath();
        g.stroke();
        g.fill();
        g.restore();
      }
      g.restore();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return (
    <>
      <canvas ref={ref} className="minimap" width={SIZE * 2} height={SIZE * 2} style={{ width: SIZE, height: SIZE }} />
      <div ref={place} className="place" data-testid="place" />
    </>
  );
}
