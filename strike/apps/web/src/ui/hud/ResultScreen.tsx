import { MAPS, TEAM_NAMES } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { Button } from '../common';

export function ResultScreen({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.result);
  if (!r) return null;
  const res = r.result;
  const me = res.players.find((p) => p.id === r.you);
  const names = res.mode === 'zombie' ? TEAM_NAMES.zombie : TEAM_NAMES.bomb;
  const won = me && res.winner !== 0 && me.team === res.winner;
  const draw = res.winner === 0;
  const table = (team: 1 | 2) => (
    <div className={`sb-team t${team}`}>
      <h3>
        {names[team]} – {team === 1 ? res.score[0] : res.score[1]}
      </h3>
      <table className="table">
        <thead>
          <tr>
            <th>Spieler</th>
            <th>K</th>
            <th>T</th>
            <th>A</th>
            <th>HS</th>
            <th>Schaden</th>
            <th>Trefferquote</th>
            <th>MVP</th>
          </tr>
        </thead>
        <tbody>
          {res.players
            .filter((p) => p.team === team)
            .sort((a, b) => b.kills - a.kills)
            .map((p) => (
              <tr key={p.id} className={p.id === r.you ? 'me' : ''}>
                <td>
                  {p.name}
                  {p.bot && <span className="badge">BOT</span>}
                  {p.abandoned && <span className="badge warn">Abbruch</span>}
                </td>
                <td>{p.kills}</td>
                <td>{p.deaths}</td>
                <td>{p.assists}</td>
                <td>{p.hs}</td>
                <td>{p.damage}</td>
                <td>{p.shots ? `${Math.round((p.hits / p.shots) * 100)} %` : '–'}</td>
                <td>{p.mvps || ''}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="result" data-testid="result">
      <h1 className={draw ? '' : won ? 'win' : 'lose'}>{draw ? 'Unentschieden' : won ? 'Sieg' : 'Niederlage'}</h1>
      <div className="muted">
        {MAPS.find((m) => m.id === res.mapId)?.name ?? res.mapId} · {res.rounds > 0 ? `${res.rounds} Runden · ` : ''}
        {Math.round(res.durationSec / 60)} min · {res.ranked ? 'Ranked' : res.mode === 'zombie' ? 'Zombie Escape' : r.friends ? 'Freunde-Spiel' : r.offline ? 'Offline' : 'Unranked'}
      </div>
      {res.ranked && (
        <div className="rank-change" data-testid="rank-change">
          {r.placement ? (
            <div>{r.placement}</div>
          ) : (
            <div>
              Rang: {r.rankBefore} {r.rankAfter && r.rankAfter !== r.rankBefore ? `→ ${r.rankAfter}` : ''}{' '}
              <span className={r.mmrChange}>{r.mmrChange === 'up' ? '▲ Wertung gestiegen' : r.mmrChange === 'down' ? '▼ Wertung gesunken' : '• unverändert'}</span>
            </div>
          )}
        </div>
      )}
      <div className="muted small">
        {r.friends ? 'Freunde-Spiel – wird nicht gespeichert.' : r.offline ? 'Offline-Match – wird nicht gespeichert.' : r.saved === false ? 'Achtung: Ergebnis konnte nicht gespeichert werden.' : r.saved ? 'Ergebnis gespeichert.' : ''}
      </div>
      {table(1)}
      {table(2)}
      <div className="row-actions">
        <Button kind="primary" onClick={() => void game.leave()} testId="result-leave">
          Zum Menü
        </Button>
        {res.mode === 'zombie' && !r.offline && <span className="muted">Nächste Runde startet in Kürze auf einer neuen Map …</span>}
      </div>
    </div>
  );
}
