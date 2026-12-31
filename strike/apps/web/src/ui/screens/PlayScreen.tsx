import { useEffect, useState } from 'react';
import { ARMS_LADDER, FRAG, MAPS, PERSON, type ModeId, type Team } from '@strike/shared';
import { LocalConnection } from '../../net/connection';
import { settings } from '../../settings';
import { useAccount } from '../account';
import { Button, Panel, Select, Slider } from '../common';
import { CrewPlay, SKILLS } from '../CrewPlay';
import type { Nav } from '../App';
import { OFFLINE_ONLY } from '../../offline';
import { BENCH_MAPS } from '../../game/benchmark';
import { artOf, PLAYS, type PlayId } from '../places';
import { Portrait } from '../PlayerCard';
import { usePrefetchedMap } from '../usePrefetchedMap';

const KEY = 'strike.play';
interface Choice {
  id: PlayId;
  map: string;
  ze: string;
  bots: number;
  zeBots: number;
  skill: string;
}
const bombMaps = MAPS.filter((m) => m.mode === 'bomb'),
  zeMaps = MAPS.filter((m) => m.mode === 'zombie');
/** Die letzte Wahl gilt beim nächsten Mal wieder */
function last(): Choice {
  const d: Choice = { id: 'bomb', map: 'dustfront', ze: 'ze_outbreak', bots: 5, zeBots: 7, skill: '0.55' };
  try {
    const s = { ...d, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Choice>) };
    return {
      id: PLAYS.some((p) => p.id === s.id) ? s.id : d.id,
      map: bombMaps.some((m) => m.id === s.map) ? s.map : d.map,
      ze: zeMaps.some((m) => m.id === s.ze) ? s.ze : d.ze,
      bots: Math.min(5, Math.max(1, +s.bots || d.bots)),
      zeBots: Math.min(15, Math.max(0, Number.isFinite(+s.zeBots) ? +s.zeBots : d.zeBots)),
      skill: SKILLS.some((k) => k.value === s.skill) ? s.skill : d.skill,
    };
  } catch {
    return d;
  }
}

export function MapPicker({ maps, value, onChange, testId }: { maps: typeof MAPS; value: string; onChange: (id: string) => void; testId: string }) {
  return (
    <div className="gate-maps" role="radiogroup" aria-label="Karte">
      {maps.map((m) => (
        <button key={m.id} role="radio" aria-checked={m.id === value} className={m.id === value ? 'on' : ''} style={{ backgroundImage: `url(${artOf(m.id)})` }} onClick={() => onChange(m.id)} data-testid={`${testId}-${m.id}`}>
          <span>{m.name.replace(/^ZE /, '')}</span>
        </button>
      ))}
    </div>
  );
}

