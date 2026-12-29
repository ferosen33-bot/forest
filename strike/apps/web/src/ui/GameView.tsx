import { useEffect, useRef, useState } from 'react';
import { Game } from '../game/Game';
import type { GameConnection } from '../net/connection';
import type { Screen } from './App';
import { reportError } from '../errors';
import { CrashScreen, type Crash } from './CrashScreen';
import { Hud } from './hud/Hud';
import { PauseMenu } from './hud/PauseMenu';
import { ResultScreen } from './hud/ResultScreen';

export function GameView({ conn, onLeave, onAgain, direct }: { conn: GameConnection; onLeave: (to?: Screen) => void; onAgain: (c: GameConnection) => void; direct: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [crash, setCrash] = useState<Crash | null>(null);
  useEffect(() => {
    if (!host.current) return;
    let g: Game | null = null;
    try {
      g = new Game(host.current, conn, { onLeave: (to) => onLeave(to ?? (conn.replay ? 'replays' : undefined)), onCrash: setCrash, onAgain, direct });
      setGame(g);
      (window as unknown as { __strike?: Game }).__strike = g;
    } catch (e) {
      console.error(e);
      reportError('webgl', e);
      setErr((e as Error).message);
      void conn.leave();
    }
    return () => {
      g?.dispose();
      delete (window as unknown as { __strike?: Game }).__strike;
    };
  }, [conn, onLeave, onAgain, direct]);
  return (
    <div className="game-root" ref={host}>
      {err && (
        <div className="fatal">
          <h2>Spiel konnte nicht gestartet werden</h2>
          <p>{err}</p>
          <p className="hint">WebGL2 wird benötigt. Prüfe, ob Hardwarebeschleunigung im Browser aktiviert ist.</p>
          <button className="btn" onClick={() => onLeave()}>
            Zurück
          </button>
        </div>
      )}
      {crash && <CrashScreen crash={crash} inMatch={conn.kind === 'online'} />}
      {game && !crash && (
        <Hud game={game}>
          <PauseMenu game={game} />
          <ResultScreen game={game} />
        </Hud>
      )}
    </div>
  );
}
