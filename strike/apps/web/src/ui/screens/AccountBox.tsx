import { useState } from 'react';
import { settings } from '../../settings';
import { account, useAccount } from '../account';
import { Button } from '../common';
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
      {open && <LoginForm onDone={() => setOpen(false)} onError={nav.error} />}
    </div>
  );
}

export function LoginForm({ onDone, onError }: { onDone: () => void; onError: (m: string) => void }) {
  const [tab, setTab] = useState<'guest' | 'login' | 'register'>('guest');
  const [name, setName] = useState(settings.get().playerName);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    setErr('');
    if (tab === 'register' && pw !== pw2) return setErr('Passwörter stimmen nicht überein');
    setBusy(true);
    try {
      if (tab === 'guest') await account.guest(name);
      else if (tab === 'login') await account.login(name, pw);
      else await account.register(name, pw);
      if (name && !settings.get().playerName) settings.set({ playerName: name });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
      onError((e as Error).message);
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
      <div className="tabs">
        {(['guest', 'login', 'register'] as const).map((t) => (
          <button type="button" key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'guest' ? 'Als Gast' : t === 'login' ? 'Anmelden' : 'Registrieren'}
          </button>
        ))}
      </div>
      <input placeholder="Spielername (3–16 Zeichen)" value={name} onChange={(e) => setName(e.target.value)} maxLength={16} autoFocus data-testid="login-name" />
      {tab !== 'guest' && <input type="password" placeholder="Passwort (mind. 8 Zeichen)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={tab === 'login' ? 'current-password' : 'new-password'} />}
      {tab === 'register' && <input type="password" placeholder="Passwort wiederholen" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />}
      {tab === 'guest' && <p className="hint">Gäste können Unranked und Zombie Escape spielen. Ranked erfordert ein registriertes Konto.</p>}
      {err && <p className="error">{err}</p>}
      <Button type="submit" kind="primary" disabled={busy} testId="login-submit">
        {busy ? '…' : tab === 'guest' ? 'Als Gast spielen' : tab === 'login' ? 'Anmelden' : 'Konto erstellen'}
      </Button>
    </form>
  );
}