export function PlayScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const name = acc.me?.user.name ?? (settings.get().playerName || 'Spieler');
  const [was] = useState(last);
  const [id, setId] = useState(was.id);
  const [map, setMap] = usePrefetchedMap(was.map);
  const [ze, setZe] = usePrefetchedMap(was.ze, false);
  const [bots, setBots] = useState(was.bots);
  const [zeBots, setZeBots] = useState(was.zeBots);
  const [skill, setSkill] = useState(was.skill);
  const [team, setTeam] = useState<'0' | '1' | '2'>('0');
  useEffect(() => localStorage.setItem(KEY, JSON.stringify({ id, map, ze, bots, zeBots, skill } satisfies Choice)), [id, map, ze, bots, zeBots, skill]);
  const p = PLAYS.find((x) => x.id === id)!;
  const art = (x: (typeof PLAYS)[number]) => x.art ?? (x.id === 'zombie' ? ze : map);
  const zombie = id === 'zombie',
    frag = id === 'deathmatch' || id === 'armsrace';
  const local = (mode: ModeId, mapId: string, n: number, more?: Partial<ConstructorParameters<typeof LocalConnection>[0]>) => nav.start(new LocalConnection({ mode, mapId, playerName: name, bots: n, botSkill: +skill, ...more }));
  const online = !OFFLINE_ONLY && acc.server === 'online';
  const strength = <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />;
  return (
    <Panel title="Play" onBack={() => nav.go('menu')} wide>
      <div className="play" style={{ ['--tint' as string]: p.tint }}>
        <div className="play-list" role="tablist" aria-label="Spielart">
          {PLAYS.map((x) => (
            <button key={x.id} role="tab" aria-selected={x.id === id} className={x.id === id ? 'on' : ''} style={{ backgroundImage: `url(${artOf((x.id !== id && x.tile) || art(x))})`, ['--tint' as string]: x.tint }} onClick={() => setId(x.id)} data-testid={`mode-${x.id}`}>
              <b>{x.name}</b>
              <span>{x.line}</span>
            </button>
          ))}
        </div>
        <section className="play-main" role="tabpanel" aria-label={p.name}>
          <header className="play-hero" style={{ backgroundImage: `url(${artOf(art(p))})` }}>
            <div>
              <h3>{p.name}</h3>
              <p>{id === 'deathmatch' ? `${p.text} Das erste Team mit ${FRAG.dmLimit} Abschüssen gewinnt.` : id === 'armsrace' ? `${ARMS_LADDER.length} Stufen. ${p.text}` : p.text}</p>
            </div>
            <figure>
              <Portrait who={p.who} />
              <figcaption>
                <b>{PERSON[p.who].name}</b>„{p.quote}“
              </figcaption>
            </figure>
          </header>
          {(id === 'bomb' || frag) && <MapPicker maps={bombMaps} value={map} onChange={setMap} testId="play-map" />}
          {zombie && <MapPicker maps={zeMaps} value={ze} onChange={setZe} testId="play-map" />}
          {id === 'curfew' && <CrewPlay nav={nav} mode="curfew" testId="play-offline-curfew" />}
          {id === 'shift' && <CrewPlay nav={nav} mode="shift" testId="play-offline-shift" />}
          {(id === 'bomb' || frag || zombie) && (
            <div className="gate-ways">
              {!OFFLINE_ONLY && (
                <section className="card">
                  <h3>Mit echten Spielern</h3>
                  {!online && <p className="error">Der Server ist gerade nicht erreichbar. Gegen Bots geht es trotzdem.</p>}
                  <p className="muted">{zombie ? 'Such dir einen laufenden Server aus oder mach einen neuen auf.' : id === 'bomb' ? 'Mit Wertung und Rang, oder einfach so.' : 'In ein laufendes Match einsteigen oder ein neues beginnen.'}</p>
                  {id === 'bomb' && (
                    <Button onClick={() => nav.go('ranked')} disabled={!online}>
                      Ranked 5v5
                    </Button>
                  )}
                  <Button onClick={() => nav.go(zombie ? 'zombie' : 'unranked')} disabled={!online}>
                    {zombie ? 'Serverliste' : 'Ohne Wertung'}
                  </Button>
                </section>
              )}
              <section className="card">
                <h3>Gegen Bots</h3>
                {zombie ? <Slider label="Bot-Überlebende" value={zeBots} min={0} max={15} step={1} onChange={setZeBots} /> : <Slider label="Spieler pro Team" value={bots} min={1} max={5} step={1} onChange={setBots} />}
                {strength}
                {id === 'bomb' && (
                  <Select
                    label="Team"
                    value={team}
                    options={[
                      { value: '0', label: 'Automatisch' },
                      { value: '1', label: 'KRAWALL (Angriff)' },
                      { value: '2', label: 'DEAD AIR (Verteidigung)' },
                    ]}
                    onChange={setTeam}
                  />
                )}
                {zombie ? (
                  <Button kind="primary" onClick={() => local('zombie', ze, zeBots)} testId="play-offline-ze">
                    Flucht starten
                  </Button>
                ) : id === 'bomb' ? (
                  <Button kind="primary" onClick={() => local('casual', map, bots, { team: (+team || undefined) as Team | undefined })} testId="play-offline-bots">
                    Match starten
                  </Button>
                ) : (
                  <Button kind="primary" onClick={() => local(id as ModeId, map, bots)} testId="play-offline-frag">
                    {p.name} starten
                  </Button>
                )}
                <p className="tag offline">Alle Mitspieler sind Bots und als BOT gekennzeichnet.</p>
              </section>
            </div>
          )}
          {id === 'drill' && (
            <>
              <div className="gate-ways">
                <section className="card">
                  <h3>Trainingsarena</h3>
                  <p>Anzeige von Tempo, Treffern und Rückstoß. Das Basic Training führt dich einmal durch alles.</p>
                  <Button kind="primary" onClick={() => local('practice', 'training', 0)} testId="play-training">
                    Training starten
                  </Button>
                  <Button onClick={() => local('practice', 'training', 0, { tutorial: true })} testId="play-tutorial">
                    Basic Training (geführt)
                  </Button>
                </section>
                <section className="card">
                  <h3>Grenade Lab</h3>
                  <p>Du siehst die Flugbahn vor dem Wurf und alle Stellen, von denen Bots werfen. Eigene Würfe speicherst du mit einem Tastendruck.</p>
                  <Button kind="primary" onClick={() => local('practice', map, 0, { nades: true, team: 1 })} testId="play-nades">
                    Übung auf {bombMaps.find((m) => m.id === map)?.name} starten
                  </Button>
                </section>
                <section className="card">
                  <h3>Leistungstest</h3>
                  <p>Feste Kamerafahrt, während zehn Bots spielen. Misst Bildrate und Bildzeiten mit deinen Einstellungen.</p>
                  <Button disabled={!(BENCH_MAPS as readonly string[]).includes(map)} onClick={() => local('casual', map, 5, { botSkill: 0.6, benchmark: true })} testId="play-bench">
                    Test auf {bombMaps.find((m) => m.id === map)?.name}
                  </Button>
                </section>
              </div>
              <h4>Karte für Grenade Lab und Leistungstest</h4>
              <MapPicker maps={bombMaps} value={map} onChange={setMap} testId="play-map" />
            </>
          )}
        </section>
      </div>
    </Panel>
  );
}
