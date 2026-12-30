import { isFragMode, SHIFT, teamNames, type RosterEntry, type Team } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { RankBadge } from '../RankBadge';
import { parseRank } from '@strike/shared';
import { LevelBadge } from '../PlayerCard';
import { SquadTables } from './CurfewHud';

export function TeamTable({ rows, team, label, you, showMoney, points = 'Punkte' }: { rows: RosterEntry[]; team: Team; label: string; you: number; showMoney: boolean; points?: string }) {
  const sorted = rows.filter((r) => r.team === team).sort((a, b) => b.score - a.score || b.kills - a.kills);
  return (
    <div className={`sb-team t${team}`}>
      <h3>
        {label} <span className="muted">({sorted.length})</span>
      </h3>
      <table className="table">
        <thead>
          <tr>
            <th>Spieler</th>
            {showMoney && <th>Geld</th>}
            <th>K</th>
            <th>A</th>
            <th>T</th>
            <th>HS</th>
            <th>Schaden</th>
            <th>MVP</th>
            <th>{points}</th>
            <th>Ping</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className={`${r.id === you ? 'me' : ''} ${r.alive ? '' : 'dead'} ${r.connected ? '' : 'dc'}`}>
              <td>
                {r.lv !== undefined && <LevelBadge lv={r.lv} size={20} />} {r.name}
                {r.bot && <span className="badge">BOT</span>}
                {!r.connected && <span className="badge warn">getrennt</span>}
                {r.fr ? <RankBadge rank={r.rank && parseRank(r.rank) >= 0 ? r.rank : -1} size={26} animated={false} className="sb-rank" frame={r.fr} /> : r.rank && (parseRank(r.rank) >= 0 ? <RankBadge rank={r.rank} size={18} animated={false} className="sb-rank" /> : <span className="muted"> {r.rank}</span>)}
              </td>
              {showMoney && <td>{r.money >= 0 ? `$${r.money}` : ''}</td>}
              <td>{r.kills}</td>
              <td>{r.assists}</td>
              <td>{r.deaths}</td>
              <td>{r.hs}</td>
              <td>{r.damage}</td>
              <td>{r.mvps || ''}</td>
              <td>{r.score}</td>
              <td>{r.bot ? 'BOT' : r.ping}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Scoreboard({ game }: { game: Game }) {
  const roster = useHud(game.hud, (s) => s.roster);
  const mode = useHud(game.hud, (s) => s.mode);
  const you = useHud(game.hud, (s) => s.you);
  const myTeam = useHud(game.hud, (s) => s.team);
  const score = useHud(game.hud, (s) => s.round?.score);
  const mapName = useHud(game.hud, (s) => s.mapName);
  const server = useHud(game.hud, (s) => s.serverName || s.connLabel);
  const names = teamNames(mode);
  const money = mode !== 'zombie' && !isFragMode(mode);
  const points = mode === 'armsrace' ? 'Stufe' : undefined;
  const curfew = mode === 'curfew';
  const res = useHud(game.hud, (s) => s.round?.cf?.res);
  const wave = useHud(game.hud, (s) => s.round?.sf?.wave);
  const shift = mode === 'shift';
  const spect = roster.filter((r) => r.team === 0);
  return (
    <div className="scoreboard" data-testid="scoreboard">
      <div className="sb-head">
        <span>{mapName}</span>
        <span className="big">
          {curfew ? 'Sperrstunde' : shift ? `Welle ${wave || 1} von ${SHIFT.waves}` : score ? `${score[0]} : ${score[1]}` : ''}
        </span>
        <span className="muted">{server}</span>
      </div>
      {curfew ? (
        <SquadTables rows={roster} you={you} res={res} />
      ) : (
        <>
      <TeamTable rows={roster} team={1} label={names[1]} you={you} showMoney={myTeam === 1 && money} points={points} />
      {!shift && <TeamTable rows={roster} team={2} label={names[2]} you={you} showMoney={myTeam === 2 && money} points={points} />}
        </>
      )}
      {spect.length > 0 && <div className="muted">Zuschauer: {spect.map((s) => s.name).join(', ')}</div>}
    </div>
  );
}
