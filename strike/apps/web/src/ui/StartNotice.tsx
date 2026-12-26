import { useState } from 'react';
import { confirmNotice } from '../legal';
import { OFFLINE_ONLY } from '../offline';
import { Wordmark } from './brand';
import { Button } from './common';
import { MenuBackground } from './MenuBackground';
import { LegalLinks, LegalScreen, type LegalPage } from './screens/LegalScreen';

/** Hinweis vor dem ersten Start: Alter, Gewalt, Lichtblitze. Er wird einmal bestätigt und dann gemerkt. */
export function StartNotice({ onOk }: { onOk: () => void }) {
  const [page, setPage] = useState<LegalPage | null>(null);
  return (
    <div className="menu-root">
      <MenuBackground home={false} />
      <main className="menu-main start-notice">
        {page ? (
          <LegalScreen page={page} onBack={() => setPage(null)} />
        ) : (
          <section className="notice-box" data-testid="start-notice">
            <Wordmark />
            <div className="notice-head">
              <span className="notice-age" aria-hidden>
                16+
              </span>
              <h2>Bevor es losgeht</h2>
            </div>
            <ul>
              <li>Hier wird mit Waffen gekämpft. Es gibt Blut, tote Spielfiguren und Zombies. Wir empfehlen das Spiel ab 16 Jahren.</li>
              <li>
                <b>Achtung bei Epilepsie:</b> Blendgranaten, Mündungsfeuer und Explosionen erzeugen helle Lichtblitze.
              </li>
              <li>Mach ab und zu eine Pause.</li>
            </ul>
            {!OFFLINE_ONLY && <p className="hint">Stürzt das Spiel ab, schickt es uns den technischen Fehler ohne deinen Namen. Abschalten: Einstellungen, „HUD & Debug“.</p>}
            <p className="hint">Die Altersangabe ist unsere eigene Empfehlung und keine amtliche Freigabe (USK).</p>
            <Button
              kind="primary"
              testId="notice-ok"
              onClick={() => {
                confirmNotice();
                onOk();
              }}
            >
              Ich bin mindestens 16 – weiter
            </Button>
            <LegalLinks open={setPage} />
          </section>
        )}
      </main>
    </div>
  );
}
