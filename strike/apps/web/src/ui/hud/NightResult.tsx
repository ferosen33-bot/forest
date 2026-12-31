import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { RARITIES, SQUADS, TREASURE, bestTier, levelOf, type CurfewResult, type NightReport } from '@strike/shared';
import type { Game } from '../../game/Game';
import { audio } from '../../game/audio/audio';
import { useHud } from '../../game/hudStore';
import { useBooks } from '../../books';
import { Button } from '../common';
import { LootTile } from '../loot';
import { JobRow, LevelBar, NextNight, Vitrine } from '../night';
import { TokenIcon } from '../vault/Vault';
import { AgainButton } from './Again';

/** Zeitplan der Abrechnung in Sekunden */
const CARD = 0.34;
const FAME = 1.7;

/**
 * Nach der Nacht: Die gerettete Beute wird Stück für Stück aufgedeckt, dann läuft der Ruf hoch, die Aufträge rücken vor
 * und die nächste Nacht steht schon da. Ein Klick oder eine Taste zeigt sofort alles, die Eingabetaste startet neu.
 */
export function NightResult({ game, night, res, you }: { game: Game; night: NightReport; res: CurfewResult; you: number }) {
  const [t, setT] = useState(0);
  const [shelf, setShelf] = useState(false);
  const again = useHud(game.hud, (s) => s.again);
  const { items } = night,
    fameAt = 0.7 + items.length * CARD + 0.4,
    end = fameAt + FAME;
  const at = useRef(0);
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
    const again = () => void game.again();
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.key === 'Tab') return;
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) return again();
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

  const shown = Math.max(0, Math.min(items.length, Math.floor((t - 0.7) / CARD) + 1));
  const heard = useRef(0);
  useEffect(() => {
    // beim Überspringen klingt nur das beste Stück
    if (shown > heard.current) audio.curfewFind(shown - heard.current > 1 ? bestTier(items) : TREASURE[items[shown - 1]].tier);
    heard.current = shown;
  }, [shown, items]);

  const k = t >= end ? 1 : Math.max(0, Math.min(1, (t - fameAt) / FAME)),
    ease = 1 - (1 - k) ** 3,
    gain = night.fame.reduce((s, f) => s + f[1], 0);
  const { fame } = useBooks().night;
  const [start] = useState(() => fame - gain);
  const level = levelOf(start + Math.round(gain * ease));
  const lvl = useRef(level.level);
  useEffect(() => {
    if (level.level > lvl.current) audio.curfewCue('rise');
    lvl.current = level.level;
  }, [level.level]);

  const mine = res.players.find((p) => p[0] === you),
    squad = SQUADS[mine?.[1] ?? 0],
    won = !!mine && res.win === mine[1];
  const saved = items.slice(0, shown).reduce((s, i) => s + TREASURE[i].value, 0);
  return (
    <div className="nr" data-testid="night-result" data-done={t >= end ? 1 : 0}>
      <p className="nr-verdict" data-testid="night-verdict">
        {won ? (
          <>Trupp {squad.name} hat am meisten herausgeholt.</>
        ) : res.win < 0 ? (
          <>Kein Trupp hat mehr herausgeholt als die anderen.</>
        ) : night.short > 0 ? (
          <>
            Trupp {SQUADS[res.win].name} gewinnt. Deinem Trupp fehlten <b>{night.short} Punkte</b>
            {near(night.short)}
          </>
        ) : (
          <>Trupp {SQUADS[res.win].name} gewinnt.</>
        )}
      </p>
      <section className="nr-haul">
        <h3>
          Deine Beute <b>{shown === items.length ? night.haul : saved}</b>
          {t > fameAt && night.record && <mark data-testid="night-record">Neuer Bestwert</mark>}
          {t > fameAt && !night.record && <span className="muted">Bestwert {night.best}</span>}
        </h3>
        {items.length ? (
          <div className="nr-cards">
            {items.map((i, n) => (n < shown ? <LootTile key={n} i={i} className={night.fresh.includes(i) && items.indexOf(i) === n ? 'fresh' : ''} /> : <i key={n} />))}
          </div>
        ) : (
          <p className="muted">Diesmal nichts gerettet. Die Tube Mail sichert ein Stück, auch wenn du den Zug verpasst.</p>
        )}
      </section>
      <div className="nr-two">
        <section>
          <LevelBar l={level} gain={Math.round(gain * ease)} />
          <ul className="nr-fame">
            {night.fame.map(([why, n], i) => (
              <li key={i} className={ease * night.fame.length > i ? 'on' : ''}>
                {why}
                <b>+{n}</b>
              </li>
            ))}
          </ul>
          {t >= end && night.tokens > 0 && (
            <div className="nr-gift" data-testid="night-tokens">
              <TokenIcon size={30} />
              <span>
                <b>
                  +{night.tokens} {night.tokens === 1 ? 'Kistenmarke' : 'Kistenmarken'}
                </b>
                {[night.after.level > night.before.level && `Stufe ${night.after.level} erreicht`, ...night.gifts, ...night.shelves.map((s) => `Regal „${RARITIES[s].name}“ ist voll`)].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
        </section>
        <section>
          <h3>Aufträge</h3>
          <ul>
            {night.jobs.map((j) => (
              <JobRow key={j.job.id} job={j.job} got={Math.round(j.job.got + (j.to - j.job.got) * ease)} />
            ))}
          </ul>
          {t >= end && night.jobs.some((j) => j.done) && <NewJobs night={night} />}
        </section>
      </div>
      <div className="nr-go" style={{ ['--c' as string]: squad.color } as CSSProperties}>
        <NextNight i={again?.night ?? night.next} big />
        <AgainButton game={game} what="Noch eine Nacht" testId="night-again" />
        <Button onClick={() => setShelf(!shelf)} testId="night-shelf">
          {shelf ? 'Vitrine schließen' : 'Vitrine'}
        </Button>
      </div>
      {shelf && <Vitrine fresh={night.fresh} />}
    </div>
  );
}

/** Greifbar machen, wie knapp es war: das günstigste Fundstück, das gereicht hätte */
function near(short: number): string {
  const l = TREASURE.filter((x) => x.value >= short).sort((a, b) => a.value - b.value)[0];
  return l ? ` – ein Stück wie „${l.name}“ hätte gereicht.` : '.';
}

function NewJobs({ night }: { night: NightReport }) {
  const { jobs } = useBooks().night;
  const old = new Set(night.jobs.filter((j) => !j.done).map((j) => j.job.id));
  return (
    <>
      <h4>Neu für die nächste Nacht</h4>
      <ul>
        {jobs
          .filter((j) => !old.has(j.id))
          .map((j) => (
            <JobRow key={j.id} job={j} />
          ))}
      </ul>
    </>
  );
}
