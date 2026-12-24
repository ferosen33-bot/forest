import { useState } from 'react';
import { MAPS, MODE_NAMES } from '@strike/shared';
import { online, type OpenMode } from '../../net/connection';
import { group } from '../../net/group';
import { useAccount } from '../account';
import { Button, Panel, Select, Spinner } from '../common';
import { useGroupLock } from '../GroupBox';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';
import { ServerList } from './ServerBrowser';

export function UnrankedScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const [map, setMap] = useState('');
  const [mode, setMode] = useState<OpenMode>('casual');
  const [busy, setBusy] = useState(false);
  const lock = useGroupLock();
  const join = async () => {
    if (group.together) return group.startOpen(mode, map || undefined);
    setBusy(true);
    try {
      nav.start(await online.casual(map || undefined, mode));
    } catch (e) {
      nav.error(`Beitritt fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Unranked" onBack={() => nav.go('menu')} wide>
      {acc.server !== 'online' ? (
        <p className="error">Server nicht erreichbar.</p>
      ) : !acc.me ? (
        <div className="center-box">
          <p>Für Online-Spiele brauchst du ein Konto oder einen Gastzugang.</p>
          <LoginForm onDone={() => undefined} onError={nav.error} />
        </div>
      ) : (
        <>
          <p>
            Lockeres Matchmaking: Du landest in einem laufenden Match mit freiem Platz (Join-in-Progress) oder es wird ein neues erstellt. Leere Plätze werden mit klar gekennzeichneten
            Bots („BOT …“) aufgefüllt, die beim Beitritt echter Spieler Platz machen. Teambeschuss ist aus. Keine Wertung; nur 5v5 Bombe zählt in die Unranked-Statistik.
          </p>
          <div className="row-actions">
            <Select
              label="Modus"
              value={mode}
              options={[
                { value: 'casual', label: '5v5 Bombe' },
                { value: 'deathmatch', label: 'Deathmatch' },
                { value: 'armsrace', label: 'Wettrüsten' },
              ]}
              onChange={setMode}
            />
            <Select label="Map" value={map} options={[{ value: '', label: 'Beliebig' }, ...MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: m.name }))]} onChange={setMap} />
            <Button kind="primary" onClick={join} disabled={busy || !!lock} testId="unranked-join">
              {busy ? <Spinner /> : group.together ? 'Mit der Gruppe suchen' : 'Match suchen'}
            </Button>
          </div>
          {lock && <p className="muted">{lock}</p>}
          <h3>Laufende Server: {MODE_NAMES[mode]}</h3>
          <ServerList key={mode} mode={mode} nav={nav} />
        </>
      )}
    </Panel>
  );
}
