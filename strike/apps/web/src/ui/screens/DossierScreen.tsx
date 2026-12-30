import { useMemo, useState, type ReactNode } from 'react';
import { CARDS, cardFor, CAST, chapterOf, earned, giftAt, GUN_STAGES, gunStage, JOB_MAX, knows, PERSON, rungOf, SKIN_BY_ID, TITLES_ALL, titleFor, WEAPONS, WORLD, xpAt, type CardDef, type Dossier, type Gift, type TitleDef, type WeaponDef } from '@strike/shared';
import { useFile } from '../../dossier';
import { OFFLINE_ONLY } from '../../offline';
import { useAccount } from '../account';
import type { Nav } from '../App';
import { Button, Panel } from '../common';
import { WeaponIcon } from '../icons';
import { JobLine, PersonSheet } from '../Person';
import { CardBack, LevelBadge, levelTint, MyCard, Portrait } from '../PlayerCard';
import { ItemPic, TokenIcon } from '../vault/Vault';

type Tab = 'file' | 'people' | 'guns';
const TABS: [Tab, string][] = [
  ['file', 'Stufen'],
  ['people', 'Leute'],
  ['guns', 'Waffen'],
];
const de = (n: number) => n.toLocaleString('de-DE');
/** Womit der Reiter aufgeht (z. B. nach einem Gespräch auf der Insel) */
export const filePick: { tab: Tab; who?: string } = { tab: 'file' };

/** Personalakte: Stufe und Belohnungen, Titel und Karte, die zwölf Leute mit ihren Geschichten, Waffenstufen */
export function DossierScreen({ nav }: { nav: Nav }) {
  const f = useFile(),
    acc = useAccount();
  const [tab, setTab] = useState<Tab>(filePick.tab);
  const d = f.file;
  return (
    <Panel
      title="Personalakte"
      onBack={() => nav.go('menu')}
      wide
      actions={
        <>
          <Button onClick={() => nav.go('stats')} testId="file-stats">
            Werte
          </Button>
          {!OFFLINE_ONLY && acc.server === 'online' && (
            <Button onClick={() => nav.go('profile')} testId="file-account">
              Konto und Verlauf
            </Button>
          )}
        </>
      }
    >
      <div className="file" data-testid="file" style={{ ['--lt' as string]: levelTint(rungOf(d.xp).level) }}>
        <div className="tabs" role="tablist">
          {TABS.map(([id, name]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab((filePick.tab = id))} data-testid={`file-${id}`}>
              {name}
            </button>
          ))}
        </div>
        {tab === 'file' && <Levels d={d} nav={nav} people={() => setTab('people')} />}
        {tab === 'people' && <People d={d} />}
        {tab === 'guns' && <Guns d={d} />}
        {!f.server && !OFFLINE_ONLY && acc.server === 'online' && <p className="muted">Das ist die Akte dieses Geräts (Spiele gegen Bots). Mit Anmeldung führt der Server eine eigene für dein Konto.</p>}
      </div>
    </Panel>
  );
}

function Levels({ d, people }: { d: Dossier; nav: Nav; people: () => void }) {
  const f = useFile(),
    r = rungOf(d.xp);
  const jobs = Object.keys(d.jobs);
  const from = Math.max(2, r.level - 1);
  const steps = useMemo(() => Array.from({ length: 12 }, (_, i) => ({ l: from + i, g: giftAt(from + i) })), [from]);
  return (
    <>
      <div className="file-top">
        <MyCard testId="file-card" />
        <div className="gain-main">
          <div className="gain-head">
            <b>
              Stufe {r.level} <small>{titleFor(d).name}</small>
            </b>
            <span>
              {de(r.at)} / {de(r.of)}
            </span>
          </div>
          <span className="gain-bar">
            <i style={{ transform: `scaleX(${r.at / r.of})` }} />
          </span>
          <p className="muted">Jedes Match zählt, egal in welchem Modus und auch verloren. Nichts davon macht dich im Spiel stärker, nichts verfällt.</p>
        </div>
      </div>
      <h3>Was als Nächstes kommt</h3>
      <ol className="track" data-testid="file-track">
        {steps.map(({ l, g }) => (
          <li key={l} className={l <= r.level ? 'got' : l === r.level + 1 ? 'next' : ''}>
            <LevelBadge lv={l} size={38} />
            <GiftTile g={g} />
            {l > r.level && <small>noch {de(xpAt(l) - d.xp)}</small>}
          </li>
        ))}
      </ol>
      <h3>
        Aufträge{' '}
        <small className="muted">
          {jobs.length} von {JOB_MAX}
        </small>
      </h3>
      {jobs.length ? (
        <div className="file-jobs">
          {jobs.map((who) => (
            <JobLine key={who} who={who} file={d} />
          ))}
        </div>
      ) : (
        <p className="muted">Du hast gerade keinen Auftrag. Die Leute auf der Insel hätten da was.</p>
      )}
      <Button onClick={people} testId="file-to-people">
        Zu den Leuten
      </Button>
      <h3>Titel</h3>
      <Wear
        all={TITLES_ALL}
        on={titleFor(d).id}
        d={d}
        pick={f.title}
        testId="title"
        show={(t) => <b>{t.name}</b>}
      />
      <h3>Karte</h3>
      <Wear
        all={CARDS}
        on={cardFor(d).id}
        d={d}
        pick={f.card}
        testId="card"
        className="cards-pick"
        show={(c) => (
          <>
            <CardBack id={c.id} />
            <b>{c.name}</b>
          </>
        )}
      />
    </>
  );
}

