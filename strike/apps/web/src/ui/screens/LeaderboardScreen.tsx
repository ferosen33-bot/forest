import { api } from '../../net/api';
import { Panel, Spinner, useAsync } from '../common';
import type { Nav } from '../App';
import { RankBadge } from '../RankBadge';

export function LeaderboardScreen({ nav }: { nav: Nav }) {
  const lb = useAsync(() => api.leaderboard(), []);
  return (
    <Panel title={`Leaderboard${lb.data ? ` – ${lb.data.seasonName ?? `Season ${lb.data.season}`}` : ''}`} onBack={() => nav.go('menu')} wide>
      {lb.loading && <Spinner />}
      {lb.error && <p className="error">{lb.error}</p>}
      {lb.data?.seasonStart && (
        <p className="muted" data-testid="season-info">
          Läuft seit {new Date(lb.data.seasonStart).toLocaleDateString('de-DE')}. Zum Saisonwechsel werden die Endränge archiviert und die Wertung halb zur Mitte zurückgesetzt; danach sind wieder Platzierungsspiele nötig.
        </p>
      )}
      {lb.data && (
        <table className="table" data-testid="leaderboard">
          <thead>
            <tr>
              <th>#</th>
              <th>Name</th>
              <th>Rang</th>
              <th>Matches</th>
              <th>Siege</th>
            </tr>
          </thead>
          <tbody>
            {lb.data.entries.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">
                  Noch keine platzierten Spieler in dieser Saison. Die Rangliste zeigt nur echte, registrierte Spieler nach ihren Platzierungsspielen.
                </td>
              </tr>
            )}
            {lb.data.entries.map((e) => (
              <tr key={e.pos}>
                <td>{e.pos}</td>
                <td>{e.name}</td>
                <td>
                  <RankBadge rank={e.rank} size={26} showName animated={false} />
                </td>
                <td>{e.matches}</td>
                <td>{e.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
