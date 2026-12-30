import { useEffect, useState } from 'react';
import { GAME, isFragMode, MAPS, MODE_NAMES } from '@strike/shared';
import { api } from '../../net/api';
import { KEEP, ReplayConnection, replays } from '../../net/replay';
import { OFFLINE_ONLY } from '../../offline';
import { useAccount } from '../account';
import { Button, fmtTime, Panel, Spinner, useAsync } from '../common';
import type { Nav } from '../App';

const mapName = (id: string) => MAPS.find((m) => m.id === id)?.name ?? id;
const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });

/** Aufgezeichnete Matches: auf diesem Gerät gespielte und (mit Konto) die vom Server */
export function ReplaysScreen({ nav }: { nav: Nav }) {
  const me = useAccount().me;
  const [n, bump] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => replays.watch(() => bump((x) => x + 1)), []);
  const local = useAsync(() => replays.list(), [n]);
  const online = useAsync(() => (me && !OFFLINE_ONLY ? api.history() : Promise.resolve(null)), [me?.user.id]);

  const play = async (load: () => Promise<Uint8Array>) => {
    setBusy(true);
    try {
      nav.start(ReplayConnection.open(await load()));
    } catch (e) {
      nav.error((e as Error).message);
      setBusy(false);
    }
  };
  const server = online.data?.history.filter((h) => h.replay) ?? [];
  return (
    <Panel title="Aufzeichnungen" onBack={() => nav.go('menu')} wide>
      <p className="muted">Sieh dir gespielte Matches noch einmal an: aus der Sicht jedes Spielers oder mit freier Kamera, mit Zeitlupe und Sprung zu jeder Runde.</p>
      {!OFFLINE_ONLY && (
        <>
          <h3>Online-Matches</h3>
          {!me && <p className="muted">Melde dich an, um deine Online-Matches zu sehen.</p>}
          {online.error && <p className="error">{online.error}</p>}
          {me && !online.loading && !server.length && !online.error && <p className="muted">Noch keine Aufzeichnung. Sie entsteht, wenn ein Match zu Ende gespielt wurde.</p>}
          {server.length > 0 && (
            <table className="table" data-testid="replays-online">
              <tbody>
                {server.map((h) => (
                  <tr key={h.matchId}>
                    <td>{when(h.createdAt)}</td>
                    <td>{h.ranked ? 'Ranked' : h.mode === 'casual' ? 'Unranked' : MODE_NAMES[h.mode as keyof typeof MODE_NAMES]}</td>
                    <td>{mapName(h.mapId)}</td>
                    <td>
                      {h.score[0]}:{h.score[1]}
                    </td>
                    <td className="replay-actions">
                      <Button kind="primary" disabled={busy} onClick={() => void play(() => api.replay(h.matchId))} testId="replay-watch">
                        Ansehen
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3>Auf diesem Gerät</h3>
        </>
      )}
      {local.loading && !local.data && <Spinner />}
      {local.error && <p className="error">{local.error}</p>}
      {local.data?.length === 0 && <p className="muted">Noch keine Aufzeichnung. Spiele ein Match gegen Bots; es wird automatisch aufgezeichnet, auch wenn du es nach mehr als einer Minute verlässt.</p>}
      {!!local.data?.length && (
        <table className="table" data-testid="replays-local">
          <tbody>
            {local.data.map((r) => (
              <tr key={r.id}>
                <td>{when(r.head.at)}</td>
                <td>{isFragMode(r.head.mode) || r.head.mode === 'zombie' || r.head.mode === 'curfew' || r.head.mode === 'shift' ? MODE_NAMES[r.head.mode] : r.head.title}</td>
                <td>{mapName(r.head.map)}</td>
                <td>{r.head.result ? `${r.head.result.score[0]}:${r.head.result.score[1]}` : 'nicht zu Ende gespielt'}</td>
                <td>{fmtTime((r.head.to - r.head.from) / GAME.tickRate)} min</td>
                <td className="replay-actions">
                  <Button kind="primary" disabled={busy} onClick={() => void play(() => replays.load(r.id))} testId="replay-watch">
                    Ansehen
                  </Button>
                  <Button disabled={busy} onClick={() => void replays.remove(r.id)} title="Diese Aufzeichnung löschen" testId="replay-delete">
                    Löschen
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">Es bleiben die letzten {KEEP} Aufzeichnungen auf dem Gerät. Nach einem Umbau einer Map lassen sich ihre alten Aufzeichnungen nicht mehr abspielen.</p>
    </Panel>
  );
}
