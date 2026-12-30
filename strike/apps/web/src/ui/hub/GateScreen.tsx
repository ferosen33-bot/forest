import { nightBook } from '../../night';
import { NightBoard } from '../night';
import { useEffect, useState } from 'react';
import { ARMS_LADDER, CURFEW, FRAG, getMap, MAPS, type HubStation, type ModeId, type Team } from '@strike/shared';
import { BENCH_MAPS } from '../../game/benchmark';
import { assetUrl } from '../../game/render/assets';
import { LocalConnection, online, type GameConnection, type OpenMode } from '../../net/connection';
import { group } from '../../net/group';
import { OFFLINE_ONLY } from '../../offline';
import { settings } from '../../settings';
import { useAccount } from '../account';
import type { Nav } from '../App';
import { Button, Panel, Select, Slider, Spinner } from '../common';
import { useGroupLock } from '../GroupBox';
import { LoginForm } from '../screens/AccountBox';
import { ServerList } from '../screens/ServerBrowser';
import { usePrefetchedMap } from '../usePrefetchedMap';

export const SKILLS = [
  { value: '0.3', label: 'Leicht' },
  { value: '0.55', label: 'Normal' },
  { value: '0.8', label: 'Schwer' },
  { value: '0.95', label: 'Experte' },
];
type GateMode = OpenMode | 'zombie';
/** SPERRSTUNDE läuft vorerst nur gegen Bots und nur auf Neon District; eigenes Ziel ohne eigenen Ort auf der Insel */
const CURFEW_MAP = 'neon';
export const curfewStation = (): HubStation => ({ ...getMap('hub').hub!.stations.find((s) => s.id === CURFEW_MAP)!, id: 'curfew', name: 'SPERRSTUNDE', hint: 'Vier Trupps, eine dunkle Stadt, ein letzter Zug – gegen Bots', color: 0xffd166 });
const MODES: { id: OpenMode | 'curfew'; name: string; text: string }[] = [
  { id: 'casual', name: '5v5 Bombe', text: 'Ein Team legt die Bombe, das andere verhindert es. Wer zuerst 13 Runden hat, gewinnt.' },
  { id: 'deathmatch', name: 'Deathmatch', text: `Sofort wieder dabei, freie Waffenwahl. Das erste Team mit ${FRAG.dmLimit} Abschüssen gewinnt.` },
  { id: 'armsrace', name: 'Wettrüsten', text: `Jeder Abschuss bringt die nächste Waffe, ${ARMS_LADDER.length} Stufen bis zum Messer.` },
  { id: 'curfew', name: 'Sperrstunde', text: `Neu, gegen Bots: Vier Dreiertrupps stehlen Beute, dann fällt der Strom aus. Im letzten Zug sind ${CURFEW.seats} Plätze.` },
];
export const gatePicture = (map: string) => assetUrl(`hub/${map}.jpg`);
const playerName = () => settings.get().playerName || 'Spieler';

