import { useEffect, useRef } from 'react';
import { getMap, worldBounds, type HubStation } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { Button } from '../common';
import { drawLevel } from '../hud/radar';
import { Players } from '../hud/PauseMenu';
import { desktop } from '../../desktop';
import type { Nav } from '../App';
import { cssColor } from './HubHud';
import { curfewStation } from './GateScreen';

/** Schnellwahl in sinnvoller Reihenfolge; alles hier steht auch als Ort auf der Insel */
/** Stationsschilder stehen in Großbuchstaben, in der Liste nur die Anfangsbuchstaben groß */
const titleCase = (n: string) => n.toLowerCase().replace(/(^|[ -])\p{L}/gu, (c) => c.toUpperCase());
const GROUPS: { name: string; ids: string[] }[] = [
  { name: 'Play', ids: ['blacktide', 'curfew', 'ranked', 'unranked', 'ze_outbreak', 'training', 'tutorial', 'nades'] },
  { name: 'Gear', ids: ['weapons', 'cases', 'outfit'] },
  { name: 'Social', ids: ['friends', 'leaderboard', 'profile', 'stats', 'replays', 'info'] },
];
const LABEL: Record<string, string> = { blacktide: 'Last Shift', curfew: 'Curfew', ranked: 'Ranked 5v5', unranked: 'Unranked & Bots', ze_outbreak: 'Zombie Escape', weapons: 'Armory', cases: 'Depot', outfit: 'Atelier', friends: 'Squad Up', info: 'Info Desk' };

/** Inselkarte: Klick auf einen Ort bringt einen hin; die Liste daneben öffnet ihn sofort */
export function HubMenu({ game, nav, onOpen, onQuit }: { game: Game; nav: Nav; onOpen: (s: HubStation) => void; onQuit: () => void }) {
  const open = useHud(game.hud, (s) => s.menuOpen);
  const loading = useHud(game.hud, (s) => s.loading);
  const panel = useHud(game.hud, (s) => s.hub?.open);
  if (!open || loading || panel) return null;
  const stations = getMap('hub').hub!.stations;
  return (
    <div className="hub-menu" data-testid="hub-menu">
      <div className="hub-map-box">
        <IslandMap game={game} stations={stations} />
        <p className="hint">Klick auf einen Ort: Du bist sofort dort.</p>
      </div>
      <div className="hub-side">
        <Button kind="primary" onClick={() => game.hubMap(false)} testId="hub-resume">
          Weiterlaufen
        </Button>
        {GROUPS.map((g) => (
          <section key={g.name}>
            <h3>{g.name}</h3>
            <div className="hub-quick">
              {g.ids.map((id) => {
                const s = id === 'curfew' ? curfewStation() : stations.find((q) => q.id === id);
                return (
                  s && (
                    <button key={id} className="hub-q" style={{ ['--c' as string]: cssColor(s.color) }} onClick={() => onOpen(s)} title={s.hint} data-testid={`quick-${id}`}>
                      {LABEL[id] ?? titleCase(s.name)}
                    </button>
                  )
                );
              })}
            </div>
          </section>
        ))}
        <Players game={game} />
        <div className="hub-foot">
          <Button onClick={() => nav.go('settings')} testId="hub-settings">
            Einstellungen
          </Button>
          <Button kind="ghost" onClick={onQuit} testId="hub-quit">
            Basis verlassen
          </Button>
          {desktop && (
            <Button kind="danger" onClick={() => desktop?.quit()} testId="hub-exit">
              Spiel beenden
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function IslandMap({ game, stations }: { game: Game; stations: HubStation[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dots = useRef<HTMLCanvasElement>(null);
  const map = getMap('hub');
  const { min, max } = worldBounds(map);
  const w = max.x - min.x,
    h = max.z - min.z;
  useEffect(() => {
    const c = ref.current!,
      g = c.getContext('2d')!;
    const [low, up] = [drawLevel(map, 0), drawLevel(map, 1)];
    c.width = low.width;
    c.height = low.height;
    g.shadowColor = 'rgba(90,220,255,0.5)';
    g.shadowBlur = 26;
    g.drawImage(low, 0, 0);
    g.shadowBlur = 0;
    g.globalAlpha = 0.75;
    g.drawImage(up, 0, 0);
  }, [map]);
  // Wer gerade wo läuft
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = dots.current;
      if (!c) return;
      const k = c.clientWidth * devicePixelRatio;
      if (c.width !== k) c.width = c.height = k;
      const g = c.getContext('2d')!,
        f = k / w;
      g.clearRect(0, 0, k, k);
      for (const p of game.minimapData().points) {
        g.save();
        g.translate((p.x - min.x) * f, (p.z - min.z) * f);
        g.rotate(-p.yaw);
        g.scale(devicePixelRatio, devicePixelRatio);
        g.fillStyle = p.kind === 'me' ? '#fff' : (p.color ?? '#7fe6ff');
        g.strokeStyle = 'rgba(0,0,0,0.8)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(0, -9);
        g.lineTo(6, 6);
        g.lineTo(0, 3);
        g.lineTo(-6, 6);
        g.closePath();
        g.stroke();
        g.fill();
        g.restore();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game, min.x, min.z, w]);
  return (
    <div className="hub-map" style={{ ['--ratio' as string]: w / h }}>
      <canvas ref={ref} />
      {map.hub!.spots.map((s) => (
        <button key={s.id} className="hub-pin spot" style={{ left: `${((s.arrive.pos.x - min.x) / w) * 100}%`, top: `${((s.arrive.pos.z - min.z) / h) * 100}%` }} onClick={() => game.travel(s.id)} title={s.hint.de} data-testid={`travel-${s.id}`}>
          <i />
          <span>{s.name}</span>
        </button>
      ))}
      {stations.map((s) => {
        const x = ((s.pos.x - min.x) / w) * 100,
          y = ((s.pos.z - min.z) / h) * 100;
        // Seite nach der Lage in der Stadt: Am Rand stehen die Namen neben der Karte, in den engen Reihen oben schräg darüber
        const u = (s.pos.x - map.bounds.min.x) / (map.bounds.max.x - map.bounds.min.x),
          v = (s.pos.z - map.bounds.min.z) / (map.bounds.max.z - map.bounds.min.z);
        const side = v < 0.18 && Math.abs(u - 0.5) > 0.15 ? 'up' : u > 0.88 || (v > 0.8 && u > 0.6) ? 'right' : u > 0.6 || u < 0.12 ? 'left' : '';
        return (
          <button key={s.id} className={`hub-pin ${side}`} style={{ left: `${x}%`, top: `${y}%`, ['--c' as string]: cssColor(s.color) }} onClick={() => game.travel(s.id)} data-testid={`travel-${s.id}`}>
            <i />
            <span>{s.name}</span>
          </button>
        );
      })}
      <canvas ref={dots} className="hub-dots" />
    </div>
  );
}
