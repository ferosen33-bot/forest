import { useState } from 'react';
import { MAPS } from '@strike/shared';
import { online } from '../../net/connection';
import { useAccount } from '../account';
import { Button, Panel, Select, Spinner } from '../common';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';
import { ServerList } from './ServerBrowser';

export function UnrankedScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const [map, setMap] = useState('');
  const [busy, setBusy] = useState(false);
  const join = async () => {
    setBusy(true);
    try {
      nav.start(await online.casual(map || undefined));
    } catch (e) {
      nav.error(`Beitritt fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="Unranked 5v5" onBack={() => nav.go('menu')} wide>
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
            Bots („BOT …“) aufgefüllt, die beim Beitritt echter Spieler Platz machen. Teambeschuss ist aus. Eigene Statistik, keine Wertung.
          </p>
          <div className="row-actions">
            <Select label="Map" value={map} options={[{ value: '', label: 'Beliebig' }, ...MAPS.filter((m) => m.mode === 'bomb').map((m) => ({ value: m.id, label: m.name }))]} onChange={setMap} />
            <Button kind="primary" onClick={join} disabled={busy} testId="unranked-join">
              {busy ? <Spinner /> : 'Match suchen'}
            </Button>
          </div>
          <h3>Laufende Unranked-Server</h3>
          <ServerList mode="casual" nav={nav} />
        </>
      )}
    </Panel>
  );
}
