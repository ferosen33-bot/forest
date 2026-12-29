import { getMap, type HubPanelId, type HubStation } from '@strike/shared';
import { useCareers } from '../../career';
import { keyLabel, type Action } from '../../settings';
import type { Nav } from '../App';
import { Button, Panel } from '../common';
import { LegalLinks } from '../screens/LegalScreen';
import { useSettings } from '../../settings';
import { cssColor } from './HubHud';
import { curfewStation } from './GateScreen';

/** Auskunft: was wo ist, wie man sich bewegt, dazu alles, was keinen eigenen Ort hat */
export function InfoScreen({ nav, onTravel, onSimple }: { nav: Nav; onTravel: (s: HubStation) => void; onSimple: () => void }) {
  const keys = useSettings().keys;
  const seen = new Set<HubPanelId>();
  // Je Bereich eine Zeile: Die Tore zu den einzelnen Karten stehen für sich auf der Insel
  const places = [curfewStation(), ...getMap('hub').hub!.stations].filter((s) => s.id === 'curfew' || (s.id !== 'info' && !seen.has(s.panel) && seen.add(s.panel)));
  const how: [string, string][] = [
    [['forward', 'left', 'back', 'right'].map((a) => keyLabel(keys[a as Action])).join(' '), 'Laufen'],
    [keyLabel(keys.jump), 'Springen'],
    [keyLabel(keys.use), 'Station öffnen'],
    [keyLabel(keys.map), 'Karte und Schnellwahl'],
    [keyLabel(keys.radio), 'Gesten'],
    [keyLabel(keys.chat), 'Chat mit allen auf der Insel'],
    ['Mausrad', 'Kamera näher oder weiter weg'],
  ];
  return (
    <Panel title="Auskunft" onBack={() => nav.go('menu')} wide>
      <div className="info-page" data-testid="info">
        <section>
          <h3>Was es hier gibt</h3>
          <ul className="info-places">
            {places.map((s) => (
              <li key={s.id} style={{ ['--c' as string]: cssColor(s.color) }}>
                <button onClick={() => onTravel(s)}>
                  <b>{s.id === 'curfew' ? s.name : s.panel === 'zombie' ? 'QUARANTÄNE' : s.panel === 'unranked' ? 'TERMINAL' : s.name}</b>
                  <span>{s.id === 'curfew' ? s.hint : s.panel === 'zombie' ? 'Drei Tore zu den Zombie-Karten' : s.panel === 'unranked' ? 'Fünf Tore zu den Bombenkarten, am Tisch die Übersicht' : s.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>Steuerung</h3>
          <dl className="info-keys">
            {how.map(([k, t]) => (
              <div key={t}>
                <dt>
                  <kbd>{k}</kbd>
                </dt>
                <dd>{t}</dd>
              </div>
            ))}
          </dl>
          <div className="col-actions">
            <Button onClick={() => nav.go('settings')}>Einstellungen</Button>
            <Button onClick={() => nav.go('credits')} testId="info-credits">
              Mitwirkende und Lizenzen
            </Button>
            <Button onClick={onSimple} title="Läuft auch auf schwachen Rechnern. Zurück geht es jederzeit über „Basis betreten“." testId="info-simple">
              Einfaches Menü statt Basis
            </Button>
          </div>
          <LegalLinks open={(p) => nav.go(p)} />
        </section>
      </div>
    </Panel>
  );
}

/** Ohne Gameserver gibt es keine Rangliste und kein Konto, aber die Werte dieses Geräts */
export function DeviceCareer({ nav, title }: { nav: Nav; title: string }) {
  const c = useCareers().local;
  const rows: [string, string | number][] = [
    ['Beendete Matches', c.matches],
    ['Siege', c.wins],
    ['Abschüsse', c.kills],
    ['davon Kopfschüsse', c.kills ? `${c.hs} (${Math.round((c.hs / c.kills) * 100)} %)` : c.hs],
    ['Bester Spieler der Runde (MVP)', c.mvps],
    ['Gewonnene Fluchten (Zombie Escape)', c.zeWins],
  ];
  return (
    <Panel title={title} onBack={() => nav.go('menu')}>
      <div data-testid="device-career">
        <p className="muted">Ranglisten, Ränge und Konten brauchen den Online-Server. Hier stehen die Werte der Spiele auf diesem Gerät.</p>
        <table className="table">
          <tbody>
            {rows.map(([a, b]) => (
              <tr key={a}>
                <td>{a}</td>
                <td>
                  <b>{b}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
