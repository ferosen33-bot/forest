import { useCallback, useEffect, useState } from 'react';
import { adminApi, type AdminError, type BackupState } from '../../net/api';
import { Button, Spinner } from '../common';

const KIND: Record<string, string> = {
  fehler: 'Programmfehler',
  promise: 'Programmfehler (im Hintergrund)',
  anzeige: 'Oberfläche abgestürzt',
  bild: 'Zeichnen fehlgeschlagen',
  webgl: 'Grafikkarte',
  raum: 'Match oder Gruppe',
  http: 'Anfrage',
  absturz: 'Server abgestürzt',
};
const when = (ms: number) => new Date(ms).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const mb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(b < 1e7 ? 2 : 0)} MB`).replace('.', ',');

/** Reiter „Betrieb“: Sicherungskopien und gemeldete Fehler */
export function AdminOps({ token }: { token: string }) {
  const [data, setData] = useState<{ errors: AdminError[]; backup: BackupState | null } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    adminApi.errors(token).then(
      (d) => (setData(d), setError(null)),
      (e: Error) => setError(e.message),
    );
  }, [token]);
  useEffect(load, [load]);
  const clear = (fp?: string) => void adminApi.clearErrors(token, fp).then(load, (e: Error) => setError(e.message));
  if (!data) return error ? <p className="error">{error}</p> : <Spinner />;
  const b = data.backup;
  return (
    <div className="admin-ops">
      {error && <p className="error">{error}</p>}
      <h3>Sicherungskopien</h3>
      <div data-testid="admin-backup">
        {!b && <p className="warn">Auf diesem Server ist keine automatische Sicherung eingerichtet (siehe docs/DEPLOYMENT.md).</p>}
        {b?.problem && <p className="error">{b.problem}</p>}
        {b?.at && (
          <p>
            Letzte Sicherung: <b>{when(b.at)}</b> ({mb(b.bytes)}). Vorhanden: {b.count}, jede bleibt {b.days} Tage. Freier Platz: {mb(b.free)}.
          </p>
        )}
        {b && <p className="muted">Sie liegen auf demselben Server. Hol dir ab und zu eine Kopie auf deinen Rechner, falls der Server ganz ausfällt.</p>}
      </div>

      <h3>Fehler</h3>
      {!data.errors.length ? (
        <p className="muted" data-testid="admin-errors-none">
          Keine Fehler gemeldet.
        </p>
      ) : (
        <>
          <table className="table" data-testid="admin-errors">
            <thead>
              <tr>
                <th>Zuletzt</th>
                <th>Anzahl</th>
                <th>Wo</th>
                <th>Fehler</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.errors.map((e) => (
                <tr key={e.fp} className={open === e.fp ? 'current' : ''}>
                  <td>{when(e.lastAt)}</td>
                  <td>{e.count}</td>
                  <td>
                    {e.side === 'server' ? 'Server' : 'Spiel'}
                    <div className="muted">{e.place}</div>
                  </td>
                  <td>
                    <button className="link-btn" onClick={() => setOpen(open === e.fp ? null : e.fp)} data-testid="admin-error-open">
                      {e.message}
                    </button>
                    {open === e.fp && (
                      <div data-testid="admin-error-detail">
                        <p className="muted">
                          {KIND[e.kind] ?? e.kind}, Fassung {e.version || '?'}, zum ersten Mal {when(e.firstAt)}
                        </p>
                        {Object.keys(e.browsers).length > 0 && <p>{Object.entries(e.browsers).sort((x, y) => y[1] - x[1]).map(([n, c]) => `${n}: ${c}×`).join(', ')}</p>}
                        <pre className="crash-text">{e.stack || 'Kein Verlauf vorhanden'}</pre>
                      </div>
                    )}
                  </td>
                  <td>
                    <Button kind="ghost" onClick={() => clear(e.fp)} testId="admin-error-done">
                      Erledigt
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button kind="ghost" onClick={() => confirm('Alle Fehlermeldungen löschen?') && clear()}>
            Alle löschen
          </Button>
        </>
      )}
    </div>
  );
}
