import { useEffect, useRef, useState } from 'react';
import { GROUP_MAX } from '@strike/shared';
import { cleanCode, group, inviteLink, validCode } from '../net/group';
import { desktop } from '../desktop';
import type { Nav } from './App';
import { useAccount } from './account';
import { Button, Panel } from './common';
import { RankBadge } from './RankBadge';
import { FriendsList, useFriendCount } from './Friends';
import { LoginForm } from './screens/AccountBox';

/** Gruppe in der Kopfzeile: Mitglieder auf einen Blick, Einladen und Verwalten im aufklappbaren Feld */
export function GroupBox({ screen, nav }: { screen: string; nav: Nav }) {
  const g = group.use();
  const n = useFriendCount();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Das Feld verdeckt Knöpfe darunter: beim Wechsel des Bildschirms und bei Klick daneben zu
  useEffect(() => setOpen(false), [screen]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  const s = g.state;
  return (
    <div className="group-box" ref={box}>
      <button className={`group-tab ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} data-testid="group-open" title="Freunde und Gruppe">
        <span className="group-title">Freunde</span>
        {n.asks > 0 ? (
          <span className="group-asks" title="Neue Freundschaftsanfragen" data-testid="friend-asks">
            {n.asks}
          </span>
        ) : (
          n.online > 0 && <span className="group-on">{n.online} online</span>
        )}
        {s ? (
          Array.from({ length: GROUP_MAX }, (_, i) => {
            const m = s.members[i];
            return (
              <span key={m?.id ?? `leer${i}`} className={`group-chip ${m ? '' : 'free'} ${m && !m.online ? 'off' : ''} ${m && m.id === s.leader ? 'lead' : ''}`} title={m?.name}>
                {m ? m.name.slice(0, 2) : '+'}
              </span>
            );
          })
        ) : (
          n.online + n.asks === 0 && <span className="muted">einladen</span>
        )}
      </button>
      {open && (
        <div className="group-panel" data-testid="group-panel">
          {s ? <Members /> : <NoGroup />}
          {g.note && (
            <p className="warn" data-testid="group-note">
              {g.note}
            </p>
          )}
          <FriendsList nav={nav} />
        </div>
      )}
    </div>
  );
}

/** Dasselbe als eigener Bildschirm (Hafenbar auf der Basis) */
export function GroupScreen({ nav }: { nav: Nav }) {
  const g = group.use();
  const acc = useAccount();
  return (
    <Panel title="Mit Freunden" onBack={() => nav.go('menu')}>
      <div className="group-screen" data-testid="group-screen">
        {acc.server !== 'online' ? (
          <p className="error">Gruppen brauchen den Server. Er ist gerade nicht erreichbar.</p>
        ) : !acc.me ? (
          <LoginForm nav={nav} />
        ) : (
          <>
            {g.state ? <Members /> : <NoGroup />}
            {g.note && <p className="warn">{g.note}</p>}
            <FriendsList nav={nav} />
          </>
        )}
      </div>
    </Panel>
  );
}

function NoGroup() {
  const { busy } = group.use();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const run = (f: () => Promise<unknown>) => {
    setErr('');
    void f().catch((e: Error) => setErr(e.message));
  };
  return (
    <>
      <p className="hint">Mit bis zu {GROUP_MAX - 1} Freunden zusammen spielen: Ranked, Unranked, SPERRSTUNDE, LETZTE SCHICHT und Zombie Escape.</p>
      <Button kind="primary" disabled={busy} onClick={() => run(group.create)} testId="group-create">
        Gruppe erstellen
      </Button>
      <form
        className="group-join"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => group.join(code));
        }}
      >
        <input placeholder="Code, z. B. K7M2QX" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} data-testid="group-code-input" aria-label="Gruppencode" />
        <Button type="submit" disabled={busy || !validCode(code)} testId="group-join">
          Beitreten
        </Button>
      </form>
      {err && <p className="error">{err}</p>}
    </>
  );
}

function Members() {
  const s = group.use().state!;
  const [copied, setCopied] = useState('');
  const lead = s.leader === s.you;
  const copy = () =>
    void (navigator.clipboard?.writeText(inviteLink(s.code)) ?? Promise.reject(new Error())).then(
      () => setCopied('Link kopiert'),
      () => setCopied(inviteLink(s.code)), // Zwischenablage gesperrt (z. B. ohne HTTPS): Link zum Markieren zeigen
    );
  return (
    <>
      <div className="group-code">
        <span className="muted">Code</span>
        <b data-testid="group-code">{s.code}</b>
        <Button onClick={copy}>Link kopieren</Button>
        {desktop?.steam && (
          <Button kind="primary" onClick={() => void desktop?.invite().then((ok) => setCopied(ok ? '' : 'Steam-Einladung nicht möglich: Ist das Steam-Overlay eingeschaltet?'))} testId="group-steam">
            Steam-Freunde einladen
          </Button>
        )}
      </div>
      {copied && <p className="hint group-link">{copied}</p>}
      <ul className="group-members" data-testid="group-members">
        {s.members.map((m) => (
          <li key={m.id} className={m.online ? '' : 'off'}>
            {m.rank && <RankBadge rank={m.rank} size={20} animated={false} />}
            <span className="gm-name">
              {m.name}
              {m.id === s.you && <em> (du)</em>}
            </span>
            <span className="gm-state">{!m.online ? 'nicht verbunden' : m.playing ? 'im Spiel' : m.id === s.leader ? 'Leiter' : ''}</span>
            {lead && m.id !== s.you && (
              <>
                {m.online && (
                  <button className="gm-act" onClick={() => group.promote(m.id)} title={`${m.name} zum Leiter machen`}>
                    Leiter
                  </button>
                )}
                <button className="gm-act bad" onClick={() => group.kick(m.id)} title={`${m.name} aus der Gruppe entfernen`}>
                  Entfernen
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {s.follow && !s.members.find((m) => m.id === s.you)?.playing && (
        <Button kind="primary" onClick={group.follow} testId="group-follow">
          Ins laufende Match dazustoßen
        </Button>
      )}
      <p className="hint">{lead ? 'Du startest die Matches: Geh durch ein Tor oder wähle einen Modus.' : 'Der Leiter startet die Matches, du kommst automatisch mit.'}</p>
      <Button kind="danger" onClick={() => void group.leave()} testId="group-leave">
        Gruppe verlassen
      </Button>
    </>
  );
}

/** Text statt Startknopf für Mitglieder, die nicht starten dürfen (null = darf starten) */
export function useGroupLock(): string | null {
  group.use();
  return group.together && !group.leading ? 'Du bist in einer Gruppe: Der Leiter startet das Match für alle.' : null;
}
