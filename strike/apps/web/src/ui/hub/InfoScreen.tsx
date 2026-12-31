import { getMap, WEAPONS, type HubPanelId, type HubSpot, type HubStation } from '@strike/shared';
import { useCareers } from '../../career';
import { useFile } from '../../dossier';
import { keyLabel, type Action } from '../../settings';
import type { Nav } from '../App';
import { Button, Panel } from '../common';
import { MyCard } from '../PlayerCard';
import { GunTile } from '../screens/DossierScreen';
import { LegalLinks } from '../screens/LegalScreen';
import { useSettings } from '../../settings';
import { cssColor } from './HubHud';
import { curfewStation } from './GateScreen';

/** Auskunft: was wo ist, wie man sich bewegt, dazu alles, was keinen eigenen Ort hat */
export function InfoScreen({ nav, onTravel, onSimple }: { nav: Nav; onTravel: (s: HubStation | HubSpot) => void; onSimple: () => void }) {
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
    <Panel title="Info Desk" onBack={() => nav.go('menu')} wide>
      <div className="info-page" data-testid="info">
        <section>
          <h3>Was es hier gibt</h3>
          <ul className="info-places">
            {places.map((s) => (
              <li key={s.id} style={{ ['--c' as string]: cssColor(s.color) }}>
                <button onClick={() => onTravel(s)}>
                  <b>{s.id === 'curfew' ? s.name : s.panel === 'zombie' ? 'QUARANTINE' : s.panel === 'unranked' ? 'TERMINAL' : s.name}</b>
                  <span>{s.id === 'curfew' ? s.hint : s.panel === 'zombie' ? 'Drei Tore zu den Zombie-Karten' : s.panel === 'unranked' ? 'Fünf Tore zu den Bombenkarten, am Tisch die Übersicht' : s.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h3>LOWTIDE: Ruhe nach dem Match</h3>
          <ul className="info-places" data-testid="info-spots">
            {getMap('hub').hub!.spots.map((s) => (
              <li key={s.id} style={{ ['--c' as string]: '#ffb35c' }}>
                <button onClick={() => onTravel(s)}>
                  <b>{s.name}</b>
                  <span>{s.hint.de}</span>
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
            <Button onClick={onSimple} title="Läuft auch auf schwachen Rechnern. Zurück geht es jederzeit über „Enter the Island“." testId="info-simple">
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
  const c = useCareers().local,
    d = useFile().file;
  const de = (n: number) => n.toLocaleString('de-DE'),
    part = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)} %` : '–');
  const rows: [string, string | number, string?][] = [
    ['Matches beendet', de(c.matches)],
    ['Siege', de(c.wins), part(c.wins, c.matches)],
    ['Abschüsse', de(c.kills)],
    ['Kopfschüsse', de(c.hs), part(c.hs, c.kills)],
    ['Bester der Runde', de(c.mvps)],
    ['Fluchten geschafft', de(c.zeWins)],
  ];
  const best = WEAPONS.filter((w) => (d.guns[w.id] ?? 0) > 0)
    .sort((a, b) => d.guns[b.id] - d.guns[a.id])
    .slice(0, 3);
  return (
    <Panel title={title} onBack={() => nav.go('menu')} wide>
      <div className="device-career" data-testid="device-career">
        <div className="file-top">
          <MyCard />
          <p className="muted">Ranglisten, Ränge und Konten brauchen den Online-Server. Hier stehen die Werte der Spiele auf diesem Gerät.</p>
        </div>
        <div className="stat-grid">
          {rows.map(([name, v, note]) => (
            <div key={name} className="stat">
              <div className="stat-v">
                {v} {note && <small>{note}</small>}
              </div>
              <div className="stat-k">{name}</div>
            </div>
          ))}
        </div>
        <h3>Deine Waffen</h3>
        {best.length ? (
          <div className="gain-guns file-guns">
            {best.map((w) => (
              <GunTile key={w.id} w={w} kills={d.guns[w.id]} />
            ))}
          </div>
        ) : (
          <p className="muted">Noch keine. Nach dem ersten Match stehen hier die drei, mit denen du am meisten triffst.</p>
        )}
      </div>
    </Panel>
  );
}