/** Hinter einem Tor: Karte und Modus stehen fest oder werden hier gewählt, dann online oder gegen Bots los */
export function GateScreen({ nav, station, zombie }: { nav: Nav; station: HubStation | null; zombie: boolean }) {
  const acc = useAccount();
  const maps = MAPS.filter((m) => m.mode === (zombie ? 'zombie' : 'bomb'));
  const night = station?.id === 'curfew';
  const fixed = station?.map ?? null;
  const [map, setMap] = usePrefetchedMap(fixed ?? maps[0].id);
  const [mode, setMode] = useState<OpenMode | 'curfew'>(night ? 'curfew' : 'casual');
  const curfew = !zombie && mode === 'curfew';
  const [bots, setBots] = useState(zombie ? 7 : 5);
  const [skill, setSkill] = useState('0.55');
  const [team, setTeam] = useState<'0' | '1' | '2'>('0');
  const [busy, setBusy] = useState(false);
  const lock = useGroupLock();
  // Durch ein anderes Tor gegangen
  useEffect(() => {
    if (fixed) setMap(fixed);
  }, [fixed, setMap]);
  const info = maps.find((m) => m.id === map) ?? maps[0];
  const name = acc.me?.user.name ?? playerName();
  const what: GateMode = zombie ? 'zombie' : mode === 'curfew' ? 'casual' : mode;
  const pick = (m: OpenMode | 'curfew') => {
    setMode(m);
    if (m === 'curfew') setMap(CURFEW_MAP);
  };

  const local = (o: Partial<ConstructorParameters<typeof LocalConnection>[0]> & { mode: ModeId }) => nav.start(new LocalConnection({ mapId: map, playerName: name, bots: 0, botSkill: +skill, ...o }));
  const join = async (f: () => Promise<GameConnection>) => {
    if (group.together) return group.startOpen(what, map);
    setBusy(true);
    try {
      nav.start(await f());
    } catch (e) {
      nav.error(`Beitritt fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const ranked = station?.id === 'ranked';

  return (
    <Panel title={night ? 'Sperrstunde' : fixed ? info.name : ranked ? 'Signal-Arena' : zombie ? 'Zombie Escape' : 'Terminal'} onBack={() => nav.go('menu')} wide>
      <div className="gate" data-testid="gate">
        {ranked && <p className="gate-note">Ranked braucht den Online-Server. Hier spielst du die gleichen Regeln gegen Bots, ohne Wertung.</p>}
        <div className="gate-hero" style={{ backgroundImage: `url(${gatePicture(curfew ? 'curfew' : info.id)})` }}>
          <div>
            <h3>{info.name}</h3>
            <p>{info.subtitle}</p>
          </div>
        </div>
        {!fixed && !curfew && (
          <div className="gate-maps" role="radiogroup" aria-label="Karte">
            {maps.map((m) => (
              <button key={m.id} role="radio" aria-checked={m.id === map} className={m.id === map ? 'on' : ''} style={{ backgroundImage: `url(${gatePicture(m.id)})` }} onClick={() => setMap(m.id)} data-testid={`gate-map-${m.id}`}>
                <span>{m.name}</span>
              </button>
            ))}
          </div>
        )}
        {!zombie && !ranked && !night && (
          <div className="gate-modes" role="radiogroup" aria-label="Modus">
            {MODES.filter((m) => m.id !== 'curfew' || !fixed || fixed === CURFEW_MAP).map((m) => (
              <button key={m.id} role="radio" aria-checked={m.id === mode} className={m.id === mode ? 'on' : ''} onClick={() => pick(m.id)} data-testid={`gate-mode-${m.id}`}>
                <b>{m.name}</b>
                <span>{m.text}</span>
              </button>
            ))}
          </div>
        )}
        {zombie && <p>Zusammen zum Rettungspunkt: Haltet die Horde auf, bis sich die Tore öffnen, und lauft weiter. Wer gebissen wird, wechselt die Seite.</p>}
        {curfew && <NightBoard />}
        {curfew && (
          <details className="nb-rules" open={!nightBook.get().nights}>
            <summary>So läuft eine Nacht ab</summary>
            <CurfewRules />
          </details>
        )}
        <div className="gate-ways">
          {!OFFLINE_ONLY && !ranked && !curfew && (
            <section className="card">
              <h3>Mit echten Spielern</h3>
              {acc.server !== 'online' ? (
                <p className="error">Der Server ist gerade nicht erreichbar. Gegen Bots geht es trotzdem.</p>
              ) : !acc.me ? (
                <LoginForm nav={nav} />
              ) : (
                <>
                  <p className="muted">{zombie ? 'Du landest auf einem laufenden Server mit freiem Platz oder auf einem neuen.' : 'Du landest in einem laufenden Match mit freiem Platz oder in einem neuen. Freie Plätze füllen gekennzeichnete Bots.'}</p>
                  <Button kind="primary" disabled={busy || !!lock} onClick={() => void join(() => (zombie ? online.quickZombie(map) : online.casual(map, mode as OpenMode)))} testId="gate-online">
                    {busy ? <Spinner /> : group.together ? 'Mit der Gruppe spielen' : 'Jetzt mitspielen'}
                  </Button>
                  {lock && <p className="muted">{lock}</p>}
                </>
              )}
            </section>
          )}
          <section className="card">
            <h3>Gegen Bots</h3>
            {curfew ? (
              <p>Zwei Bots sind in deinem Trupp, neun in den drei anderen. Alle sind als BOT gekennzeichnet.</p>
            ) : (
              <Slider label={zombie ? 'Bot-Überlebende' : 'Spieler pro Team'} value={bots} min={zombie ? 0 : 1} max={zombie ? 15 : 5} step={1} onChange={setBots} />
            )}
            <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
            {mode === 'casual' && !zombie && (
              <Select
                label="Team"
                value={team}
                options={[
                  { value: '0', label: 'Automatisch' },
                  { value: '1', label: 'Angreifer (RAVEN)' },
                  { value: '2', label: 'Verteidiger (AEGIS)' },
                ]}
                onChange={setTeam}
              />
            )}
            <Button kind={OFFLINE_ONLY || ranked || curfew ? 'primary' : undefined} onClick={() => local(curfew ? { mode: 'curfew', mapId: CURFEW_MAP, bots: CURFEW.squads * CURFEW.squadSize - 1 } : { mode: what, bots, ...(what === 'casual' && +team ? { team: +team as Team } : {}) })} testId="gate-bots">
              {curfew ? 'Einbruch starten' : zombie ? 'Flucht starten' : 'Match starten'}
            </Button>
          </section>
        </div>
        {!zombie && !ranked && !curfew && (
          <div className="row-actions">
            <Button onClick={() => local({ mode: 'practice', nades: true, team: 1 })} testId="gate-nades">
              Granaten üben
            </Button>
            {(BENCH_MAPS as readonly string[]).includes(map) && (
              <Button onClick={() => local({ mode: 'casual', bots: 5, botSkill: 0.6, benchmark: true })} testId="gate-bench">
                Leistungstest
              </Button>
            )}
            {acc.server === 'online' && acc.me && (
              <Button onClick={() => nav.go('servers')} testId="gate-servers">
                Alle Server
              </Button>
            )}
          </div>
        )}
        {zombie && acc.server === 'online' && acc.me && (
          <div className="row-actions">
            <Button onClick={() => nav.go('zombie')} testId="gate-servers">
              Alle Server und eigenen erstellen
            </Button>
          </div>
        )}
        {!OFFLINE_ONLY && !ranked && !curfew && acc.server === 'online' && acc.me && (
          <>
            <h3>Laufende Server auf {info.name}</h3>
            <ServerList key={what} mode={what} nav={nav} mapFilter={map} />
          </>
        )}
      </div>
    </Panel>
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

const DRILLS = {
  training: { title: 'Proving Grounds', text: 'Freies Training: Geraden, Kurven, Sprünge, stehende und bewegte Ziele. Du siehst Tempo, Treffer und Rückstoß.', go: 'Training starten' },
  tutorial: { title: 'Grundkurs', text: 'Laufen, zielen, schießen, nachladen, werfen, Bombe legen: Schritt für Schritt erklärt.', go: 'Grundkurs starten' },
  nades: { title: 'Granatenübung', text: 'Alle Granaten ohne Ende, ohne Gegner. Du siehst die Flugbahn vor dem Wurf und kannst gute Würfe speichern.', go: 'Übung starten' },
} as const;
export type Drill = keyof typeof DRILLS;

/** Übungen: ein Klick, dann geht es los */
export function DrillScreen({ nav, drill }: { nav: Nav; drill: Drill }) {
  const acc = useAccount();
  const d = DRILLS[drill];
  const maps = MAPS.filter((m) => m.mode === 'bomb');
  const [map, setMap] = usePrefetchedMap(drill === 'nades' ? maps[0].id : 'training');
  const start = () =>
    nav.start(new LocalConnection({ mode: 'practice', mapId: map, playerName: acc.me?.user.name ?? playerName(), bots: 0, botSkill: 0.55, ...(drill === 'tutorial' && { tutorial: true }), ...(drill === 'nades' && { nades: true, team: 1 as Team }) }));
  return (
    <Panel title={d.title} onBack={() => nav.go('menu')}>
      <div className="gate" data-testid="drill">
        <p>{d.text}</p>
        {drill === 'nades' && (
          <div className="gate-maps" role="radiogroup" aria-label="Karte">
            {maps.map((m) => (
              <button key={m.id} role="radio" aria-checked={m.id === map} className={m.id === map ? 'on' : ''} style={{ backgroundImage: `url(${gatePicture(m.id)})` }} onClick={() => setMap(m.id)}>
                <span>{m.name}</span>
              </button>
            ))}
          </div>
        )}
        <Button kind="primary" onClick={start} testId="drill-start">
          {d.go}
        </Button>
      </div>
    </Panel>
  );
}
