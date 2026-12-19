import { MAPS } from '@strike/shared';
import { api } from '../../net/api';
import { useAccount } from '../account';
import { Panel, Spinner, useAsync } from '../common';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';
import { RankBadge } from '../RankBadge';

const MODE_LABEL: Record<string, string> = { competitive: 'Ranked', casual: 'Unranked', zombie: 'Zombie Escape', practice: 'Training' };

export function ProfileScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const me = acc.me;
  const hist = useAsync(() => (me ? api.history() : Promise.resolve(null)), [me?.user.id]);
  return (
    <Panel title="Profil" onBack={() => nav.go('menu')} wide>
      {acc.server !== 'online' && <p className="error">Server nicht erreichbar.</p>}
      {!me ? (
        acc.server === 'online' && (
          <div className="center-box">
            <LoginForm onDone={() => undefined} onError={nav.error} />
          </div>
        )
      ) : (
        <>
          <div className="profile-head">
            <div className="avatar">{me.user.name.slice(0, 2).toUpperCase()}</div>
            <div>
              <h3 data-testid="profile-name">{me.user.name}</h3>
              <div className="muted">{me.user.guest ? 'Gastkonto – Fortschritt nur in dieser Sitzung (Browser) abrufbar' : 'Registriertes Konto'}</div>
              {!me.user.guest && (
                <div>
                  Rang: <RankBadge rank={me.placement || !me.rank ? -1 : me.rank} size={30} showName animated={false} />
                  {me.placement && ` (Platzierung ${me.placement.played}/${me.placement.of})`}
                </div>
              )}
              {me.penalty && me.penalty.until > Date.now() && (
                <div className="warn">
                  {me.penalty.reason} bis {new Date(me.penalty.until).toLocaleString('de-DE')}
                </div>
              )}
            </div>
          </div>
          <h3>Match-Verlauf</h3>
          {hist.loading && <Spinner />}
          {hist.error && <p className="error">{hist.error}</p>}
          {hist.data && (
            <table className="table" data-testid="history">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Modus</th>
                  <th>Map</th>
                  <th>Ergebnis</th>
                  <th>Stand</th>
                  <th>K / T / A</th>
                  <th>HS</th>
                </tr>
              </thead>
              <tbody>
                {hist.data.history.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">
                      Noch keine gespeicherten Online-Matches.
                    </td>
                  </tr>
                )}
                {hist.data.history.map((h) => (
                  <tr key={h.matchId} className={h.won ? 'won' : h.draw ? '' : 'lost'}>
                    <td>{new Date(h.createdAt).toLocaleString('de-DE')}</td>
                    <td>{MODE_LABEL[h.mode] ?? h.mode}</td>
                    <td>{MAPS.find((m) => m.id === h.mapId)?.name ?? h.mapId}</td>
                    <td>{h.draw ? 'Unentschieden' : h.won ? 'Sieg' : 'Niederlage'}</td>
                    <td>
                      {h.team === 2 ? `${h.score[1]}:${h.score[0]}` : `${h.score[0]}:${h.score[1]}`}
                    </td>
                    <td>
                      {h.kills} / {h.deaths} / {h.assists}
                    </td>
                    <td>{h.hs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Panel>
  );
}
