import { useEffect, useState } from 'react';
import { MODE_NAMES, type FriendEntry, type ModeId } from '@strike/shared';
import { online } from '../net/connection';
import { group } from '../net/group';
import { inviteShown, social, type Invite } from '../net/social';
import type { Nav } from './App';
import { useAccount } from './account';
import { Button } from './common';
import { useGroupLock } from './GroupBox';
import { RankBadge } from './RankBadge';

const modeName = (m: string) => MODE_NAMES[m as ModeId] ?? m;
function doing(f: FriendEntry) {
  if (!f.online) return 'offline';
  if (!f.at) return 'online';
  if (f.at === 'solo') return 'übt oder spielt gegen Bots';
  return `spielt ${modeName(f.at)}`;
}

/** Zahl der Freunde, die gerade online sind, und der offenen Anfragen */
export function useFriendCount() {
  const { friends } = social.use();
  return { online: friends?.filter((f) => f.online).length ?? 0, asks: friends?.filter((f) => f.state === 'in').length ?? 0 };
}

/** Freunde, Anfragen und blockierte Konten */
export function FriendsList({ nav }: { nav?: Nav }) {
  const acc = useAccount();
  const { friends } = social.use();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState('');
  const [blocked, setBlocked] = useState(false);
  const lock = useGroupLock();
  if (!acc.me) return null;
  if (acc.me.user.guest)
    return (
      <section className="fl" data-testid="friends-guest">
        <h4>Freundesliste</h4>
        <p className="hint">Mit einem Konto (Name und Passwort) kannst du Freunde speichern, siehst, wer online ist, und lädst sie mit einem Klick ein. Als Gast geht es über den Gruppencode.</p>
      </section>
    );
  const run = async (f: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await f();
      if (done) setMsg({ text: done });
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  const invite = (f: FriendEntry) =>
    run(async () => {
      if (!group.get().state) await group.create();
      await social.edit({ invite: f.id });
    }, `Einladung an ${f.name} ist raus`);
  const join = (f: FriendEntry) =>
    run(async () => {
      const c = await online.joinFriend(f.id);
      if (nav) nav.start(c);
      else group.onMatch(c);
      group.bring();
    });
  const of = (s: FriendEntry['state']) => friends?.filter((f) => f.state === s) ?? [];
  const mates = of('friend').sort((a, b) => Number(!!b.online) - Number(!!a.online) || a.name.localeCompare(b.name));
  const inGroup = new Set(group.get().state?.members.map((m) => m.name));
  return (
    <section className="fl" data-testid="friends-list">
      <h4>
        Freunde
        {mates.length > 0 && (
          <small>
            {mates.filter((f) => f.online).length} von {mates.length} online
          </small>
        )}
      </h4>
      <form
        className="group-join"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => social.edit({ ask: name.trim() }), `Anfrage an ${name.trim()} ist raus`).then((ok) => ok && setName(''));
        }}
      >
        <input placeholder="Name deines Freundes" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} data-testid="friend-name" aria-label="Name deines Freundes" />
        <Button type="submit" disabled={busy || name.trim().length < 3} testId="friend-ask">
          Hinzufügen
        </Button>
      </form>
      {msg && (
        <p className={msg.bad ? 'error' : 'hint'} role="status" data-testid="friend-msg">
          {msg.text}
        </p>
      )}
      {friends === null && <p className="hint">Liste wird geladen …</p>}
      <ul className="group-members">
        {of('in').map((f) => (
          <li key={f.id} className="fl-in" data-testid="friend-in">
            <span className="gm-name">
              {f.name}
              <em>möchte dein Freund sein</em>
            </span>
            <button className="gm-act yes" onClick={() => void run(() => social.edit({ accept: f.id }))} data-testid="friend-accept">
              Annehmen
            </button>
            <button className="gm-act" onClick={() => void run(() => social.edit({ drop: f.id }))} data-testid="friend-decline">
              Ablehnen
            </button>
            <button className="gm-act bad" onClick={() => void run(() => social.edit({ block: f.id }))} title="Von diesem Konto kommen dann keine Anfragen und Einladungen mehr">
              Blockieren
            </button>
          </li>
        ))}
        {mates.map((f) => (
          <li key={f.id} className={f.online ? 'on' : 'off'} data-testid={`friend-${f.name}`}>
            <i className="fl-dot" />
            {f.rank && <RankBadge rank={f.rank} size={20} animated={false} />}
            <span className="gm-name">
              {f.name}
              <em>{doing(f)}</em>
            </span>
            {more === f.id ? (
              <>
                <button className="gm-act bad" onClick={() => void run(() => social.edit({ drop: f.id }))} data-testid="friend-drop">
                  Entfernen
                </button>
                <button className="gm-act bad" onClick={() => void run(() => social.edit({ block: f.id }))}>
                  Blockieren
                </button>
                <button className="gm-act" onClick={() => setMore('')}>
                  Zurück
                </button>
              </>
            ) : (
              <>
                {f.join && !lock && (
                  <button className="gm-act yes" disabled={busy} onClick={() => void join(f)} data-testid="friend-join">
                    Mitspielen
                  </button>
                )}
                {f.online && !inGroup.has(f.name) && (
                  <button className="gm-act yes" disabled={busy} onClick={() => void invite(f)} data-testid="friend-invite">
                    Einladen
                  </button>
                )}
                <button className="gm-act" onClick={() => setMore(f.id)} title={`${f.name} entfernen oder blockieren`} aria-label={`Mehr zu ${f.name}`} data-testid="friend-more">
                  …
                </button>
              </>
            )}
          </li>
        ))}
        {of('out').map((f) => (
          <li key={f.id} className="off" data-testid="friend-out">
            <span className="gm-name">
              {f.name}
              <em>Anfrage läuft</em>
            </span>
            <button className="gm-act" onClick={() => void run(() => social.edit({ drop: f.id }))}>
              Zurückziehen
            </button>
          </li>
        ))}
      </ul>
      {friends?.length === 0 && <p className="hint">Noch leer. Tippe den Namen eines Freundes ein oder füge Mitspieler im Match über das Pausenmenü hinzu.</p>}
      {of('blocked').length > 0 && (
        <button className="gm-act" onClick={() => setBlocked(!blocked)} aria-expanded={blocked} data-testid="friend-blocked">
          Blockiert ({of('blocked').length}) {blocked ? 'zuklappen' : 'ansehen'}
        </button>
      )}
      {blocked && (
        <ul className="group-members">
          {of('blocked').map((f) => (
            <li key={f.id} className="off">
              <span className="gm-name">{f.name}</span>
              <button className="gm-act" onClick={() => void run(() => social.edit({ unblock: f.id }))}>
                Aufheben
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Mitspieler aus einem Match oder von der Insel zur Liste hinzufügen; Gäste haben keine Liste */
export function AddFriend({ name }: { name: string }) {
  const acc = useAccount();
  const { friends } = social.use();
  const [err, setErr] = useState('');
  if (!friends || acc.me?.user.guest !== false || name.includes('#')) return null;
  const f = friends.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (f?.state === 'friend') return <span className="small muted">Freund</span>;
  if (f?.state === 'out') return <span className="small muted">Angefragt</span>;
  if (f?.state === 'blocked') return null;
  return (
    <button
      className="btn ghost small"
      title={err || 'Zur Freundesliste hinzufügen'}
      onClick={() => {
        setErr('');
        social.edit(f ? { accept: f.id } : { ask: name }).catch((e: Error) => setErr(e.message));
      }}
      data-testid="add-friend"
    >
      {err ? 'Nicht möglich' : f ? 'Anfrage annehmen' : 'Als Freund'}
    </button>
  );
}

/** Einladungen von Freunden, über Menü, Insel und Match */
export function Invites({ at }: { at?: 'match' | 'hub' }) {
  const { invites } = social.use();
  const [err, setErr] = useState('');
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!invites.length) return;
    setErr('');
    setNow(Date.now());
    const t = setInterval(() => {
      social.expire();
      setNow(Date.now());
    }, 500);
    return () => clearInterval(t);
  }, [invites]);
  const shown = invites.filter((i) => inviteShown(i, now, at === 'match' && !!document.pointerLockElement));
  if (!shown.length) return null;
  const take = (i: Invite) =>
    void group.accept(i.code).then(
      () => {
        social.dismiss(i);
        social.onNews(`Du bist jetzt in der Gruppe von ${i.name}`);
      },
      (e: Error) => setErr(e.message),
    );
  return (
    <div className={`invites ${at === 'match' ? 'in-match' : ''}`} data-testid="invites">
      {shown.map((i) => (
        <div key={i.name + i.until} className="invite" role="alert">
          <p>
            <b>{i.name}</b> lädt dich ein{i.mode && `: ${modeName(i.mode)} läuft schon`}
            {/* Beim Spielen ist die Maus gefangen */}
            {at && <small>Esc drücken, um zu antworten.{at === 'match' && ' Nach diesem Spiel geht es zusammen weiter.'}</small>}
            {err && <small className="error">{err}</small>}
          </p>
          <Button kind="primary" onClick={() => take(i)} testId="invite-yes">
            Mitmachen
          </Button>
          <Button onClick={() => social.dismiss(i)} testId="invite-no">
            Nein
          </Button>
        </div>
      ))}
    </div>
  );
}
