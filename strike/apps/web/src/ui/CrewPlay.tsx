import { useState } from 'react';
import { CURFEW, SHIFT, type ModeId } from '@strike/shared';
import { AccountBooks, booksOf } from '../books';
import { LocalConnection, online } from '../net/connection';
import type { FriendsMode } from '../net/friends';
import { group } from '../net/group';
import { roomPossible } from '../net/roomLink';
import { desktop } from '../desktop';
import { OFFLINE_ONLY } from '../offline';
import { settings } from '../settings';
import { useAccount } from './account';
import type { Nav } from './App';
import { Button, Select, Spinner, Toggle } from './common';
import { useGroupLock } from './GroupBox';
import { NightBoard } from './night';
import { LoginForm } from './screens/AccountBox';
import { ServerList } from './screens/ServerBrowser';
import { ShiftBoard } from './shiftBoard';

export const SKILLS = [
  { value: '0.3', label: 'Leicht' },
  { value: '0.55', label: 'Normal' },
  { value: '0.8', label: 'Schwer' },
  { value: '0.95', label: 'Experte' },
];
/** Beide Modi haben ihre feste Karte */
export const CREW_MAP = { curfew: 'neon', shift: 'blacktide' } as const;
export type CrewMode = keyof typeof CREW_MAP;

/** Freunde-Spiel über den Live-Kanal des Artefakts; sonst führt die Hafenbar zur Gruppe */
export const friendsHere = () => roomPossible() || (OFFLINE_ONLY && !desktop);
/** Womit „Mit Freunden“ sich öffnet */
export const friendsPick: { mode: FriendsMode } = { mode: 'casual' };

const TEXT = {
  curfew: {
    server: `${CURFEW.squads * CURFEW.squadSize} Plätze in vier Trupps, deine Gruppe sitzt im selben Trupp. Auf freien Plätzen spielen gekennzeichnete Bots, bis jemand einsteigt.`,
    bots: 'Zwei Bots sind in deinem Trupp, neun in den drei anderen. Alle sind als BOT gekennzeichnet.',
    go: 'Einbruch starten',
  },
  shift: {
    server: `Vier Plätze, ein Lauf dauert etwa ${SHIFT.minutes} Minuten. Auf freien Plätzen kämpfen gekennzeichnete Bots, bis jemand einsteigt.`,
    bots: `Drei als BOT gekennzeichnete Kollegen kämpfen an deiner Seite. Ein Lauf dauert etwa ${SHIFT.minutes} Minuten.`,
    go: 'Schicht antreten',
  },
};

/** SPERRSTUNDE oder LETZTE SCHICHT: Fortschritt, Vorbereitung und Start, mit echten Spielern oder allein mit Bots */
export function CrewPlay({ nav, mode, testId }: { nav: Nav; mode: CrewMode; testId: string }) {
  const acc = useAccount();
  const [pick, setPick] = useState<boolean | null>(null);
  // Wer angemeldet ist, sieht zuerst seinen Fortschritt im Konto
  const server = !OFFLINE_ONLY && (pick ?? (acc.server === 'online' && !!acc.me));
  const start = server ? <OnServer nav={nav} mode={mode} /> : <WithBots nav={nav} mode={mode} testId={testId} />;
  return (
    <AccountBooks value={server}>
      <div className="crew" data-testid={`crew-${mode}`}>
        {!OFFLINE_ONLY && (
          <div className="gate-modes crew-where" role="radiogroup" aria-label="Mit wem?">
            <button role="radio" aria-checked={server} className={server ? 'on' : ''} onClick={() => setPick(true)} data-testid="crew-server">
              <b>Mit echten Spielern</b>
              <span>Dein Fortschritt gehört zum Konto und gilt auf jedem Gerät.</span>
            </button>
            <button role="radio" aria-checked={!server} className={server ? '' : 'on'} onClick={() => setPick(false)} data-testid="crew-bots">
              <b>Nur mit Bots</b>
              <span>Läuft auf deinem Gerät, mit eigenem Fortschritt nur für hier.</span>
            </button>
          </div>
        )}
        {mode === 'shift' ? (
          <ShiftBoard>{start}</ShiftBoard>
        ) : (
          <>
            <NightBoard next={!server} />
            <details className="nb-rules" open={!booksOf(server).night.nights}>
              <summary>So läuft eine Nacht ab</summary>
              <CurfewRules />
            </details>
            {start}
          </>
        )}
      </div>
    </AccountBooks>
  );
}

