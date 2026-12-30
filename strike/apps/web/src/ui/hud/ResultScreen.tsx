import { useEffect, useState } from 'react';
import { CASE_POINTS, EMBLEM_FRAMES, isFragMode, MAPS, MODE_NAMES, RANKS, RANK_TIERS, REWARD_BY_ID, SKIN_BY_ID, teamNames, parseRank, SQUADS, matchWon } from '@strike/shared';
import type { ResultMsg } from '../../net/connection';
import { RankBadge, RankProgress } from '../RankBadge';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { useSettings } from '../../settings';
import { Button } from '../common';
import { ItemPic, TokenIcon } from '../vault/Vault';
import { ReportButton } from './Report';
import { SquadTables } from './CurfewHud';
import { NightResult } from './NightResult';
import { NextTier, ShiftResultView } from './ShiftResult';
import { AgainButton } from './Again';
import { DossierGain } from './DossierGain';
import { OnAir } from '../Speech';
import { MapArt } from '../LoadingScreen';
import { rauschen } from '../../game/audio/speech';
import { LevelBadge } from '../PlayerCard';

export function ResultScreen({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.result);
  // letzte Server-Rückmeldung (z. B. „wurde gemeldet“), damit Melden nicht ins Leere geht
  const lastInfo = useHud(game.hud, (s) => [...s.chat].reverse().find((c) => !c.from && (c.kind === 'info' || c.kind === 'warn')));
  const [sent, setSent] = useState<Set<number>>(new Set());
  const toHub = useSettings().home === 'hub';
  const [said, setSaid] = useState<string | null>(null);
  // RAUSCHEN hat zu jedem Ergebnis eine Meinung; Aufstieg und erledigte Aufträge gehen vor
  useEffect(() => {
    if (!r) return;
    const mine = r.result.players.find((p) => p.id === r.you),
      f = r.file;
    const t = setTimeout(() => setSaid(rauschen(f?.ups.length ? 'level' : f?.jobs.some((j) => j.done) ? 'job' : mine && matchWon(r.result, mine) ? 'win' : 'lose', true)), 900);
    return () => clearTimeout(t);
  }, [r]);
  const levels = new Map(useHud(game.hud, (s) => s.roster).map((p) => [p.id, p.lv]));
  // Gegen Bots geht es auf Wunsch gleich weiter; SPERRSTUNDE und LETZTE SCHICHT haben dafür ihre eigenen Knöpfe
  const more = !!r?.offline && !r.friends && !r.night && !r.shift && !!game.conn.again && r.result.mode !== 'practice';
  useEffect(() => {
    if (!more) return;
    const key = (e: KeyboardEvent) => void (e.key === 'Enter' && !e.repeat && !(e.target instanceof HTMLButtonElement) && game.again());
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [game, more]);
  if (!r) return null;
  const canReport = game.canReport;
  const res = r.result;
  const me = res.players.find((p) => p.id === r.you);
  const names = teamNames(res.mode);
  const cf = res.curfew;
  const won = me && matchWon(res, me);
  const draw = cf ? cf.win < 0 : res.winner === 0;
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
                  {levels.get(p.id) !== undefined && <LevelBadge lv={levels.get(p.id)!} size={20} />} {p.name}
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
                    {p.id !== r.you && !p.bot && <ReportButton game={game} pid={p.id} sent={sent.has(p.id)} onSent={() => setSent(new Set(sent).add(p.id))} />}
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
      <header className="res-head">
        <MapArt id={cf ? 'curfew' : res.mapId} />
        <h1 className={draw ? '' : won ? 'win' : 'lose'}>{res.shift ? (res.shift.win ? 'Gerettet' : 'Untergegangen') : draw ? 'Unentschieden' : won ? 'Sieg' : 'Niederlage'}</h1>
        <div className="res-meta">
        {MAPS.find((m) => m.id === res.mapId)?.name ?? res.mapId} · {res.rounds > 0 && !res.shift ? `${res.rounds} ${res.rounds === 1 ? 'Runde' : 'Runden'} · ` : ''}
        {Math.round(res.durationSec / 60)} min · {isFragMode(res.mode) || cf ? `${MODE_NAMES[res.mode]} · ` : ''}{res.ranked ? 'Ranked' : res.mode === 'zombie' ? 'Zombie Escape' : r.friends ? 'Freunde-Spiel' : r.offline ? 'Offline' : 'Unranked'}
        </div>
        {said && <OnAir text={said} />}
      </header>
      {r.file && <DossierGain r={r} file={r.file} />}
      {cf && r.night && <NightResult game={game} night={r.night} res={cf} you={r.you} />}
      {res.shift && r.shift && <ShiftResultView game={game} rep={r.shift} res={res.shift} you={r.you} />}
      {(cf || res.shift) && !r.night && !r.shift && (
        <>
          {r.late && <p className="muted" data-testid="result-late">Du bist spät dazugekommen: Diese Runde zählt nicht für Ruf und Aufträge. Die nächste zählt ganz.</p>}
          {res.shift && <NextTier game={game} />}
          <AgainButton game={game} what={cf ? 'Noch eine Nacht' : 'Noch eine Schicht'} testId="late-again" />
        </>
      )}
      {cf && !r.night && (
        <p className="cf-verdict" style={{ color: SQUADS[cf.win]?.color }}>
          {cf.win >= 0 ? `Trupp ${SQUADS[cf.win].name} hat am meisten herausgeholt.` : 'Kein Trupp hat mehr herausgeholt als die anderen.'}
        </p>
      )}
      {res.ranked && <RankChange r={r} />}
      <SupplyGain r={r} />
      <Unlocks ids={r.unlocks ?? []} offline={!!r.offline} />
      <div className="muted small">
        {r.friends ? 'Freunde-Spiel – zählt nur auf diesem Gerät für Freischaltungen.' : r.offline ? 'Offline-Match – zählt nur auf diesem Gerät für Freischaltungen.' : r.saved === false ? 'Achtung: Das Ergebnis ist noch nicht gespeichert. Der Server versucht es weiter.' : r.saved ? 'Ergebnis gespeichert.' : ''}
      </div>
      {cf ? (
        <SquadTables rows={res.players} you={r.you} res={cf} />
      ) : res.shift ? null : (
        <>
          {table(1)}
          {table(2)}
        </>
      )}
      {canReport && sent.size > 0 && lastInfo && <div className={`report-info ${lastInfo.kind}`} data-testid="report-info">{lastInfo.text}</div>}
      <div className="row-actions res-go">
        {more && <AgainButton game={game} what="Noch ein Match" testId="match-again" />}
        <Button kind={r.night || r.shift || more ? undefined : 'primary'} onClick={() => void game.leave()} testId="result-leave">
          {toHub ? 'Zur Basis' : 'Zum Menü'}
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

/** Nachschub durch dieses Match: Der Balken läuft vom alten zum neuen Stand, volle Balken werden zu Kistenmarken */
function SupplyGain({ r }: { r: ResultMsg }) {
  const [run, setRun] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setRun(true), 350);
    return () => clearTimeout(t);
  }, []);
  if (!r.supply || !r.gain) return null;
  const { points } = r.supply;
  const tokens = Math.ceil((r.gain - points) / CASE_POINTS);
  const from = tokens ? 0 : points - r.gain;
  return (
    <div className={`supply-gain ${tokens ? 'full' : ''}`} data-testid="supply-gain">
      <ItemPic id="case_harbor" />
      <div>
        <b>
          +{r.gain} Nachschub{r.offline || r.friends ? <small> auf diesem Gerät</small> : null}
        </b>
        <span className="supply-bar">
          <i style={{ transform: `scaleX(${(run ? points : from) / CASE_POINTS})` }} />
        </span>
        <span>{tokens ? 'Im Depot wartet eine Kiste auf dich.' : `Noch ${CASE_POINTS - points} bis zur nächsten Kiste.`}</span>
      </div>
      {tokens > 0 && (
        <strong data-testid="supply-tokens">
          <TokenIcon size={34} />+{tokens} {tokens === 1 ? 'Marke' : 'Marken'}
        </strong>
      )}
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
            {frame ? <RankBadge rank={-1} size={44} frame={id} animated={false} /> : <ItemPic id={id} />}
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
