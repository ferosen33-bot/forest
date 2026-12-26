import { useState } from 'react';
import type { VoteKind, VoteState } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel } from '../../settings';
import { Button } from '../common';
import { useSettings } from '../screens/LoadoutScreen';

const TITLE: Record<VoteKind, (v: VoteState) => string> = {
  kick: (v) => `${v.target} aus dem Match werfen?`,
  surrender: () => 'Aufgeben?',
  timeout: () => 'Taktische Auszeit nehmen?',
};

/** Laufende Abstimmung des Teams unter der Minimap; gestimmt wird mit den Tasten, gelaufen und gezielt wird weiter */
export function VotePanel({ game }: { game: Game }) {
  const v = useHud(game.hud, (s) => s.vote);
  const keys = useSettings().keys;
  if (!v) return null;
  return (
    <div className={`vote ${v.result ?? ''}`} data-testid="vote" role="status">
      <small>{v.result ? (v.result === 'passed' ? 'Angenommen' : 'Abgelehnt') : `${v.by} fragt · ${v.left} s`}</small>
      <b>{TITLE[v.kind](v)}</b>
      <div className="vote-count" aria-label={`${v.yes} von ${v.need} nötigen Ja-Stimmen, ${v.no} Nein`}>
        {Array.from({ length: v.need }, (_, i) => (
          <i key={i} className={i < v.yes ? 'yes' : ''} />
        ))}
        <span>
          {v.yes} von {v.need} Ja{v.no > 0 && ` · ${v.no} Nein`}
        </span>
      </div>
      {v.can && (
        <div className="vote-keys">
          <button onClick={() => game.castVote(true)} data-testid="vote-yes">
            <kbd>{keyLabel(keys.voteYes)}</kbd> Ja
          </button>
          <button onClick={() => game.castVote(false)} data-testid="vote-no">
            <kbd>{keyLabel(keys.voteNo)}</kbd> Nein
          </button>
        </div>
      )}
    </div>
  );
}

/** Warnung kurz vor dem Rauswurf wegen Untätigkeit */
export function IdleWarning({ game }: { game: Game }) {
  const left = useHud(game.hud, (s) => s.idleLeft);
  const ranked = useHud(game.hud, (s) => s.ranked);
  const hub = useHud(game.hud, (s) => s.hub !== null);
  if (!left) return null;
  return (
    <div className="idle-warning" role="alert" data-testid="idle-warning">
      <b>Noch da?</b> Beweg dich – sonst wirst du in {left} s {hub ? 'von der Insel' : 'aus dem Match'} genommen{ranked ? ' (zählt als Abbruch mit Sperre)' : ''}.
    </div>
  );
}

/** Abstimmungen im Pausenmenü (nur online) */
export function VoteMenu({ game }: { game: Game }) {
  const ranked = useHud(game.hud, (s) => s.ranked);
  const offline = useHud(game.hud, (s) => s.offline);
  const mode = useHud(game.hud, (s) => s.mode);
  const you = useHud(game.hud, (s) => s.you);
  const team = useHud(game.hud, (s) => s.team);
  const left = useHud(game.hud, (s) => s.round?.timeouts?.[s.team === 2 ? 1 : 0] ?? 0);
  const running = useHud(game.hud, (s) => !!s.vote && !s.vote.result);
  const roster = useHud(game.hud, (s) => s.roster);
  const [pick, setPick] = useState(false);
  if (offline || !game.conn.callVote) return null;
  const mates = roster.filter((r) => !r.bot && r.id !== you && (mode === 'zombie' || r.team === team));
  const call = (kind: VoteKind, target?: number) => {
    game.conn.callVote!(kind, target);
    game.resume();
  };
  if (!ranked && mates.length < 2) return null; // ein Rauswurf braucht zwei Stimmen
  return (
    <div className="vote-menu" data-testid="vote-menu">
      <div className="muted small">Abstimmung im Team</div>
      <div className="row-actions">
        {ranked && (
          <>
            <Button onClick={() => call('timeout')} disabled={running || !left} testId="vote-timeout">
              Auszeit ({left} übrig)
            </Button>
            <Button onClick={() => call('surrender')} disabled={running} testId="vote-surrender">
              Aufgeben
            </Button>
          </>
        )}
        {mates.length > 1 && (
          <Button onClick={() => setPick(!pick)} disabled={running} testId="vote-kick">
            Spieler rauswerfen
          </Button>
        )}
      </div>
      {pick &&
        mates.map((m) => (
          <div key={m.id} className="voice-mate">
            <span>{m.name}</span>
            <Button onClick={() => call('kick', m.id)}>Abstimmen</Button>
          </div>
        ))}
    </div>
  );
}
