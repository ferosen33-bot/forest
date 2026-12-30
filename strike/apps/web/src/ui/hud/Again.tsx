import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { Button, Spinner } from '../common';

/** Noch eine Runde: allein sofort, mit anderen als Zusage, damit alle gemeinsam im selben Raum weiterspielen */
export function AgainButton({ game, what, testId }: { game: Game; what: string; testId: string }) {
  const a = useHud(game.hud, (s) => s.again),
    { yes, busy, error } = useHud(game.hud, (s) => s.agreed);
  const live = !!a?.live;
  return (
    <div className="nr-again">
      <Button kind="primary" disabled={busy || (yes && !live)} onClick={() => void game.again()} testId={testId}>
        {busy ? (
          <Spinner />
        ) : yes && !live ? (
          'Du bist dabei'
        ) : (
          <>
            {live ? 'Jetzt einsteigen' : what} <kbd>Enter</kbd>
          </>
        )}
      </Button>
      {error ? (
        <span className="error">{error}</span>
      ) : a && (live || a.of > 1) ? (
        <span className="muted" data-testid="again-state">
          {a.full ? 'Gerade ist kein Platz frei. Versuch es gleich noch einmal.' : live ? 'Die anderen spielen schon.' : `${a.n} von ${a.of} wollen weiter${a.left ? ` · Start in ${a.left} s` : ''}`}
        </span>
      ) : null}
    </div>
  );
}
