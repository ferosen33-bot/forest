import { useEffect, useMemo, useState } from 'react';
import { CARD_BY_ID, giftAt, goalText, GUN_STAGES, gunStage, PERSON, rungOf, SKIN_BY_ID, WEAPON_BY_ID, type DossierReport } from '@strike/shared';
import type { ResultMsg } from '../../net/connection';
import { audio } from '../../game/audio/audio';
import { WeaponIcon } from '../icons';
import { CardBack, LevelBadge, levelTint, PlayerCard, Portrait, useMe } from '../PlayerCard';
import { ItemPic, TokenIcon } from '../vault/Vault';

/** Zeit je Posten und Dauer des Balkens (ms) */
const LINE = 170,
  RUN = 1500;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Abrechnung für die Akte: Die Posten erscheinen nacheinander, der Balken läuft durch alle erreichten Stufen, danach stehen
 * die Belohnungen da. Ein Klick zeigt sofort das Ende.
 */
export function DossierGain({ r, file }: { r: ResultMsg; file: DossierReport }) {
  const me = useMe();
  const gain = file.after - file.before;
  const [t, setT] = useState(calm() ? 1e9 : 0);
  const start = 500 + file.lines.length * LINE;
  useEffect(() => {
    if (t >= 1e9) return;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function f(now) {
      const x = now - t0;
      setT((old) => (old >= 1e9 ? old : x > start + RUN + 400 ? 1e9 : x));
      raf = requestAnimationFrame(f);
    });
    const stop = setTimeout(() => cancelAnimationFrame(raf), start + RUN + 600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(stop);
    };
    // Läuft einmal beim Erscheinen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const k = Math.min(1, Math.max(0, (t - start) / RUN)),
    ease = 1 - (1 - k) ** 3,
    xp = file.before + gain * ease,
    rung = rungOf(xp),
    shown = Math.min(file.lines.length, Math.floor((t - 300) / LINE)),
    ups = file.ups.filter((l) => l <= rung.level);
  // Jede Stufe klingt, sobald der Balken sie erreicht
  useEffect(() => {
    if (ups.length) audio.uiClick('level');
  }, [ups.length]);
  const gifts = useMemo(() => file.ups.map((l) => ({ l, ...giftAt(l) })), [file]);
  const guns = file.guns.filter((g) => WEAPON_BY_ID[g.id]).slice(0, 3);
  if (!file.lines.length) return null;
  return (
    <section className={`gain ${ups.length ? 'up' : ''}`} data-testid="dossier-gain" onClick={() => setT(1e9)} style={{ ['--lt' as string]: levelTint(rung.level) }}>
      <PlayerCard name={me.name} badge={{ ...me.badge, lv: rung.level }} who={me.who} share={rung.at / rung.of} testId="gain-card" />
      <div className="gain-main">
        <div className="gain-head">
          <b data-testid="gain-xp">
            +{Math.round(gain * ease).toLocaleString('de-DE')} <small>Erfahrung</small>
          </b>
          <span>
            Stufe {rung.level} · {Math.round(rung.at).toLocaleString('de-DE')} / {rung.of.toLocaleString('de-DE')}
          </span>
        </div>
        <span className="gain-bar">
          <i style={{ transform: `scaleX(${rung.at / rung.of})` }} />
        </span>
        <ul className="gain-lines">
          {file.lines.map(([label, n], i) => (
            <li key={label} className={i < shown ? 'on' : ''}>
              <span>{label}</span>
              <b>+{n}</b>
            </li>
          ))}
        </ul>
        {file.jobs.map((j) => {
          const p = PERSON[j.who],
            c = p.chapters[j.ch];
          return (
            <div key={j.who} className={`gain-job ${j.done ? 'done' : ''}`} style={{ ['--pc' as string]: p.color }} data-testid={`gain-job-${j.who}`}>
              <Portrait who={j.who} />
              <div>
                <b>
                  {p.name} · {c.title}
                </b>
                <span>{j.done ? `„${c.done}“` : goalText(c.goal)}</span>
                <span className="gain-bar thin">
                  <i style={{ transform: `scaleX(${(j.from + (j.to - j.from) * ease) / c.goal.n})` }} />
                </span>
              </div>
              <strong>{j.done ? 'Erledigt' : `${j.to.toLocaleString('de-DE')} / ${c.goal.n.toLocaleString('de-DE')}`}</strong>
            </div>
          );
        })}
        {guns.length > 0 && (
          <div className="gain-guns">
            {guns.map((g) => {
              const n = gunStage(g.to),
                next = GUN_STAGES[n],
                low = n ? GUN_STAGES[n - 1].need : 0,
                up = n > gunStage(g.from);
              return (
                <div key={g.id} className={up ? 'up' : ''}>
                  <WeaponIcon id={g.id} h={20} />
                  <b>{WEAPON_BY_ID[g.id].name}</b>
                  <span>{up ? `Neu: ${GUN_STAGES[n - 1].name}` : n ? GUN_STAGES[n - 1].name : 'Neu für dich'}</span>
                  <span className="gain-bar thin">
                    <i style={{ transform: `scaleX(${next ? (g.from + (g.to - g.from) * ease - (up ? 0 : low)) / (next.need - (up ? 0 : low)) : 1})` }} />
                  </span>
                  <small>{next ? `${g.to} / ${next.need} Abschüsse` : 'Meisterschliff freigeschaltet'}</small>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {ups.length > 0 && (
        <div className="gain-up" data-testid="level-up">
          <LevelBadge lv={rung.level} size={92} />
          <div>
            <h2>Stufe {rung.level}</h2>
            <div className="gain-gifts">
              {file.tokens > 0 && (
                <span>
                  <TokenIcon size={30} />
                  <b>
                    {file.tokens} {file.tokens === 1 ? 'Kistenmarke' : 'Kistenmarken'}
                  </b>
                </span>
              )}
              {file.shards > 0 && (
                <span>
                  <b>{file.shards} Splitter</b>
                </span>
              )}
              {gifts.map((g) => (
                <GiftChips key={g.l} g={g} />
              ))}
            </div>
          </div>
        </div>
      )}
      {!ups.length && file.tokens > 0 && (
        <div className="gain-gifts" data-testid="gain-tokens">
          <span>
            <TokenIcon size={30} />
            <b>
              {file.tokens} {file.tokens === 1 ? 'Kistenmarke' : 'Kistenmarken'}
            </b>
          </span>
        </div>
      )}
      {(r.offline || r.friends) && <small className="gain-note">Zählt in der Akte auf diesem Gerät.</small>}
    </section>
  );
}

/** Was es auf einer Stufe Besonderes gibt (Marken und Splitter stehen schon in der Summe) */
export function GiftChips({ g }: { g: ReturnType<typeof giftAt> }) {
  return (
    <>
      {g.title && (
        <span>
          <small>Titel</small>
          <b>{g.title.name}</b>
        </span>
      )}
      {g.card && (
        <span>
          <i className="mini-card">
            <CardBack id={g.card.id} />
          </i>
          <small>Karte</small>
          <b>{CARD_BY_ID[g.card.id].name}</b>
        </span>
      )}
      {g.paint && (
        <span>
          <ItemPic id={g.paint} />
          <small>Lackierung</small>
          <b>{SKIN_BY_ID[g.paint]?.name}</b>
        </span>
      )}
      {g.people.map((id) => (
        <span key={id} style={{ ['--pc' as string]: PERSON[id].color }}>
          <Portrait who={id} />
          <small>Neu bekannt</small>
          <b>{PERSON[id].name}</b>
        </span>
      ))}
    </>
  );
}
