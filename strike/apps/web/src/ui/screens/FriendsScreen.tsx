import { useEffect, useRef, useState } from 'react';
import { isSeatMode, MAPS, MODE_NAMES } from '@strike/shared';
import { booksOf } from '../../books';
import { hostFriendsGame, joinFriendsGame, lobbyGames, LOBBY_TAG, type FriendsMode, type LobbyGame } from '../../net/friends';
import { getRoom, type RoomLike, type RoomPeer } from '../../net/roomLink';
import { settings, useSettings } from '../../settings';
import { Button, Panel, Select, Slider, Spinner } from '../common';
import type { Nav } from '../App';
import { CREW_MAP, friendsPick } from '../CrewPlay';
import { NightBoard } from '../night';
import { TierPick } from '../shiftBoard';
import { usePrefetchedMap } from '../usePrefetchedMap';

const SKILLS = [
  { value: '0.3', label: 'Leicht' },
  { value: '0.55', label: 'Normal' },
  { value: '0.8', label: 'Schwer' },
];

/**
 * Freunde-Spiel im Artefakt: zeigt nur echte Daten aus dem Live-Kanal (wer die Seite gerade offen hat, welche Spiele
 * gehostet werden). Ohne Kanal wird erklärt, warum – es gibt keine Knöpfe, die nichts tun.
 */
