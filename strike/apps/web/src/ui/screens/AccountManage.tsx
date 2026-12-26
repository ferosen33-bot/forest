import { useState, type ReactNode } from 'react';
import { api, type MeResponse } from '../../net/api';
import { account } from '../account';
import { Button } from '../common';
import type { Nav } from '../App';

type Open = 'password' | 'recovery' | 'delete' | null;

/** Konto verwalten (Profil): Passwort, Wiederherstellungscode, eigene Daten, Löschen */
export function AccountManage({ me, nav }: { me: MeResponse; nav: Nav }) {
  const [open, setOpen] = useState<Open>(null);
  const guest = me.user.guest;
  /** Konten mit eigenem Passwort; Gäste und Steam-Konten haben keins */
  const own = !guest && !me.user.steam;
  const toggle = (o: Open) => setOpen(open === o ? null : o);
  const done = (text: string) => {
    setOpen(null);
    nav.info(text);
  };
  const download = async () => {
    try {
      const data = await api.accountData();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `project-strike-${me.user.name}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      nav.error((e as Error).message);
    }
  };
  return (
    <section className="account-manage" data-testid="account-manage">
      <h3>Konto verwalten</h3>
      {me.user.steam && <p className="hint">Dieses Konto gehört zu deinem Steam-Konto. Du brauchst kein Passwort.</p>}
      {own && !me.recovery && (
        <p className="warn" data-testid="no-recovery">
          Für dieses Konto gibt es noch keinen Wiederherstellungscode. Ohne ihn kannst du ein vergessenes Passwort nicht zurücksetzen.
        </p>
      )}
      <div className="btn-row">
        {own && (
          <>
            <Button onClick={() => toggle('password')} testId="acc-change">
              Passwort ändern
            </Button>
            <Button onClick={() => toggle('recovery')} testId="acc-recovery">
              {me.recovery ? 'Neuer Wiederherstellungscode' : 'Wiederherstellungscode anlegen'}
            </Button>
          </>
        )}
        <Button onClick={() => void download()} testId="acc-data">
          Meine Daten herunterladen
        </Button>
        <Button kind="danger" onClick={() => toggle('delete')} testId="acc-delete">
          Konto löschen
        </Button>
      </div>
      {open === 'password' && (
        <Form
          key="password"
          fields={{ old: 'Aktuelles Passwort', password: 'Neues Passwort (mind. 8 Zeichen)', again: 'Neues Passwort wiederholen' }}
          submit="Passwort ändern"
          run={async (v) => {
            if (v.password !== v.again) throw new Error('Passwörter stimmen nicht überein');
            await api.changePassword(v.old, v.password);
            done('Passwort geändert. Andere Geräte wurden abgemeldet.');
          }}
        />
      )}
      {open === 'recovery' && (
        <Form
          key="recovery"
          fields={{ old: 'Aktuelles Passwort' }}
          submit="Code erzeugen"
          run={async (v) => {
            await account.renewRecovery(v.old);
            setOpen(null);
          }}
        >
          <p className="hint">Ein früherer Code gilt danach nicht mehr.</p>
        </Form>
      )}
      {open === 'delete' && (
        <Form
          key="delete"
          fields={own ? { old: 'Passwort zur Bestätigung' } : {}}
          submit="Konto endgültig löschen"
          danger
          run={async (v) => {
            await account.remove(v.old);
            nav.info('Dein Konto wurde gelöscht.');
          }}
        >
          <p>
            Gelöscht werden Name, Wertung, Ränge, Belohnungen, Match-Verlauf und die Aufzeichnungen deiner Matches. In den Ergebnissen deiner Mitspieler steht dann „Gelöscht“.{' '}
            <b>Das lässt sich nicht rückgängig machen.</b>
          </p>
        </Form>
      )}
    </section>
  );
}

function Form<K extends string>(p: { fields: Partial<Record<K, string>>; submit: string; danger?: boolean; run: (v: Record<K, string>) => Promise<void>; children?: ReactNode }) {
  const names = Object.keys(p.fields) as K[];
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async () => {
    setErr('');
    setBusy(true);
    try {
      await p.run(Object.fromEntries(names.map((n) => [n, v[n] ?? ''])) as Record<K, string>);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="login-form account-form"
      data-testid="account-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {p.children}
      {names.map((n) => (
        <input key={n} type="password" placeholder={p.fields[n]} aria-label={p.fields[n]} value={v[n] ?? ''} onChange={(e) => setV({ ...v, [n]: e.target.value })} autoComplete={n === 'old' ? 'current-password' : 'new-password'} data-testid={`acc-${n}`} />
      ))}
      {err && <p className="error">{err}</p>}
      <Button type="submit" kind={p.danger ? 'danger' : 'primary'} disabled={busy} testId="account-submit">
        {busy ? '…' : p.submit}
      </Button>
    </form>
  );
}
