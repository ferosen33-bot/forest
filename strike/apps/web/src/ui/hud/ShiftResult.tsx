import { useEffect, useRef, useState } from 'react';
import { FIRST_WIN, levelOf, SHIFT, TIERS, type ShiftReport, type ShiftResult as Result } from '@strike/shared';
import type { Game } from '../../game/Game';
import { audio } from '../../game/audio/audio';
import { useHud } from '../../game/hudStore';
import { useBooks } from '../../books';
import { Button, fmtTime } from '../common';
import { LevelBar } from '../night';
import { TierPick, UpgradeBook } from '../shiftBoard';
import { UpgradeChip } from '../upgradeIcon';
import { TokenIcon } from '../vault/Vault';
import { AgainButton } from './Again';

const FAME = 1.8;

/** Nach der Schicht: wie weit man kam, womit, was es gebracht hat, und gleich die nächste */
export function ShiftResultView({ game, rep, res, you }: { game: Game; rep: ShiftReport; res: Result; you: number }) {
  const [t, setT] = useState(0);
  const [open, setOpen] = useState(false);
  const at = useRef(0);
  const end = 0.6 + SHIFT.waves * 0.09 + FAME;
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setT(end);
    let raf = 0;
    const from = performance.now();
    const tick = () => {
      at.current = Math.max(at.current, (performance.now() - from) / 1000);
      setT(Math.min(end, at.current));
      if (at.current < end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [end]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.key === 'Tab') return;
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) return void game.again();
      at.current = end;
    };
    const skip = () => void (at.current = end);
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', skip);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', skip);
    };
  }, [game, end]);

  const waves = Math.min(rep.waves, Math.floor(Math.max(0, t - 0.3) / 0.09)),
    k = Math.max(0, Math.min(1, (t - (end - FAME)) / FAME)),
    ease = 1 - (1 - k) ** 3,
    gain = rep.fame.reduce((s, f) => s + f[1], 0);
  const { fame } = useBooks().night;
  const [start] = useState(() => fame - gain);
  const level = levelOf(start + Math.round(gain * ease));
  const lvl = useRef(level.level);
  useEffect(() => {
    if (level.level > lvl.current) audio.curfewCue('rise');
    lvl.current = level.level;
  }, [level.level]);
  const me = res.crew.find((c) => c[0] === you);
  const facts: [string, string][] = [
    ['Gegner', String(me?.[3] ?? 0)],
    ['Schaden', (me?.[4] ?? 0).toLocaleString('de-DE')],
    ['Aufgeholfen', String(me?.[5] ?? 0)],
    ['Einsätze', String(res.tasks)],
    ['Stürme', String(res.storms)],
    ['Dauer', fmtTime(res.time)],
  ];
  return (
    <div className="nr sr" data-testid="shift-result" data-done={t >= end ? 1 : 0} data-waves={rep.waves}>
      <p className="nr-verdict" data-testid="shift-verdict">
        {res.win ? (
          me?.[7] ? (
            <>Der Hubschrauber hat euch rausgeholt. Stufe „{TIERS[res.tier].name}“ ist geschafft.</>
          ) : (
            <>Die Schicht ist gerettet, aber der Hubschrauber flog ohne dich.</>
          )
        ) : res.wave >= SHIFT.waves ? (
          <>So kurz davor: Es fehlte nur noch das Ende der letzten Welle.</>
        ) : (
          <>
            Welle {Math.max(1, res.wave)} war zu viel. {rep.record ? 'Weiter warst du auf dieser Stufe noch nie.' : rep.best > rep.waves ? `Dein Bestwert auf dieser Stufe: ${rep.best} Wellen.` : ''}
          </>
        )}
        {rep.faster !== undefined && <mark>Schnellste Rettung</mark>}
        {rep.record && rep.best > 0 && <mark data-testid="shift-record">Neue Bestmarke</mark>}
      </p>
      <div className="sr-waves" aria-label={`${rep.waves} von ${SHIFT.waves} Wellen`}>
        {Array.from({ length: SHIFT.waves }, (_, i) => (
          <i key={i} className={`${i < waves ? 'on' : ''} ${i === rep.best - 1 && !rep.record ? 'best' : ''} ${i === 4 || i === 9 ? 'boss' : ''}`}>
            {i + 1}
          </i>
        ))}
      </div>
      <dl className="sr-facts">
        {facts.map(([a, b]) => (
          <div key={a}>
            <dt>{a}</dt>
            <dd>{b}</dd>
          </div>
        ))}
      </dl>
      {rep.up.length > 0 && (
        <section className="sr-build">
          <h3>Deine Verbesserungen</h3>
          <div>
            {rep.up.map(([i, n]) => (
              <UpgradeChip key={i} i={i} n={n} name size={24} />
            ))}
          </div>
        </section>
      )}
      <div className="nr-two">
        <section>
          <LevelBar l={level} gain={Math.round(gain * ease)} />
          {t >= end && rep.tokens > 0 && (
            <div className="nr-gift" data-testid="shift-tokens">
              <TokenIcon size={30} />
              <span>
                <b>
                  +{rep.tokens} {rep.tokens === 1 ? 'Kistenmarke' : 'Kistenmarken'}
                </b>
                {[rep.unlocked !== undefined && `Erster Sieg (${FIRST_WIN[res.tier]})`, rep.after.level > rep.before.level && `Stufe ${rep.after.level} erreicht`, ...rep.gifts].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
          {t >= end && rep.unlocked !== undefined && (
            <div className="nr-gift" data-testid="shift-unlocked">
              <span>
                <b>Neue Schichtstufe: {TIERS[rep.unlocked].name}</b>
                Zähere Gegner, dafür {String(TIERS[rep.unlocked].fame).replace('.', ',')}-mal so viel Ruf
              </span>
            </div>
          )}
        </section>
        <section>
          <ul className="nr-fame">
            {rep.fame.map(([why, n], i) => (
              <li key={i} className={ease * rep.fame.length > i ? 'on' : ''}>
                {why}
                <b>+{n}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <NextTier game={game} />
      <div className="nr-go">
        <AgainButton game={game} what="Noch eine Schicht" testId="shift-again" />
        <Button onClick={() => setOpen(!open)} testId="shift-book-open">
          {open ? 'Sammlung schließen' : rep.fresh.length ? `Sammlung (${rep.fresh.length} neu)` : 'Sammlung'}
        </Button>
      </div>
      {open && <UpgradeBook fresh={rep.fresh} />}
      <table className="sr-crew">
        <thead>
          <tr>
            <th>Mannschaft</th>
            <th>Gegner</th>
            <th>Schaden</th>
            <th>Aufgeholfen</th>
            <th>Gefallen</th>
            {res.win && <th>Gerettet</th>}
          </tr>
        </thead>
        <tbody>
          {[...res.crew]
            .sort((a, b) => b[4] - a[4])
            .map(([id, name, bot, kills, dmg, raised, downs, saved]) => (
              <tr key={id} className={id === you ? 'me' : ''}>
                <td>
                  {name}
                  {bot ? <small> BOT</small> : null}
                </td>
                <td>{kills}</td>
                <td>{dmg.toLocaleString('de-DE')}</td>
                <td>{raised}</td>
                <td>{downs}</td>
                {res.win && <td>{saved ? 'ja' : 'nein'}</td>}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

/** Stufe der nächsten Schicht; in einem gemeinsamen Raum wählt, wer am längsten dabei ist */
export function NextTier({ game }: { game: Game }) {
  const a = useHud(game.hud, (s) => s.again);
  if (a?.tier === undefined) return <TierPick />;
  return (
    <>
      <TierPick room={{ tier: a.tier, pick: a.me ? (tier) => void game.conn.more?.({ tier, go: false }) : undefined }} />
      {!a.me && a.lead && (
        <p className="muted" data-testid="shift-lead">
          {a.lead} wählt die Stufe für alle.
        </p>
      )}
    </>
  );
}
