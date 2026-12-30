import { NightBoard } from '../night';
import { shiftBook } from '../../shift';
import { ShiftBoard } from '../shiftBoard';
import { useState } from 'react';
import { ARMS_LADDER, CURFEW, FRAG, MAPS, SHIFT, type ModeId, type Team } from '@strike/shared';
import { LocalConnection } from '../../net/connection';
import { settings } from '../../settings';
import { useAccount } from '../account';
import { Button, Panel, Select, Slider } from '../common';
import type { Nav } from '../App';
import { OFFLINE_ONLY } from '../../offline';
import { BENCH_MAPS } from '../../game/benchmark';
import { usePrefetchedMap } from '../usePrefetchedMap';

const SKILLS = [
  { value: '0.3', label: 'Leicht' },
  { value: '0.55', label: 'Normal' },
  { value: '0.8', label: 'Schwer' },
  { value: '0.95', label: 'Experte' },
];

export function PlayScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const name = acc.me?.user.name ?? (settings.get().playerName || 'Spieler');
  const [map, setMap] = usePrefetchedMap('dustfront');
  const [bots, setBots] = useState(5);
  const [skill, setSkill] = useState('0.55');
  const [team, setTeam] = useState<'0' | '1' | '2'>('0');
  const [fragMode, setFragMode] = useState<'deathmatch' | 'armsrace'>('deathmatch');
  const [zeMap, setZeMap] = usePrefetchedMap('ze_outbreak', false);
  const [zeBots, setZeBots] = useState(7);
  const [benchMap, setBenchMap] = usePrefetchedMap('ironworks', false);

  const local = (mode: ModeId, mapId: string, n: number, t?: Team) => nav.start(new LocalConnection({ mode, mapId, playerName: name, bots: n, botSkill: +skill, team: t, tier: mode === 'shift' ? shiftBook.get().tier : undefined }));
  const online = acc.server === 'online';
  return (
    <Panel title="Spielen" onBack={() => nav.go('menu')} wide>
      <div className="cards">
        <section className="card">
          <h3>Trainingsarena</h3>
          <p>PROVING GROUNDS: Geraden, Kurven, Sprünge, Hindernisse, statische und bewegte Ziele, Distanzmarken. Anzeige von Tempo, Treffern und Rückstoß.</p>
          <p className="tag offline">Offline · läuft komplett im Browser</p>
          <div className="row-actions">
            <Button kind="primary" onClick={() => local('practice', 'training', 0)} testId="play-training">
              Training starten
            </Button>
            <Button onClick={() => nav.start(new LocalConnection({ mode: 'practice', mapId: 'training', playerName: name, bots: 0, botSkill: +skill, tutorial: true }))} testId="play-tutorial">
              Grundkurs (geführt)
            </Button>
          </div>
        </section>
        <section className="card">
          <h3>Granatenübung</h3>
          <p>Alle Granaten ohne Ende auf den echten Bombenmaps, ohne Gegner. Die Flugbahn siehst du vor dem Wurf, dazu alle Stellen, von denen die Bots Rauch und Blendgranaten werfen. Eigene Würfe speicherst du mit einem Tastendruck.</p>
          <Select label="Map" value={map} options={MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: `${m.name} – ${m.subtitle}` }))} onChange={setMap} />
          <p className="tag offline">Offline · läuft komplett im Browser</p>
          <Button kind="primary" onClick={() => nav.start(new LocalConnection({ mode: 'practice', nades: true, mapId: map, playerName: name, bots: 0, botSkill: +skill, team: 1 }))} testId="play-nades">
            Übung starten
          </Button>
        </section>
        <section className="card">
          <h3>Offline gegen Bots (5v5 Bombe)</h3>
          <Select label="Map" value={map} options={MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: `${m.name} – ${m.subtitle}` }))} onChange={setMap} />
          <Slider label="Spieler pro Team" value={bots} min={1} max={5} step={1} onChange={setBots} />
          <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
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
          <p className="tag offline">Offline · alle Mitspieler sind als BOT gekennzeichnete Bots</p>
          <Button kind="primary" onClick={() => local('casual', map, bots, (+team || undefined) as Team | undefined)} testId="play-offline-bots">
            Match starten
          </Button>
        </section>
        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h3>Letzte Schicht</h3>
          <p>
            Zu viert auf der Bohrinsel BLACKTIDE, mitten im Sturm. Zehn Wellen klettern über die Reling, das Meer steigt. Nach jeder Welle wählst du eine von drei Verbesserungen. Nach Welle 5 und 10 kommt ein Boss, danach holt euch der Hubschrauber.
          </p>
          <ShiftBoard>
            <div>
              <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
              <p className="tag offline">Offline · deine drei Kollegen sind als BOT gekennzeichnete Bots</p>
              <Button kind="primary" onClick={() => local('shift', 'blacktide', SHIFT.crew - 1)} testId="play-offline-shift">
                Schicht antreten
              </Button>
            </div>
          </ShiftBoard>
        </section>
        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <h3>Sperrstunde</h3>
          <p>
            Vier Trupps zu dritt brechen nachts in Neon ein. Bohrt Kisten und Tresore auf, dann fällt der Strom aus: Infizierte jagen alles, was Lärm macht oder leuchtet. Wer stirbt, jagt als Infizierter weiter. Der letzte Zug hat {CURFEW.seats} Plätze für {CURFEW.squads * CURFEW.squadSize} Leute. Es gewinnt der Trupp
            mit der meisten Beute im Zug.
          </p>
          <NightBoard />
          <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
          <p className="tag offline">Offline · alle anderen elf sind als BOT gekennzeichnete Bots</p>
          <Button kind="primary" onClick={() => local('curfew', 'neon', CURFEW.squads * CURFEW.squadSize - 1)} testId="play-offline-curfew">
            Einbruch starten
          </Button>
        </section>
        <section className="card">
          <h3>Offline Deathmatch und Wettrüsten</h3>
          <Select
            label="Modus"
            value={fragMode}
            options={[
              { value: 'deathmatch', label: 'Deathmatch' },
              { value: 'armsrace', label: 'Wettrüsten' },
            ]}
            onChange={setFragMode}
          />
          <p>
            {fragMode === 'deathmatch'
              ? `Team gegen Team mit sofortigem Wiedereinstieg und freier Waffenwahl. Wer zuerst ${FRAG.dmLimit} Abschüsse hat, gewinnt.`
              : `Jeder Abschuss gibt dir die nächste Waffe, ${ARMS_LADDER.length} Stufen. Wer am Ende mit dem Messer trifft, gewinnt. Ein Messertreffer wirft den Gegner eine Stufe zurück.`}
          </p>
          <Select label="Map" value={map} options={MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: `${m.name} – ${m.subtitle}` }))} onChange={setMap} />
          <Slider label="Spieler pro Team" value={bots} min={1} max={5} step={1} onChange={setBots} />
          <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
          <p className="tag offline">Offline · alle Mitspieler sind als BOT gekennzeichnete Bots</p>
          <Button kind="primary" onClick={() => local(fragMode, map, bots)} testId="play-offline-frag">
            {fragMode === 'deathmatch' ? 'Deathmatch starten' : 'Wettrüsten starten'}
          </Button>
        </section>
        <section className="card">
          <h3>Offline Zombie Escape</h3>
          <Select label="Map" value={zeMap} options={MAPS.filter((m) => m.mode === 'zombie').map((m) => ({ value: m.id, label: `${m.name} – ${m.subtitle}` }))} onChange={setZeMap} />
          <Slider label="Bot-Überlebende" value={zeBots} min={0} max={15} step={1} onChange={setZeBots} />
          <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
          <p className="tag offline">Offline · Zombies werden von der Server-KI (lokal) gesteuert</p>
          <Button kind="primary" onClick={() => local('zombie', zeMap, zeBots)} testId="play-offline-ze">
            Flucht starten
          </Button>
        </section>
        <section className="card">
          <h3>Leistungstest</h3>
          <p>Feste Kamerafahrt (30–60 s) über die Map, während 5 gegen 5 Bots spielen. Misst Bildrate, 1 % low, Bildzeit-Spitzen und Draw Calls mit deinen aktuellen Grafikeinstellungen.</p>
          <Select label="Map" value={benchMap} options={MAPS.filter((m) => (BENCH_MAPS as readonly string[]).includes(m.id)).map((m) => ({ value: m.id, label: `${m.name} – ${m.subtitle}` }))} onChange={setBenchMap} />
          <p className="tag offline">Offline · Ergebnis zum Kopieren, letzte 10 werden gespeichert</p>
          <Button kind="primary" onClick={() => nav.start(new LocalConnection({ mode: 'casual', mapId: benchMap, playerName: name, bots: 5, botSkill: 0.6, benchmark: true }))} testId="play-bench">
            Test starten
          </Button>
        </section>
        {!OFFLINE_ONLY && <section className="card">
          <h3>Online</h3>
          <p>Autoritativer Gameserver mit Vorhersage, Interpolation und Lag-Kompensation.</p>
          {!online && <p className="error">Server nicht erreichbar – nur Offline-Modi verfügbar.</p>}
          <div className="col-actions">
            <Button onClick={() => nav.go('ranked')} disabled={!online}>
              Ranked 5v5
            </Button>
            <Button onClick={() => nav.go('unranked')} disabled={!online}>
              Unranked, Deathmatch, Wettrüsten
            </Button>
            <Button onClick={() => nav.go('zombie')} disabled={!online}>
              Zombie-Escape-Server
            </Button>
          </div>
        </section>}
      </div>
    </Panel>
  );
}
