import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { HubStation } from '@strike/shared';
import { Game } from '../../game/Game';
import type { GameConnection } from '../../net/connection';
import { reportError } from '../../errors';
import type { Nav } from '../App';
import { CrashScreen, type Crash } from '../CrashScreen';
import { HubHud } from './HubHud';
import { HubMenu } from './HubMenu';

/**
 * Die Basis: läuft wie ein Match, aber ohne Kampf. Bildschirme (`children`, solange `panel`) liegen über der Szene,
 * die dahinter weiterläuft.
 */
export function HubView({ conn, start, panel, still, nav, onStation, onLeave, onFail, children }: { conn: GameConnection; start?: string; panel: boolean; still: boolean; nav: Nav; onStation: (s: HubStation) => void; onLeave: () => void; onFail: (msg: string) => void; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [crash, setCrash] = useState<Crash | null>(null);
  const cb = useRef({ onStation, onLeave, onFail });
  cb.current = { onStation, onLeave, onFail };
  useEffect(() => {
    let g: Game | null = null;
    try {
      g = new Game(host.current!, conn, { onLeave: () => cb.current.onLeave(), onCrash: setCrash, onStation: (s) => cb.current.onStation(s), hubStart: start });
      setGame(g);
      (window as unknown as { __strike?: Game }).__strike = g;
    } catch (e) {
      console.error(e);
      reportError('webgl', e);
      void conn.leave();
      cb.current.onFail((e as Error).message);
    }
    return () => {
      g?.dispose();
      delete (window as unknown as { __strike?: Game }).__strike;
    };
    // Der Startort gilt nur für das Betreten
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn]);
  // Erst nach dem ersten Bildschirm: Beim Betreten fängt das Spiel die Maus selbst
  const was = useRef(false);
  useEffect(() => {
    if (game && (panel || was.current)) game.hubPanel(panel);
    was.current = panel;
  }, [game, panel]);
  useEffect(() => game?.rest(still), [game, still]);
  return (
    <div className="game-root" ref={host}>
      {crash && <CrashScreen crash={crash} inMatch={false} />}
      {game && !crash && (
        <HubHud game={game}>
          <HubMenu game={game} nav={nav} onOpen={onStation} onQuit={() => void game.leave()} />
        </HubHud>
      )}
      {panel && <div className="hub-panel">{children}</div>}
    </div>
  );
}
