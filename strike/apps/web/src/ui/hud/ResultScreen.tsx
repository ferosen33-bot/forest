import { EMBLEM_FRAMES, REWARD_BY_ID, SKIN_BY_ID } from '@strike/shared';
import { useState } from 'react';
import { isFragMode, MAPS, MODE_NAMES, RANKS, RANK_TIERS, REPORT_REASONS, TEAM_NAMES, parseRank, type ReportReasonId } from '@strike/shared';
import type { ResultMsg } from '../../net/connection';
import { RankBadge, RankProgress } from '../RankBadge';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { Button } from '../common';

export function ResultScreen({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.result);
  // letzte Server-Rückmeldung (z. B. „wurde gemeldet“), damit Melden nicht ins Leere geht
  const lastInfo = useHud(game.hud, (s) => [...s.chat].reverse().find((c) => !c.from && (c.kind === 'info' || c.kind === 'warn')));
  const [reportFor, setReportFor] = useState<number | null>(null);
  const [sent, setSent] = useState<Set<number>>(new Set());
  if (!r) return null;
  const canReport = game.canReport;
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
            {canReport && <th />}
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
                {canReport && (
                  <td className="report-cell">
                    {p.id === r.you || p.bot ? null : sent.has(p.id) ? (
                      <span className="muted small">gemeldet</span>
                    ) : reportFor === p.id ? (
                      <span className="report-pick" data-testid="report-pick">
                        {(Object.keys(REPORT_REASONS) as ReportReasonId[]).map((k) => (
                          <button
                            key={k}
                            className="btn ghost small"
                            onClick={() => {
                              game.report(p.id, k);
                              setSent(new Set(sent).add(p.id));
                              setReportFor(null);
                            }}
                          >
                            {REPORT_REASONS[k]}
                          </button>
                        ))}
                        <button className="btn ghost small" onClick={() => setReportFor(null)}>
                          ✕
                        </button>
                      </span>
                    ) : (
                      <button className="btn ghost small" data-testid={`report-${p.id}`} onClick={() => setReportFor(p.id)} title="Spieler melden">
                        Melden
                      </button>
                    )}
                  </td>
                )}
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
        {Math.round(res.durationSec / 60)} min · {isFragMode(res.mode) ? `${MODE_NAMES[res.mode]} · ` : ''}{res.ranked ? 'Ranked' : res.mode === 'zombie' ? 'Zombie Escape' : r.friends ? 'Freunde-Spiel' : r.offline ? 'Offline' : 'Unranked'}
      </div>
      {res.ranked && <RankChange r={r} />}
      <Unlocks ids={r.unlocks ?? []} offline={!!r.offline} />
      <div className="muted small">
        {r.friends ? 'Freunde-Spiel – zählt nur auf diesem Gerät für Freischaltungen.' : r.offline ? 'Offline-Match – zählt nur auf diesem Gerät für Freischaltungen.' : r.saved === false ? 'Achtung: Ergebnis konnte nicht gespeichert werden.' : r.saved ? 'Ergebnis gespeichert.' : ''}
      </div>
      {table(1)}
      {table(2)}
      {canReport && sent.size > 0 && lastInfo && <div className={`report-info ${lastInfo.kind}`} data-testid="report-info">{lastInfo.text}</div>}
      <div className="row-actions">
        <Button kind="primary" onClick={() => void game.leave()} testId="result-leave">
          Zum Menü
        </Button>
        {game.conn.recorded ? (
          <Button onClick={() => void game.leave('replays')} testId="result-replay">
            Aufzeichnung ansehen
          </Button>
        ) : null}
        {res.mode === 'zombie' && !r.offline && <span className="muted">Nächste Runde startet in Kürze auf einer neuen Map …</span>}
      </div>
    </div>
  );
}

/** Durch dieses Match freigeschaltete Skins und Rahmen */
function Unlocks({ ids, offline }: { ids: string[]; offline: boolean }) {
  if (!ids.length) return null;
  return (
    <div className="unlocks" data-testid="unlocks">
      <b>Freigeschaltet{offline ? ' (auf diesem Gerät)' : ''}</b>
      {ids.map((id) => {
        const skin = SKIN_BY_ID[id];
        const frame = EMBLEM_FRAMES.find((f) => f.id === id);
        return (
          <span key={id} className="unlock">
            {frame ? <RankBadge rank={-1} size={44} frame={id} animated={false} /> : <i className="chip" style={{ background: `linear-gradient(135deg, ${(skin?.colors ?? []).map((c) => `#${c.toString(16).padStart(6, '0')}`).join(', ')})` }} />}
            <span>
              {frame ? `Rahmen „${frame.name}“` : `Skin „${skin?.name}“`}
              <small>{REWARD_BY_ID[id]?.goal}</small>
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** Rangänderung nach einem Ranked-Match: Emblem vorher → nachher, Banner bei Auf-/Abstieg, Fortschrittsbalken. */
function RankChange({ r }: { r: ResultMsg }) {
  if (r.placement) {
    return (
      <div className="rank-change signal" data-testid="rank-change">
        <RankBadge rank={-1} size={64} />
        <div>{r.placement}</div>
      </div>
    );
  }
  const before = parseRank(r.rankBefore);
  const after = parseRank(r.rankAfter ?? r.rankBefore);
  const changed = r.rankAfter && r.rankAfter !== r.rankBefore;
  const up = changed && after > before;
  const firstRank = before < 0 && after >= 0; // Platzierung gerade abgeschlossen
  const color = after >= 0 ? RANK_TIERS[RANKS[after].tier].color : undefined;
  const next = after >= 0 && after < RANKS.length - 1 ? RANKS[after + 1].name : null;
  return (
    <div className="rank-change signal" data-testid="rank-change" style={{ ['--rank-color' as string]: color }}>
      {firstRank ? (
        <div className="rc-banner up">Rang freigeschaltet</div>
      ) : changed ? (
        <div className={`rc-banner ${up ? 'up' : 'down'}`}>{up ? 'Rangaufstieg' : 'Rangabstieg'}</div>
      ) : null}
      <div className="rc-row">
        {changed && !firstRank && (
          <>
            <RankBadge rank={before} size={56} animated={false} />
            <span className="rc-arrow">→</span>
          </>
        )}
        <span className={changed ? 'rc-new' : ''}>
          <RankBadge rank={after >= 0 ? after : (r.rankAfter ?? r.rankBefore)} size={changed ? 84 : 64} showName />
        </span>
      </div>
      {r.progressAfter !== undefined && (
        <RankProgress value={r.progressAfter} from={changed || r.progressBefore === undefined ? (up || firstRank ? 0 : 1) : r.progressBefore} next={next} />
      )}
      <span className={r.mmrChange}>{r.mmrChange === 'up' ? '▲ Wertung gestiegen' : r.mmrChange === 'down' ? '▼ Wertung gesunken' : '• unverändert'}</span>
    </div>
  );
}
