import { GAME } from '@strike/shared';
import { Button, Panel } from '../common';
import type { Nav } from '../App';

/** Browser erlauben Seiten nicht, ihren eigenen Tab zu schließen (außer per Skript geöffnete) – daher ehrlicher Hinweis. */
export function ExitScreen({ nav }: { nav: Nav }) {
  return (
    <Panel title="Beenden" onBack={() => nav.go('menu')}>
      <p>Danke fürs Spielen von {GAME.name}. Einstellungen sind lokal gespeichert.</p>
      <p className="hint">Ein Browserspiel kann seinen Tab nicht selbst schließen. Schließe den Tab oder das Fenster, um das Spiel zu beenden.</p>
      <div className="row-actions">
        <Button
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            window.close();
          }}
        >
          Fenster schließen versuchen
        </Button>
        <Button kind="primary" onClick={() => nav.go('menu')}>
          Zurück zum Menü
        </Button>
      </div>
    </Panel>
  );
}
