import { useEffect, useState } from 'react';
import { GAME, TEAM_NAMES, type RosterEntry } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel } from '../../settings';
import { fmtTime } from '../common';
import { useSettings } from '../screens/LoadoutScreen';

const MARK: Record<string, string> = { plant: 'Bombe gelegt', boom: 'Explosion', defuse: 'Entschärft' };
const VIEWS = [
  ['first', 'Ich-Ansicht'],
  ['shoulder', 'Schulterblick'],
  ['free', 'Freie Kamera'],
] as const;

/** Bedienung einer Aufzeichnung: Zeitleiste mit Runden, Tempo, Spieler, Ansicht. Alles geht auch über die Tastatur. */
export function ReplayBar({ game }: { game: Game }) {
  const rp = game.conn.replay!;
  const [, tick] = useState(0);
  const roster = useHud(game.hud, (s) => s.roster);
  const vit = useHud(game.hud, (s) => s.vit);
  const watched = useHud(game.hud, (s) => s.spec?.id);
  const locked = useHud(game.hud, (s) => s.pointerLocked);
  const jump = keyLabel(useSettings().keys.jump);
  const players = roster.filter((r) => r.team !== 0).sort((a, b) => a.team - b.team || a.id - b.id);

  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 100);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const does: Record<string, () => void> = {
        KeyP: () => rp.toggle(),
        ArrowLeft: () => rp.skip(-10),
        ArrowRight: () => rp.skip(10),
        ArrowUp: () => rp.faster(1),
        ArrowDown: () => rp.faster(-1),
        PageDown: () => rp.round(1),
        PageUp: () => rp.round(-1),
      };
      // Mit gefangener Maus kommt die Leertaste schon beim Spiel an
      if (!document.pointerLockElement) does.Space = () => game.setViewMode(VIEWS[(VIEWS.findIndex((v) => v[0] === game.viewMode) + 1) % VIEWS.length][0]);
      const d = /^Digit(\d)$/.exec(e.code);
      if (d) {
        const p = players[(Number(d[1]) + 9) % 10];
        if (p) game.watch(p.id);
      } else if (does[e.code]) does[e.code]();
      else return;
      e.preventDefault();
      tick((x) => x + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const { from, to, marks } = rp.head;
  const at = (t: number) => `${((t - from) / Math.max(1, to - from)) * 100}%`;
  const secs = (t: number) => fmtTime((t - from) / GAME.tickRate);
  const act = (f: () => void) => () => {
    f();
    (document.activeElement as HTMLElement | null)?.blur();
    tick((x) => x + 1);
  };
  const side = (team: 1 | 2) => (
    <div className={`rp-team t${team}`}>
      <small>{(rp.head.mode === 'zombie' ? TEAM_NAMES.zombie : TEAM_NAMES.bomb)[team]}</small>
      {players
        .filter((p) => p.team === team)
        .map((p: RosterEntry) => (
          <button key={p.id} className={`${p.id === watched ? 'on' : ''} ${(vit[p.id] ?? 1) > 0 ? '' : 'dead'}`} disabled={(vit[p.id] ?? 1) <= 0} onClick={act(() => game.watch(p.id))} title={`${p.name}: ${p.kills} Abschüsse, ${p.deaths} Tode${(vit[p.id] ?? 1) > 0 ? '' : ' (gerade ausgeschieden)'}`}>
            {players.indexOf(p) < 10 && <kbd>{(players.indexOf(p) + 1) % 10}</kbd>} {p.name}
          </button>
        ))}
    </div>
  );
  return (
    <div className={`replay-bar ${locked ? 'locked' : ''}`} data-testid="replay-bar">
      <div className="rp-players">
        {side(1)}
        {side(2)}
      </div>
      <div
        className="rp-line"
        data-testid="replay-line"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          void rp.seek(from + ((e.clientX - r.left) / r.width) * (to - from));
        }}
      >
        <i className="rp-done" style={{ width: at(rp.tick) }} />
        {marks.map((m, i) =>
          m.k === 'round' ? (
            <b key={i} className="rp-round" style={{ left: at(m.t) }}>
              {m.n}
            </b>
          ) : m.k === 'end' ? (
            <u key={i} className={`t${m.w}`} style={{ left: at(m.t) }} />
          ) : m.k === 'kill' ? (
            <s key={i} style={{ left: at(m.t) }} />
          ) : (
            <em key={i} className={m.k} style={{ left: at(m.t) }} title={`${MARK[m.k]} (${secs(m.t)})`} />
          ),
        )}
        <span className="rp-head" style={{ left: at(rp.tick) }} />
      </div>
      <div className="rp-row">
        <button onClick={act(() => rp.round(-1))} title="Vorige Runde (Bild auf)">
          ⏮
        </button>
        <button onClick={act(() => rp.skip(-10))} title="10 s zurück (Pfeil links)">
          −10 s
        </button>
        <button className="rp-play" onClick={act(() => rp.toggle())} title="Anhalten oder abspielen (P)" data-testid="replay-play">
          {rp.playing ? 'Pause' : rp.ended ? 'Von vorn' : 'Abspielen'}
        </button>
        <button onClick={act(() => rp.skip(10))} title="10 s vor (Pfeil rechts)">
          +10 s
        </button>
        <button onClick={act(() => rp.round(1))} title="Nächste Runde (Bild ab)">
          ⏭
        </button>
        <span className="rp-time" data-testid="replay-time">
          {secs(rp.tick)} / {secs(to)}
        </span>
        <button onClick={act(() => rp.faster(-1))} title="Langsamer (Pfeil runter)">
          −
        </button>
        <span className="rp-speed" data-testid="replay-speed">
          {String(rp.speed).replace('.', ',')}×
        </span>
        <button onClick={act(() => rp.faster(1))} title="Schneller (Pfeil hoch)">
          +
        </button>
        <span className="rp-views">
          {VIEWS.map(([id, label]) => (
            <button key={id} className={game.viewMode === id ? 'on' : ''} onClick={act(() => game.setViewMode(id))}>
              {label}
            </button>
          ))}
        </span>
        <button className="rp-exit" onClick={() => void game.leave()} data-testid="replay-exit">
          Beenden
        </button>
      </div>
      <div className="rp-keys">
        {locked ? <><kbd>Esc</kbd> Maus freigeben</> : 'Klick ins Bild: mit der Maus umsehen'} · <kbd>{jump}</kbd> Ansicht · <kbd>P</kbd> Pause · <kbd>←</kbd><kbd>→</kbd> 10 s · <kbd>↑</kbd><kbd>↓</kbd> Tempo · <kbd>1</kbd>–<kbd>0</kbd> Spieler
      </div>
    </div>
  );
}
