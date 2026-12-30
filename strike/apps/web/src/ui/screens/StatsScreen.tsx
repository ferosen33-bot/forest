import { useState } from 'react';
import { api, type StatsRow } from '../../net/api';
import { useAccount } from '../account';
import { Panel, Spinner, useAsync } from '../common';
import type { Nav } from '../App';

export function StatBlock({ s }: { s: StatsRow }) {
  const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) : s.kills.toFixed(2);
  const acc = s.shots ? `${((s.hits / s.shots) * 100).toFixed(1)} %` : '–';
  const hs = s.kills ? `${((s.hs / s.kills) * 100).toFixed(1)} %` : '–';
  const wr = s.matches ? `${((s.wins / s.matches) * 100).toFixed(0)} %` : '–';
  const items: [string, string | number][] = [
    ['Matches', s.matches],
    ['Siege', s.wins],
    ['Niederlagen', s.losses],
    ['Siegquote', wr],
    ['Kills', s.kills],
    ['Tode', s.deaths],
    ['Assists', s.assists],
    ['K/D', kd],
    ['Kopfschuss-Anteil', hs],
    ['Trefferquote', acc],
    ['Schaden', s.damage],
    ['MVPs', s.mvps],
  ];
  return (
    <div className="stat-grid">
      {items.map(([k, v]) => (
        <div key={k} className="stat">
          <div className="stat-v">{v}</div>
          <div className="stat-k">{k}</div>
        </div>
      ))}
    </div>
  );
}

export function StatsScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const [mode, setMode] = useState<'ranked' | 'casual' | 'zombie'>('ranked');
  const st = useAsync(() => (acc.me ? api.stats(mode) : Promise.resolve(null)), [mode, acc.me?.user.id]);
  return (
    <Panel title="Statistiken" onBack={() => nav.go('menu')} wide>
      {!acc.me ? (
        <p>Melde dich an, um deine Online-Werte zu sehen. Spiele gegen Bots zählen in der Personalakte dieses Geräts.</p>
      ) : (
        <>
          <div className="tabs">
            {(['ranked', 'casual', 'zombie'] as const).map((m) => (
              <button key={m} className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                {m === 'ranked' ? 'Ranked' : m === 'casual' ? 'Unranked' : 'Zombie Escape'}
              </button>
            ))}
          </div>
          {st.loading && <Spinner />}
          {st.error && <p className="error">{st.error}</p>}
          {st.data && <StatBlock s={st.data.stats} />}
        </>
      )}
    </Panel>
  );
}
