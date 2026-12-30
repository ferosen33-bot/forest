import { useState, type CSSProperties } from 'react';
import { JOB_PAY, LOOT_TIERS, NIGHTS, RARITIES, SHELF_PAY, TOOLS, TREASURE, jobGoal, jobText, levelGift, levelOf, lootColor, shelfFull, titleOf, toolsAt, type Job, type Level } from '@strike/shared';
import { useBooks } from '../books';
import { Button } from './common';
import { LootPic, ToolIcon } from './loot';
import { TokenIcon } from './vault/Vault';

/** SPERRSTUNDE zwischen den Nächten: Ruf, Aufträge, Werkzeug, nächste Nacht, Vitrine; das Buch des Kontos oder dieses Geräts (../books.ts) */

const tint = (c: string) => ({ ['--r' as string]: c }) as CSSProperties;

export function LevelBar({ l, gain = 0 }: { l: Level; gain?: number }) {
  let next = l.level + 1;
  while (!levelGift(next) && next < l.level + 12) next++;
  const gift = levelGift(next);
  return (
    <div className="nb-level" data-testid="night-level" data-level={l.level}>
      <strong key={l.level}>{l.level}</strong>
      <div>
        <b>
          {titleOf(l.level)}
          {gain > 0 && <em>+{gain} Ruf</em>}
        </b>
        <span className="nb-bar">
          <i style={{ transform: `scaleX(${l.at / l.of})` }} />
        </span>
        <span className="muted">
          Noch {l.of - l.at} Ruf bis Stufe {l.level + 1} und eine Kistenmarke
          {gift ? `. ${gift} ab Stufe ${next}` : ''}
        </span>
      </div>
    </div>
  );
}

export function JobRow({ job, got = job.got, onSwap }: { job: Job; got?: number; onSwap?: () => void }) {
  const goal = jobGoal(job),
    done = got >= goal;
  return (
    <li className={`nb-job g${job.grade} ${done ? 'done' : ''}`} data-testid="night-job" data-job={job.id}>
      <span className="nb-pay">{done ? '✓' : `+${JOB_PAY[job.grade - 1]}`}</span>
      <div>
        <b>{jobText(job)}</b>
        <span className="nb-bar">
          <i style={{ transform: `scaleX(${got / goal})` }} />
        </span>
      </div>
      <span className="nb-got">
        {got}/{goal}
      </span>
      {onSwap && (
        <button onClick={onSwap} title="Gegen einen anderen Auftrag tauschen (einmal je Nacht)" data-testid="night-swap">
          Tauschen
        </button>
      )}
    </li>
  );
}

export function NextNight({ i, big = false }: { i: number; big?: boolean }) {
  const n = NIGHTS[i];
  return (
    <div className={`nb-next ${big ? 'big' : ''}`} style={tint(n.color)} data-testid="night-next">
      <span>Nächste Nacht</span>
      <b>{n.name}</b>
      <span>{n.id === 'clear' ? 'Ohne Besonderheit, gut zum Kennenlernen.' : n.text}</span>
    </div>
  );
}

/** Vitrine: 25 Fundstücke auf fünf Regalen; ein volles Regal bringt Kistenmarken */
export function Vitrine({ fresh = [] }: { fresh?: readonly number[] }) {
  const { found } = useBooks().night;
  return (
    <div className="nb-case" data-testid="night-case">
      {LOOT_TIERS.map((list, k) => {
        const have = list.filter((i) => found[i] > 0).length;
        return (
          <section key={k} style={tint(RARITIES[k].color)} className={shelfFull(found, k) ? 'full' : ''}>
            <h4>
              {RARITIES[k].name}
              <span>
                {have}/{list.length}
              </span>
              <span className="nb-shelf">
                {shelfFull(found, k) ? 'Regal voll' : 'Volles Regal:'} <TokenIcon size={14} /> {SHELF_PAY[k]}
              </span>
            </h4>
            <div>
              {list.map((i) => (
                <figure key={i} className={`${found[i] ? 'has' : ''} ${fresh.includes(i) ? 'fresh' : ''}`} style={tint(lootColor(i))} title={found[i] ? `${TREASURE[i].name}: ${found[i]}-mal gerettet` : `${TREASURE[i].name}: noch nie gerettet`}>
                  <LootPic i={i} />
                  <figcaption>{TREASURE[i].name}</figcaption>
                  {found[i] > 1 && <em>×{found[i]}</em>}
                </figure>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Vor dem Einstieg: alles auf einen Blick */
export function NightBoard({ next = true }: { next?: boolean }) {
  const books = useBooks(),
    b = books.night;
  const [open, setOpen] = useState(false);
  const l = levelOf(b.fame),
    mine = toolsAt(l.level),
    have = b.found.filter((n) => n > 0).length;
  return (
    <div className="nb" data-testid="night-board">
      <div className="nb-top">
        {next && <NextNight i={b.next} />}
        <LevelBar l={l} />
      </div>
      <div className="nb-mid">
        <section>
          <h3>Aufträge</h3>
          <ul>
            {b.jobs.map((j, k) => (
              <JobRow key={j.id} job={j} onSwap={b.swap ? () => books.swap(k) : undefined} />
            ))}
          </ul>
        </section>
        <section>
          <h3>Werkzeug für heute Nacht</h3>
          <div className="nb-tools" role="radiogroup" aria-label="Werkzeug">
            {TOOLS.map((t, i) => (
              <button key={t.id} role="radio" aria-checked={b.tool === i} disabled={!mine.includes(i)} className={b.tool === i ? 'on' : ''} onClick={() => books.setTool(i)} data-testid={`night-tool-${t.id}`}>
                <ToolIcon i={i} />
                <span>
                  <b>
                    {t.name} ×{t.n}
                  </b>
                  {mine.includes(i) ? t.text : `Ab Ruf-Stufe ${t.level}`}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
      <div className="nb-foot">
        <Button onClick={() => setOpen(!open)} testId="night-case-open">
          Vitrine {open ? 'schließen' : `ansehen (${have} von ${TREASURE.length})`}
        </Button>
        {b.nights > 0 && (
          <span className="muted">
            {b.nights} {b.nights === 1 ? 'Nacht' : 'Nächte'} · {b.wins} {b.wins === 1 ? 'Sieg' : 'Siege'} · beste Beute {b.best}
          </span>
        )}
      </div>
      {open && <Vitrine />}
    </div>
  );
}
