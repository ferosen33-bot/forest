import { useState } from 'react';
import { settings } from '../../settings';
import { account, useAccount } from '../account';
import { Button } from '../common';
import { desktop } from '../../desktop';
import type { Nav } from '../App';
import { RankBadge } from '../RankBadge';

export function AccountBox({ nav }: { nav: Nav }) {
  const acc = useAccount();
  const [open, setOpen] = useState(false);
  if (acc.me) {
    return (
      <div className="account-box">
        <span className="acc-name" data-testid="account-name">
          {acc.me.user.name}
          {acc.me.user.guest && <em> (Gast)</em>}
        </span>
        {!acc.me.user.guest && <span className="acc-rank">{acc.me.placement ? `Platzierung ${acc.me.placement.played}/${acc.me.placement.of}` : acc.me.rank ? <RankBadge rank={acc.me.rank} size={22} showName animated={false} /> : ''}</span>}
        <Button kind="ghost" onClick={() => void account.logout()}>
          Abmelden
        </Button>
      </div>
    );
  }
  return (
    <div className="account-box">
      <Button kind="ghost" onClick={() => setOpen(!open)} disabled={acc.server !== 'online'} testId="login-open" title={acc.server !== 'online' ? 'Server nicht erreichbar' : ''}>
        Anmelden
      </Button>
      {open && <LoginForm onDone={() => setOpen(false)} nav={nav} />}
    </div>
  );
}

type Tab = 'guest' | 'login' | 'register' | 'recover';
const SUBMIT: Record<Tab, string> = { guest: 'Als Gast spielen', login: 'Anmelden', register: 'Konto erstellen', recover: 'Neues Passwort setzen' };

export function LoginForm({ onDone, nav }: { onDone?: () => void; nav: Nav }) {
  const [tab, setTab] = useState<Tab>('guest');
  const [name, setName] = useState(settings.get().playerName);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fresh = tab === 'register' || tab === 'recover';
  const submit = async (steam = false) => {
    setErr('');
    if (!steam && fresh && pw !== pw2) return setErr('Passwörter stimmen nicht überein');
    setBusy(true);
    try {
      if (steam) await account.steam();
      else if (tab === 'guest') await account.guest(name);
      else if (tab === 'login') await account.login(name, pw);
      else if (tab === 'register') await account.register(name, pw);
      else await account.recover(name, code, pw);
      if (name && !settings.get().playerName) settings.set({ playerName: name });
      onDone?.();
    } catch (e) {
      setErr((e as Error).message);
      nav.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="login-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      data-testid="login-form"
    >
      {desktop?.steam && (
        <Button kind="primary" disabled={busy} onClick={() => void submit(true)} testId="login-steam">
          Mit Steam anmelden
        </Button>
      )}
      <div className="tabs">
        {(['guest', 'login', 'register'] as const).map((t) => (
          <button type="button" key={t} className={tab === t || (t === 'login' && tab === 'recover') ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'guest' ? 'Als Gast' : t === 'login' ? 'Anmelden' : 'Registrieren'}
          </button>
        ))}
      </div>
      {tab === 'recover' && <p className="hint">Den Wiederherstellungscode hast du beim Registrieren bekommen. Danach erhältst du einen neuen.</p>}
      <input placeholder="Spielername (3–16 Zeichen)" value={name} onChange={(e) => setName(e.target.value)} maxLength={16} autoFocus data-testid="login-name" />
      {tab === 'recover' && <input placeholder="Code, z. B. 7KQ2M-…" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} autoComplete="off" spellCheck={false} data-testid="login-code" />}
      {tab !== 'guest' && <input type="password" placeholder={tab === 'recover' ? 'Neues Passwort (mind. 8 Zeichen)' : 'Passwort (mind. 8 Zeichen)'} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={tab === 'login' ? 'current-password' : 'new-password'} />}
      {fresh && <input type="password" placeholder="Passwort wiederholen" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />}
      {tab === 'guest' && <p className="hint">Gäste können Unranked und Zombie Escape spielen. Ranked erfordert ein registriertes Konto.</p>}
      {tab !== 'login' && tab !== 'recover' && (
        <p className="hint">
          Es gelten die{' '}
          <button type="button" className="link" onClick={() => nav.go('rules')}>
            Spielregeln
          </button>
          . Was gespeichert wird, steht unter{' '}
          <button type="button" className="link" onClick={() => nav.go('privacy')}>
            Datenschutz
          </button>
          .
        </p>
      )}
      {err && <p className="error">{err}</p>}
      <Button type="submit" kind="primary" disabled={busy} testId="login-submit">
        {busy ? '…' : SUBMIT[tab]}
      </Button>
      {tab === 'login' && (
        <button type="button" className="link" onClick={() => setTab('recover')} data-testid="login-forgot">
          Passwort vergessen?
        </button>
      )}
    </form>
  );
}
