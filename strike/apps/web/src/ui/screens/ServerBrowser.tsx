import { useEffect, useMemo, useState } from 'react';
import { MAPS, TIERS } from '@strike/shared';
import { api, type ServerEntry } from '../../net/api';
import { online, type AnyMode } from '../../net/connection';
import { useAccount } from '../account';
import { Button, Panel, Select, Slider, Spinner, Toggle } from '../common';
import { useGroupLock } from '../GroupBox';
import { group } from '../../net/group';
import type { Nav } from '../App';
import { LoginForm } from './AccountBox';

const PHASE: Record<string, string> = {
  warmup: 'Aufwärmen',
  freeze: 'Vorbereitung',
  live: 'Läuft',
  planted: 'Bombe gelegt',
  roundend: 'Rundenende',
  halftime: 'Halbzeit',
  matchend: 'Matchende',
  countdown: 'Countdown',
  practice: 'Training',
};

/** Gemessene Latenz zum Gameserver (alle Räume laufen auf diesem Server-Prozess). */
function useServerPing() {
  const [ping, setPing] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const samples: number[] = [];
        for (let i = 0; i < 3; i++) samples.push(await api.ping());
        if (alive) setPing(Math.round(Math.min(...samples)));
      } catch {
        if (alive) setPing(null);
      }
    };
    void run();
    const t = setInterval(run, 10000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return ping;
}

