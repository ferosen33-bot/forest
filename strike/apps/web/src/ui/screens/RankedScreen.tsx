import { useEffect, useRef, useState } from 'react';
import { MAPS } from '@strike/shared';
import { api } from '../../net/api';
import { RankedQueue } from '../../net/connection';
import { audio } from '../../game/audio/audio';
import { account, useAccount } from '../account';
import { Button, Panel, fmtTime, useAsync } from '../common';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';
import { RankBadge, RankLadder, RankProgress } from '../RankBadge';
import { parseRank, RANKS, RANK_TIERS } from '@strike/shared';

const rankColor = (r: string | null | undefined) => {
  const i = parseRank(r);
  return i >= 0 ? RANK_TIERS[RANKS[i].tier].color : undefined;
};

type QState =
  | { s: 'idle' }
  | { s: 'joining' }
  | { s: 'queued'; waiting: number; need: number; waited: number; window: number }
  | { s: 'ready'; until: number; total: number; accepted: number; mapId: string; mine: boolean }
  | { s: 'starting'; mapId: string };

export function RankedScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const cfg = useAsync(() => api.config(), []);
  const [q, setQ] = useState<QState>({ s: 'idle' });
  const [msg, setMsg] = useState('');
  const queue = useRef<RankedQueue | null>(null);
  const [, force] = useState(0);

  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => {
      clearInterval(t);
      void queue.current?.leave();
    };
  }, []);

  const join = async () => {
    setMsg('');
    setQ({ s: 'joining' });
    const rq = new RankedQueue({
      onQueued: () => setQ({ s: 'queued', waiting: 1, need: 0, waited: 0, window: 0 }),
      onStatus: (st) => setQ((o) => (o.s === 'ready' || o.s === 'starting' ? o : { s: 'queued', ...st })),
      onReadyCheck: (c) => {
        audio.uiClick('ready');
        if (document.hidden) document.title = '! Match gefunden';
        setQ({ s: 'ready', until: performance.now() + c.timeout * 1000, total: c.total, accepted: 0, mapId: c.mapId, mine: false });
      },
      onReadyStatus: (r) => setQ((o) => (o.s === 'ready' ? { ...o, accepted: r.accepted, total: r.total } : o)),
      onReadyFailed: (f) => {
        document.title = 'PROJECT STRIKE';
        if (f.you) {
          setQ({ s: 'idle' });
          setMsg(f.error ?? `Match nicht angenommen${f.penaltySec ? ` – Matchmaking-Sperre ${fmtTime(f.penaltySec)}` : ''}`);
          void queue.current?.leave();
          void account.refresh();
        } else {
          setMsg('Ein Mitspieler hat nicht angenommen – du bleibst in der Warteschlange.');
          setQ({ s: 'queued', waiting: 0, need: 0, waited: 0, window: 0 });
        }
      },
      onMatch: (conn, mapId) => {
        document.title = 'PROJECT STRIKE';
        setQ({ s: 'starting', mapId });
        queue.current = null;
        nav.start(conn);
      },
      onError: (m) => {
        setMsg(m);
        setQ({ s: 'idle' });
      },
    });
    queue.current = rq;
    try {
      await rq.join();
    } catch (e) {
      setQ({ s: 'idle' });
      setMsg((e as Error).message);
      queue.current = null;
    }
  };
  const leave = async () => {
    await queue.current?.leave();
    queue.current = null;
    setQ({ s: 'idle' });
  };

  const me = acc.me;
  const teamSize = cfg.data?.rankedTeamSize ?? 5;
  return (
    <Panel title="Ranked 5v5" onBack={() => (void leave(), nav.go('menu'))} wide>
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
              <Button kind="primary" onClick={join} testId="ranked-queue">
                Ranked-Suche starten
              </Button>
            ) : q.s === 'joining' ? (
              <p>Verbinde mit der Warteschlange …</p>
            ) : q.s === 'queued' ? (
              <div data-testid="ranked-searching">
                <p className="big">Suche Match … {fmtTime(q.waited)}</p>
                <p className="muted">
                  In der Warteschlange: {q.waiting} · benötigt: {teamSize * 2} · Suchfenster ±{q.window} Wertungspunkte (wird mit der Zeit größer)
                </p>
                <Button kind="danger" onClick={leave}>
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
                      onClick={() => {
                        queue.current?.accept();
                        setQ({ ...q, mine: true });
                      }}
                      testId="ready-accept"
                    >
                      Annehmen
                    </Button>
                    <Button
                      kind="danger"
                      onClick={() => {
                        queue.current?.decline();
                      }}
                    >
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
              <li>Ranked-Matches enthalten keine Bots. Teams werden nach verdeckter Wertung ausbalanciert; sichtbar ist nur dein Rang.</li>
              <li>Abgelehnte Ready-Checks führen zu steigenden Matchmaking-Sperren.</li>
              <li>Bei Verbindungsabbruch kannst du innerhalb von 2 Minuten wieder beitreten. Wer nicht zurückkehrt, verliert das Match als Abbruch und erhält eine Sperre.</li>
              <li>Fehlt ein Team vollständig, wird das Match zugunsten des verbleibenden Teams gewertet.</li>
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}
