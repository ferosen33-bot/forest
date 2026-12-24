import { useEffect, useState } from 'react';
import { MAPS } from '@strike/shared';
import { api } from '../../net/api';
import { group } from '../../net/group';
import { ranked } from '../../net/ranked';
import { useAccount } from '../account';
import { useGroupLock } from '../GroupBox';
import { Button, Panel, fmtTime, useAsync } from '../common';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';
import { RankBadge, RankLadder, RankProgress } from '../RankBadge';
import { parseRank, RANKS, RANK_TIERS } from '@strike/shared';

const rankColor = (r: string | null | undefined) => {
  const i = parseRank(r);
  return i >= 0 ? RANK_TIERS[RANKS[i].tier].color : undefined;
};

export function RankedScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const cfg = useAsync(() => api.config(), []);
  const { q, msg } = ranked.use();
  const party = group.use().state;
  const lock = useGroupLock();
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);
  const n = party?.members.length ?? 1;
  const join = () => (group.together ? group.searchRanked() : void ranked.start().catch(() => {}));

  const me = acc.me;
  const teamSize = cfg.data?.rankedTeamSize ?? 5;
  return (
    <Panel title="Ranked 5v5" onBack={() => nav.go('menu')} wide>
      {acc.server !== 'online' ? (
        <p className="error">Server nicht erreichbar.</p>
      ) : !me || me.user.guest ? (
        <div className="center-box">
          <p>Ranked erfordert ein registriertes Konto (Schutz vor Smurfs und Wegwerfkonten).</p>
          <LoginForm onDone={() => undefined} onError={nav.error} />
        </div>
      ) : (
        <div className="ranked">
          <div className="rank-card signal">
            <div className="rank-label">Dein Rang</div>
            <RankBadge rank={me.placement || !me.rank ? -1 : me.rank} size={104} />
            <div className="rank-name" data-testid="rank-name" style={{ color: rankColor(me.placement ? null : me.rank) }}>
              {me.placement || !me.rank ? 'Unplatziert' : me.rank}
            </div>
            {me.placement ? (
              <div className="muted">
                Platzierungsspiele: {me.placement.played} / {me.placement.of} – danach wird dein Signal-Rang sichtbar
              </div>
            ) : (
              me.rankProgress != null && (
                <div style={{ ['--rank-color' as string]: rankColor(me.rank) }} className="rank-progress-wrap">
                  <RankProgress value={me.rankProgress} next={me.rankNext} />
                </div>
              )
            )}
            <RankLadder current={me.placement ? -1 : parseRank(me.rank)} />
            <div className="muted">Ranked-Matches: {me.rankedMatches}</div>
            {me.abandons > 0 && <div className="warn">Abbrüche: {me.abandons}</div>}
          </div>
          <div className="queue-box">
            {me.penalty && me.penalty.until > Date.now() ? (
              <p className="error">
                {me.penalty.reason} – gesperrt bis {new Date(me.penalty.until).toLocaleString('de-DE')}
              </p>
            ) : q.s === 'idle' ? (
              <>
                <Button kind="primary" onClick={join} disabled={!!lock} testId="ranked-queue">
                  {n > 1 ? `Zusammen suchen (${n} Spieler)` : 'Ranked-Suche starten'}
                </Button>
                {lock && <p className="muted">{lock}</p>}
              </>
            ) : q.s === 'joining' ? (
              <p>Verbinde mit der Warteschlange …</p>
            ) : q.s === 'queued' ? (
              <div data-testid="ranked-searching">
                <p className="big">Suche Match … {fmtTime(q.waited)}</p>
                <p className="muted">
                  In der Warteschlange: {q.waiting} · benötigt: {teamSize * 2} · Suchfenster ±{q.window} Wertungspunkte (wird mit der Zeit größer)
                </p>
                <Button kind="danger" onClick={() => void ranked.stop()}>
                  Suche abbrechen
                </Button>
              </div>
            ) : q.s === 'ready' ? (
              <div className="ready-check" data-testid="ready-check">
                <p className="big">Match gefunden!</p>
                <p>Map: {MAPS.find((m) => m.id === q.mapId)?.name ?? q.mapId}</p>
                <p>
                  Angenommen: {q.accepted} / {q.total} · {Math.max(0, Math.ceil((q.until - performance.now()) / 1000))} s
                </p>
                {!q.mine ? (
                  <div className="row-actions">
                    <Button
                      kind="primary"
                      onClick={() => ranked.accept()}
                      testId="ready-accept"
                    >
                      Annehmen
                    </Button>
                    <Button kind="danger" onClick={() => ranked.decline()}>
                      Ablehnen
                    </Button>
                  </div>
                ) : (
                  <p>Warte auf andere Spieler …</p>
                )}
              </div>
            ) : (
              <p>Match startet …</p>
            )}
            {msg && <p className="warn">{msg}</p>}
          </div>
          <div className="rules">
            <h3>Regeln</h3>
            <ul>
              <li>
                {teamSize}v{teamSize}, Erster mit 13 Runden gewinnt (Halbzeit nach 12). Wirtschaft, Kaufphase, Bombe mit zwei Zonen.
              </li>
              <li>Siege zählen am meisten, dazu dein Anteil am Teamschaden. Die ersten 25 Matches einer Saison bewegen deine Wertung stärker.</li>
              <li>Ranked-Matches enthalten keine Bots. Teams werden nach verdeckter Wertung ausbalanciert; sichtbar ist nur dein Rang.</li>
              <li>
                Gruppen bis {teamSize} Spieler sind möglich und bleiben im selben Team. Sie zählen etwas stärker als Einzelspieler, damit möglichst Gruppe gegen Gruppe spielt.
              </li>
              <li>Abgelehnte Ready-Checks führen zu steigenden Matchmaking-Sperren.</li>
              <li>Bei Verbindungsabbruch kannst du innerhalb von 2 Minuten wieder beitreten. Wer nicht zurückkehrt, verliert das Match als Abbruch und erhält eine Sperre.</li>
              <li>Fehlt ein Team vollständig, wird das Match zugunsten des verbleibenden Teams gewertet.</li>
              <li>Wer länger untätig ist, wird nach einer Warnung aus dem Match genommen. Das zählt wie ein Verlassen.</li>
              <li>
                Im Spielmenü (Esc) kann dein Team abstimmen: Auszeit (2 je Match, 30 Sekunden, ab der nächsten Kaufphase), Aufgeben (ab Runde 6 und nur einstimmig) und Rauswurf (alle übrigen müssen zustimmen, eine
                Gruppe allein reicht nicht).
              </li>
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}
