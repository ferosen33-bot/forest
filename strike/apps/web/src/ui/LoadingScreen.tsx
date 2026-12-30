import { useEffect, useRef, useState } from 'react';
import { MODE_NAMES } from '@strike/shared';
import type { Game } from '../game/Game';
import { rauschen } from '../game/audio/speech';
import { useHud } from '../game/hudStore';
import { LoadBar } from './hud/Hud';
import { artOf, placeOf, PLACES, TIPS } from './places';
import { MyCard } from './PlayerCard';
import { OnAir } from './Speech';

/** Bild eines Ortes als Hintergrund; fehlt es, bleibt der dunkle Grund */
export function MapArt({ id, className = '' }: { id: string; className?: string }) {
  const p = PLACES[id];
  return p ? <span className={`map-art ${className}`} style={{ backgroundImage: `url(${artOf(id)})`, ['--tint' as string]: p.tint }} aria-hidden /> : null;
}

/** Ladebildschirm: Bild und Geschichte des Ortes, Ansage von RAUSCHEN, die eigene Karte und ein Tipp */
export function LoadingScreen({ game }: { game: Game }) {
  const map = useHud(game.hud, (s) => s.mapId),
    mode = useHud(game.hud, (s) => s.mode),
    replay = useHud(game.hud, (s) => s.replay);
  const id = mode === 'curfew' ? 'curfew' : map;
  const p = placeOf(map, mode);
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  const [said, setSaid] = useState<string | null>(null);
  const told = useRef('');
  useEffect(() => {
    if (!map || told.current === id || replay) return;
    told.current = id;
    const t = setTimeout(() => setSaid(rauschen(p.cue, true)), 350);
    return () => clearTimeout(t);
  }, [map, id, p, replay]);
  return (
    <div className="load" data-testid="loading" style={{ ['--tint' as string]: p.tint }}>
      <MapArt id={map ? id : ''} className="drift" />
      <div className="load-text">
        <span className="load-mode">{map === 'hub' ? 'Willkommen auf' : replay ? 'Aufzeichnung' : MODE_NAMES[mode]}</span>
        <h1>{map ? p.name : ' '}</h1>
        <span className="load-sub">{map ? p.sub : ''}</span>
        <p className="load-lore">{map ? p.lore : ''}</p>
      </div>
      <div className="load-foot">
        <MyCard small />
        <div className="load-info">
          {said ? <OnAir text={said} /> : <p className="on-air" />}
          <LoadBar game={game} />
          <p className="load-tip">
            <b>Tipp</b> {tip}
          </p>
        </div>
      </div>
    </div>
  );
}