export function ServerList({ mode, nav, mapFilter = '', hideFull = false }: { mode: AnyMode; nav: Nav; mapFilter?: string; hideFull?: boolean }) {
  const [list, setList] = useState<ServerEntry[] | null>(null);
  const [err, setErr] = useState('');
  const ping = useServerPing();
  const lock = useGroupLock();
  useEffect(() => {
    let alive = true;
    const load = () =>
      api.servers(mode).then(
        (r) => alive && (setList(r.servers), setErr('')),
        (e: Error) => alive && setErr(e.message),
      );
    void load();
    const t = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [mode]);
  const rows = useMemo(() => (list ?? []).filter((s) => (!mapFilter || s.mapId === mapFilter) && (!hideFull || s.humans < s.max)), [list, mapFilter, hideFull]);
  const crew = mode === 'curfew' || mode === 'shift';
  const join = async (id: string) => {
    try {
      nav.start(await online.joinById(id));
      group.bring();
    } catch (e) {
      nav.error(`Beitritt fehlgeschlagen: ${(e as Error).message}`);
    }
  };
  if (err) return <p className="error">{err}</p>;
  if (!list) return <Spinner />;
  return (
    <table className="table servers" data-testid={`servers-${mode}`}>
      <thead>
        <tr>
          <th>Name</th>
          <th>Map</th>
          <th>Spieler</th>
          <th>Max</th>
          <th title="Gemessene Antwortzeit zum Gameserver">Ping</th>
          <th>Status</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={7} className="empty">
              {crew ? 'Gerade läuft keine offene Runde. Fang eine an, andere können dann dazukommen.' : 'Keine öffentlichen Server aktiv. Erstelle einen eigenen oder nutze Schnellbeitritt.'}
            </td>
          </tr>
        )}
        {rows.map((s) => (
          <tr key={s.roomId}>
            <td>{s.name}</td>
            <td>{s.mapName}</td>
            <td>
              {s.humans}
              {s.bots > 0 && <span className="muted"> +{s.bots} BOT</span>}
            </td>
            <td>{s.max}</td>
            <td>{ping === null ? '–' : `${ping} ms`}</td>
            <td>
              {PHASE[s.phase] ?? s.phase}
              {s.tier !== undefined && <span className="muted"> {TIERS[s.tier]?.name}</span>}
              {mode !== 'zombie' && !crew && <span className="muted"> {s.score[0]}:{s.score[1]}</span>}
            </td>
            <td>
              <Button onClick={() => join(s.roomId)} disabled={s.locked || s.humans >= s.max || !!lock} title={lock ?? ''}>
                {s.humans >= s.max ? 'Voll' : 'Beitreten'}
              </Button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ServerBrowser({ nav, mode }: { nav: Nav; mode: 'zombie' | 'all' }) {
  const acc = useAccount();
  const [mapFilter, setMapFilter] = useState('');
  const [hideFull, setHideFull] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [joinId, setJoinId] = useState('');
  const zeMaps = MAPS.filter((m) => m.mode === 'zombie');
  const [cfg, setCfg] = useState({ serverName: `${acc.me?.user.name ?? 'Mein'} Server`, mapId: zeMaps[0].id, maxClients: 16, private: false });

  const wrap = async (f: () => Promise<Parameters<Nav['start']>[0]>) => {
    setBusy(true);
    try {
      nav.start(await f());
      group.bring();
    } catch (e) {
      nav.error(`Fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const lock = useGroupLock();
  const title = mode === 'zombie' ? 'Zombie Escape – Server' : 'Serverliste';
  return (
    <Panel title={title} onBack={() => nav.go('menu')} wide>
      {acc.server !== 'online' ? (
        <p className="error">Server nicht erreichbar.</p>
      ) : !acc.me ? (
        <div className="center-box">
          <p>Für Online-Spiele brauchst du ein Konto oder einen Gastzugang.</p>
          <LoginForm nav={nav} />
        </div>
      ) : (
        <>
          <div className="row-actions filters">
            <Select label="Map-Filter" value={mapFilter} options={[{ value: '', label: 'Alle' }, ...MAPS.filter((m) => m.mode !== 'training').map((m) => ({ value: m.id, label: m.name }))]} onChange={setMapFilter} />
            <Toggle label="Volle ausblenden" value={hideFull} onChange={setHideFull} />
            <Button kind="primary" onClick={() => (group.together ? group.startOpen('zombie', mapFilter || undefined) : wrap(() => online.quickZombie()))} disabled={busy || !!lock} testId="ze-quick">
              {group.together ? 'Mit der Gruppe spielen' : 'Schnellbeitritt ZE'}
            </Button>
            <Button onClick={() => setCreating(!creating)} disabled={!!lock} testId="ze-create-open">
              Server erstellen
            </Button>
          </div>
          {lock && <p className="muted">{lock}</p>}
          {creating && !lock && (
            <div className="create-box" data-testid="ze-create">
              <label className="row">
                <span>Servername</span>
                <input value={cfg.serverName} maxLength={32} onChange={(e) => setCfg({ ...cfg, serverName: e.target.value })} />
              </label>
              <Select label="Map" value={cfg.mapId} options={zeMaps.map((m) => ({ value: m.id, label: m.name }))} onChange={(v) => setCfg({ ...cfg, mapId: v })} />
              <Slider label="Max. Spieler" value={cfg.maxClients} min={2} max={24} step={1} onChange={(v) => setCfg({ ...cfg, maxClients: v })} />
              <Toggle label="Privat (nicht in der Liste, Beitritt per Server-ID)" value={cfg.private} onChange={(v) => setCfg({ ...cfg, private: v })} />
              <Button kind="primary" disabled={busy} onClick={() => wrap(() => online.createZombie(cfg))} testId="ze-create-submit">
                Erstellen & beitreten
              </Button>
            </div>
          )}
          <h3>Zombie Escape</h3>
          <ServerList mode="zombie" nav={nav} mapFilter={mapFilter} hideFull={hideFull} />
          {mode === 'all' && (
            <>
              <h3>Unranked 5v5</h3>
              <ServerList mode="casual" nav={nav} mapFilter={mapFilter} hideFull={hideFull} />
              <p className="hint">Ranked-Matches werden nur über die Ranked-Warteschlange vergeben und erscheinen nicht in der Liste.</p>
            </>
          )}
          <div className="row-actions">
            <input placeholder="Server-ID (privater Server)" value={joinId} onChange={(e) => setJoinId(e.target.value.trim())} />
            <Button disabled={!joinId || busy || !!lock} onClick={() => wrap(() => online.joinById(joinId))}>
              Per ID beitreten
            </Button>
          </div>
        </>
      )}
    </Panel>
  );
}