function OnServer({ nav, mode }: { nav: Nav; mode: CrewMode }) {
  const acc = useAccount();
  const g = group.use();
  const lock = useGroupLock();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<boolean | null>(null);
  if (acc.server !== 'online')
    return (
      <div className="gate-ways">
        <section className="card">
          <h3>Mit echten Spielern</h3>
          <p className="error">Der Server ist gerade nicht erreichbar. Nur mit Bots geht es trotzdem.</p>
        </section>
      </div>
    );
  if (!acc.me)
    return (
      <div className="gate-ways">
        <section className="card">
          <h3>Mit echten Spielern</h3>
          <LoginForm nav={nav} />
        </section>
      </div>
    );
  // Eine Gruppe bleibt unter sich, wenn sie nichts anderes wählt
  const closed = !(open ?? !group.together);
  const go = async () => {
    const tier = mode === 'shift' ? booksOf(true).shift.tier : undefined;
    if (group.together) return group.startOpen(mode, undefined, { tier, closed });
    setBusy(true);
    try {
      nav.start(await online.play(mode, { tier, closed }));
    } catch (e) {
      nav.error(`Beitritt fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="gate-ways">
        <section className="card">
          <h3>{group.together ? `Deine Gruppe (${g.state!.members.length})` : 'Mit echten Spielern'}</h3>
          <p>{TEXT[mode].server}</p>
          <Toggle label="Fremde dürfen einsteigen" value={!closed} onChange={setOpen} hint="Aus: Nur wer zu deiner Gruppe gehört, kommt dazu; die übrigen Plätze behalten Bots." />
          <Button kind="primary" disabled={busy || !!lock} onClick={() => void go()} testId="crew-online">
            {busy ? <Spinner /> : group.together ? 'Mit der Gruppe spielen' : closed ? `${TEXT[mode].go}` : 'Jetzt mitspielen'}
          </Button>
          {lock && <p className="muted">{lock}</p>}
          {!group.together && (
            <Button onClick={() => nav.go('group')} testId="crew-invite">
              Freunde einladen
            </Button>
          )}
        </section>
      </div>
      <h3>Laufende Runden</h3>
      <ServerList mode={mode} nav={nav} />
    </>
  );
}

function WithBots({ nav, mode, testId }: { nav: Nav; mode: CrewMode; testId: string }) {
  const acc = useAccount();
  const [skill, setSkill] = useState('0.55');
  const start = () => {
    const seats = mode === 'shift' ? SHIFT.crew : CURFEW.squads * CURFEW.squadSize;
    nav.start(
      new LocalConnection({
        mode: mode as ModeId,
        mapId: CREW_MAP[mode],
        playerName: acc.me?.user.name ?? (settings.get().playerName || 'Spieler'),
        bots: seats - 1,
        botSkill: +skill,
        tier: mode === 'shift' ? booksOf(false).shift.tier : undefined,
      }),
    );
  };
  return (
    <div className="gate-ways">
      <section className="card">
        <h3>Mit Bots</h3>
        <p>{TEXT[mode].bots}</p>
        <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
        <Button kind="primary" onClick={start} testId={testId}>
          {TEXT[mode].go}
        </Button>
        {friendsHere() && (
          <Button
            onClick={() => {
              friendsPick.mode = mode;
              nav.go('friends');
            }}
            testId="crew-friends"
          >
            Mit Freunden statt Bots
          </Button>
        )}
      </section>
    </div>
  );
}

/** Ablauf in vier Schritten; die Zeiten stehen in CURFEW */
export function CurfewRules() {
  const min = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const steps = [
    [`Einstieg · ${min(CURFEW.heist)}`, 'E halten zum Bohren. Klick, wenn der Zeiger im hellen Feld steht: Das geht schneller und ist leiser. Die Rohrpost bringt ein Stück sofort in Sicherheit.'],
    [`Stromausfall · ${min(CURFEW.dark)}`, 'Die Haupttresore gehen auf, in einem liegt das Nachtauge. Infizierte laufen dem Lärm und dem Licht nach.'],
    ['Wer stirbt, macht weiter', `Deine Beute bleibt liegen, du kommst als Infizierter zurück und jagst die anderen: ${CURFEW.bounty} Punkte je Mensch. Nach ${CURFEW.reborn} Fängen bist du einmal wieder Mensch.`],
    [`Letzter Zug · ${min(CURFEW.train)}`, `${CURFEW.seats} Plätze für ${CURFEW.squads * CURFEW.squadSize} Leute. Nur Beute im Zug und aus der Rohrpost zählt.`],
  ];
  return (
    <ol className="curfew-steps" data-testid="curfew-rules">
      {steps.map(([a, b]) => (
        <li key={a}>
          <b>{a}</b>
          <span>{b}</span>
        </li>
      ))}
    </ol>
  );
}