export function FriendsScreen({ nav }: { nav: Nav }) {
  const s = useSettings();
  const [room, setRoom] = useState<RoomLike | null | undefined>(undefined);
  const [peers, setPeers] = useState<readonly RoomPeer[]>([]);
  const [mode, setMode] = useState<FriendsMode>(friendsPick.mode);
  const [map, setMap] = usePrefetchedMap('dustfront');
  const [zeMap, setZeMap] = usePrefetchedMap('ze_outbreak', false);
  const [size, setSize] = useState(3);
  const [zeBots, setZeBots] = useState(6);
  const [skill, setSkill] = useState('0.55');
  const [busy, setBusy] = useState<string | null>(null);
  const joining = useRef<AbortController | null>(null);
  // Wer den Bildschirm verlässt, wird nicht später doch noch in ein Spiel geholt
  useEffect(() => () => joining.current?.abort(), []);

  useEffect(() => {
    let alive = true;
    let unsub = () => {};
    void getRoom().then((r) => {
      if (!alive) return;
      setRoom(r);
      if (!r) return;
      unsub = r.onPeers((c) => setPeers(c.peers));
      // Sich selbst im Raum als Spieler dieses Spiels zeigen (ohne offenes Spiel)
      void r.presence({ s: LOBBY_TAG, n: settings.get().playerName || 'Spieler' }).catch(() => undefined);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const name = s.playerName.trim() || 'Spieler';
  const games = lobbyGames(peers);
  const here = peers.filter((p) => (p.presence as { s?: unknown }).s === LOBBY_TAG).length;

  const host = async () => {
    setBusy('host');
    try {
      nav.start(await hostFriendsGame({ mode, mapId: isSeatMode(mode) ? CREW_MAP[mode] : mode === 'zombie' ? zeMap : map, tier: mode === 'shift' ? booksOf(false).shift.tier : undefined, playerName: name, bots: mode === 'zombie' ? zeBots : size, botSkill: +skill }));
    } catch (e) {
      nav.error(`Hosten fehlgeschlagen: ${(e as Error).message}`);
      setBusy(null);
    }
  };
  const join = async (g: LobbyGame) => {
    setBusy(g.code);
    const ctl = (joining.current = new AbortController());
    try {
      nav.start(await joinFriendsGame(g, name, ctl.signal));
    } catch (e) {
      if (!ctl.signal.aborted) nav.error(`Beitreten fehlgeschlagen: ${(e as Error).message}`);
      setBusy(null);
    }
  };

  return (
    <Panel title="Mit Freunden spielen" onBack={() => nav.go('menu')} wide>
      {room === undefined && (
        <p className="muted">
          <Spinner /> Verbinde mit dem Live-Kanal des Artefakts …
        </p>
      )}
      {room === null && (
        <div className="card">
          <h3>Kein Live-Kanal in dieser Ansicht</h3>
          <p>
            Das Freunde-Spiel funktioniert nur, wenn das Spiel als Claude-Artefakt geöffnet ist und du dort angemeldet bist. Wer über einen öffentlichen Link
            ohne Anmeldung kommt, bekommt keinen Live-Kanal. Die Offline-Modi unter „Spielen“ funktionieren trotzdem.
          </p>
        </div>
      )}
      {room && (
        <>
          <label className="row">
            <span>Dein Name</span>
            <input data-testid="friends-name" value={s.playerName} maxLength={16} placeholder="Spieler" onChange={(e) => settings.set({ playerName: e.target.value })} />
          </label>
          <p className="muted small" data-testid="friends-here">
            Gerade auf dieser Seite: {here} {here === 1 ? 'Person (du)' : 'Personen'} · offene Spiele: {games.length}
          </p>
          <div className="cards">
            <section className="card" style={isSeatMode(mode) ? { gridColumn: '1 / -1' } : undefined}>
              <h3>Spiel hosten</h3>
              <Select
                label="Modus"
                value={mode}
                options={[
                  { value: 'casual', label: '5v5 Bombe (Bots füllen auf)' },
                  { value: 'deathmatch', label: 'Deathmatch (Bots füllen auf)' },
                  { value: 'armsrace', label: 'Wettrüsten (Bots füllen auf)' },
                  { value: 'shift', label: 'Letzte Schicht (zu viert, Bots füllen auf)' },
                  { value: 'curfew', label: 'Sperrstunde (bis zu sechs, Bots füllen auf)' },
                  { value: 'zombie', label: 'Zombie Escape' },
                  { value: 'practice', label: 'Granatenübung' },
                ]}
                onChange={(m) => setMode((friendsPick.mode = m))}
              />
              {mode === 'shift' ? (
                <>
                  <p className="muted">Deine Freunde kämpfen auf der Bohrinsel an deiner Seite. Jeder sammelt Ruf und Sammlung auf seinem eigenen Gerät.</p>
                  <TierPick />
                </>
              ) : mode === 'curfew' ? (
                <>
                  <p className="muted">Deine Freunde kommen in deinen Trupp, ab dem vierten in den nächsten. Jeder sammelt Ruf, Aufträge und Vitrine auf seinem eigenen Gerät.</p>
                  <NightBoard next={false} />
                </>
              ) : mode !== 'zombie' ? (
                <>
                  <Select label="Map" value={map} options={MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: m.name }))} onChange={setMap} />
                  {mode !== 'practice' && <Slider label="Spieler pro Team" value={size} min={1} max={5} step={1} onChange={setSize} />}
                </>
              ) : (
                <>
                  <Select label="Map" value={zeMap} options={MAPS.filter((m) => m.mode === 'zombie').map((m) => ({ value: m.id, label: m.name }))} onChange={setZeMap} />
                  <Slider label="Bot-Überlebende" value={zeBots} min={0} max={12} step={1} onChange={setZeBots} />
                </>
              )}
              {mode === 'practice' ? <p className="muted">Ohne Gegner: Bis zu fünf Leute üben zusammen, jeder sieht die Würfe der anderen. Gespeicherte Wurfstellen lassen sich teilen.</p> : <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />}
              <p className="tag">Dein Browser rechnet das Spiel für alle. Tab im Vordergrund lassen – im Hintergrund pausiert es.</p>
              <Button kind="primary" onClick={host} disabled={!!busy} testId="friends-host">
                {busy === 'host' ? 'Starte …' : 'Spiel hosten'}
              </Button>
            </section>
            <section className="card" data-testid="friends-games">
              <h3>Offene Spiele</h3>
              {games.length === 0 && <p className="muted">Noch niemand hostet. Sobald ein Freund mit dieser Seite ein Spiel startet, erscheint es hier.</p>}
              {games.map((g) => (
                <div key={g.peer + g.code} className="row">
                  <span>
                    {g.host} · {MAPS.find((m) => m.id === g.mapId)?.name} · {g.mode === 'practice' ? 'Granatenübung' : MODE_NAMES[g.mode]} · {g.humans}/{g.max}
                  </span>
                  <Button onClick={() => void join(g)} disabled={!!busy || g.humans >= g.max} testId="friends-join">
                    {busy === g.code ? 'Verbinde …' : g.humans >= g.max ? 'Voll' : 'Beitreten'}
                  </Button>
                </div>
              ))}
              {busy && busy !== 'host' && (
                <div className="row" data-testid="friends-wait">
                  <span className="muted small">
                    <Spinner /> Warte auf den Host. Lädt er selbst noch, kann das bis zu einer Minute dauern.
                  </span>
                  <Button onClick={() => joining.current?.abort()} testId="friends-cancel">
                    Abbrechen
                  </Button>
                </div>
              )}
              <p className="tag">So kommen Freunde dazu: Teile dieses Artefakt über „Teilen“ mit ihnen (sie brauchen ein Claude-Konto). Sie öffnen es, wählen „Mit Freunden“ und klicken auf „Beitreten“.</p>
            </section>
          </div>
          <p className="muted small">
            Ehrlicher Hinweis: Der Host hat volle Kontrolle über das Spiel (Schummeln ist möglich), alle Teilnehmer sehen die Spieldaten des Kanals, und nichts
            wird gespeichert (nur eigene Wurfstellen, auf deinem Gerät). Die Verzögerung hängt vom Kanal der Plattform ab und ist höher als auf einem eigenen Gameserver.
          </p>
        </>
      )}
    </Panel>
  );
}
