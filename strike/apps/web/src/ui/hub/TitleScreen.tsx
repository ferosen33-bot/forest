import { useEffect, useState } from 'react';
import { GAME, WORLD } from '@strike/shared';
import { rauschen } from '../../game/audio/speech';
import { NowPlaying } from '../NowPlaying';
import { OnAir } from '../Speech';
import { OFFLINE_ONLY } from '../../offline';
import { settings } from '../../settings';
import { account, useAccount } from '../account';
import { desktop } from '../../desktop';
import type { Nav } from '../App';
import { Wordmark } from '../brand';
import { Button, Spinner } from '../common';
import { LoginForm } from '../screens/AccountBox';
import { LegalLinks } from '../screens/LegalScreen';
import { useSettings } from '../../settings';

/** Titelbild mit Anmeldung. Danach geht es ohne Umweg auf die Basis. */
export function TitleScreen({ nav, onEnter, busy }: { nav: Nav; onEnter: () => void; busy: boolean }) {
  const acc = useAccount();
  const name = useSettings().playerName;
  const [alone, setAlone] = useState(false);
  const online = !OFFLINE_ONLY && acc.server === 'online';
  const login = online && !acc.me && !alone;
  return (
    <div className="title" data-testid="title">
      <div className="title-mark">
        <Wordmark big />
        <div className="hero-line" />
        <div className="hero-tag">{WORLD.motto}</div>
        <Story />
        <SoundCheck />
      </div>
      <div className="title-box">
        {busy ? (
          <p className="title-wait">
            <Spinner /> Überfahrt zur Basis …
          </p>
        ) : login ? (
          <>
            <h2>Anmelden</h2>
            <LoginForm nav={nav} onDone={onEnter} />
            <button className="link" onClick={() => setAlone(true)}>
              Ohne Anmeldung spielen (allein, gegen Bots)
            </button>
          </>
        ) : (
          <>
            {acc.me ? (
              <>
                <p className="muted">Willkommen zurück</p>
                <h2 data-testid="account-name">{acc.me.user.name}</h2>
              </>
            ) : (
              <label className="title-name">
                <span>Dein Name</span>
                <input value={name} maxLength={16} placeholder="Spieler" onChange={(e) => settings.set({ playerName: e.target.value })} data-testid="title-name" />
              </label>
            )}
            <Button kind="primary" onClick={onEnter} testId="enter-hub">
              Enter the Island
            </Button>
            {acc.me && (
              <button className="link" onClick={() => void account.logout()}>
                Abmelden
              </button>
            )}
            {!acc.me && online && (
              <button className="link" onClick={() => setAlone(false)}>
                Anmelden oder Konto erstellen
              </button>
            )}
            {!OFFLINE_ONLY && acc.server === 'offline' && <p className="hint">Der Server ist gerade nicht erreichbar. Du bist allein auf der Insel und kannst gegen Bots spielen.</p>}
          </>
        )}
      </div>
      <div className="title-foot">
        <button className="link" onClick={() => nav.go('settings')} data-testid="menu-settings">
          Einstellungen
        </button>
        <button className="link" onClick={() => nav.go('credits')} data-testid="menu-credits">
          Mitwirkende
        </button>
        <button className="link" onClick={() => settings.set({ home: 'menu' })} data-testid="title-simple">
          Einfaches Menü
        </button>
        <LegalLinks open={nav.go} />
        {desktop && (
          <button className="link" onClick={() => desktop?.quit()} data-testid="title-exit">
            Beenden
          </button>
        )}
        <small>v{GAME.version}</small>
      </div>
      <NowPlaying stay />
    </div>
  );
}

/** RAUSCHEN meldet sich, sobald der Browser Ton erlaubt (nach der ersten Eingabe) */
function SoundCheck() {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    let t = 0;
    const go = () => {
      off();
      t = window.setTimeout(() => setSaid(rauschen('title', true)), 500);
    };
    const off = () => ['pointerdown', 'keydown'].forEach((e) => window.removeEventListener(e, go));
    ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, go));
    return () => {
      off();
      clearTimeout(t);
    };
  }, []);
  return said ? <OnAir text={said} /> : <p className="on-air" />;
}

/** Die Vorgeschichte, ein Absatz nach dem anderen */
function Story() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % WORLD.story.length), 11_000);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="title-story" key={i}>
      {WORLD.story[i]}
    </p>
  );
}