function Wear<T extends TitleDef | CardDef>({ all, on, d, pick, show, testId, className = '' }: { all: readonly T[]; on: string; d: Dossier; pick: (id: string) => void; show: (x: T) => ReactNode; testId: string; className?: string }) {
  return (
    <div className={`wear ${className}`} role="radiogroup">
      {all.map((x) => {
        const ok = earned(d, x);
        return (
          <button key={x.id} role="radio" aria-checked={x.id === on} disabled={!ok} className={x.id === on ? 'on' : ''} onClick={() => pick(x.id)} data-testid={`${testId}-${x.id}`}>
            {show(x)}
            {!ok && <small>{x.person ? `Geschichte von ${PERSON[x.person].name}` : `Stufe ${x.level}`}</small>}
          </button>
        );
      })}
    </div>
  );
}

/** Das Auffälligste einer Stufe groß, der Rest klein darunter */
function GiftTile({ g }: { g: Gift }) {
  return (
    <div className="gift">
      {g.paint ? (
        <>
          <ItemPic id={g.paint} />
          <b>{SKIN_BY_ID[g.paint]?.name}</b>
        </>
      ) : g.people.length ? (
        <>
          <Portrait who={g.people[0]} />
          <b>{PERSON[g.people[0]].name} hat Aufträge</b>
        </>
      ) : g.card ? (
        <>
          <span className="mini-card">
            <CardBack id={g.card.id} />
          </span>
          <b>{g.card.name}</b>
        </>
      ) : (
        <TokenIcon size={44} />
      )}
      {g.title && <b>„{g.title.name}“</b>}
      <span>
        {g.tokens} {g.tokens === 1 ? 'Marke' : 'Marken'}
        {g.shards > 0 && ` · ${g.shards} Splitter`}
      </span>
    </div>
  );
}

function People({ d }: { d: Dossier }) {
  const [who, setWho] = useState(filePick.who ?? Object.keys(d.jobs)[0] ?? CAST.find((p) => knows(d, p.id) && chapterOf(d, p.id))?.id ?? CAST[0].id);
  return (
    <div className="people">
      <div className="people-list" role="tablist" aria-label="Leute">
        {CAST.map((p) => {
          const step = d.bonds[p.id] ?? 0,
            open = knows(d, p.id);
          return (
            <button key={p.id} role="tab" aria-selected={who === p.id} className={`${who === p.id ? 'on' : ''} ${open ? '' : 'shut'}`} style={{ ['--pc' as string]: p.color }} onClick={() => setWho((filePick.who = p.id))} data-testid={`people-${p.id}`}>
              <Portrait who={p.id} />
              <span>
                <b>{p.name}</b>
                <small>{!open ? `ab Stufe ${p.from}` : p.id in d.jobs ? 'Auftrag läuft' : step >= p.chapters.length ? 'erzählt' : `Kapitel ${step + 1} von ${p.chapters.length}`}</small>
              </span>
            </button>
          );
        })}
      </div>
      <div>
        <PersonSheet key={who} who={who} />
        <details className="world-story">
          <summary>Was ist {WORLD.place}?</summary>
          {WORLD.story.map((s) => (
            <p key={s}>{s}</p>
          ))}
        </details>
      </div>
    </div>
  );
}

function Guns({ d }: { d: Dossier }) {
  const list = WEAPONS.filter((w) => w.category !== 'grenade' && w.id !== 'claws').sort((a, b) => (d.guns[b.id] ?? 0) - (d.guns[a.id] ?? 0));
  return (
    <>
      <p className="muted">
        Abschüsse zählen je Waffe, in Horden-Modi ein Drittel. Jede Stufe bringt eine Kistenmarke, „{GUN_STAGES.at(-1)!.name}“ dazu den Meisterschliff für genau diese Waffe.
      </p>
      <div className="gain-guns file-guns">
        {list.map((w) => (
          <GunTile key={w.id} w={w} kills={d.guns[w.id] ?? 0} />
        ))}
      </div>
    </>
  );
}

/** Eine Waffe mit Stufe und dem Weg zur nächsten */
export function GunTile({ w, kills }: { w: WeaponDef; kills: number }) {
  const n = gunStage(kills),
    next = GUN_STAGES[n],
    low = n ? GUN_STAGES[n - 1].need : 0;
  return (
    <div className={n >= GUN_STAGES.length ? 'up' : ''}>
      <i className="gun-pic">
        <WeaponIcon id={w.id} h={w.slot === 2 ? 40 : 36} />
      </i>
      <b>{w.name}</b>
      <span>{n ? GUN_STAGES[n - 1].name : 'Neu für dich'}</span>
      <span className="gain-bar thin">
        <i style={{ transform: `scaleX(${next ? (kills - low) / (next.need - low) : 1})` }} />
      </span>
      <small>{next ? `${de(kills)} / ${de(next.need)} bis „${next.name}“` : `${de(kills)} Abschüsse, Meisterschliff frei`}</small>
    </div>
  );
}
