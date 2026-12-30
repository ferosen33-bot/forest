import { getMap } from '@strike/shared';
import type { Nav } from '../App';
import { Panel } from '../common';
import { CREW_MAP, CrewPlay } from '../CrewPlay';
import { usePrefetchedMap } from '../usePrefetchedMap';
import { gatePicture } from './GateScreen';

/** Hinter dem Tor am Hafen: LETZTE SCHICHT */
export function ShiftScreen({ nav }: { nav: Nav }) {
  usePrefetchedMap(CREW_MAP.shift);
  const map = getMap(CREW_MAP.shift);
  return (
    <Panel title="Letzte Schicht" onBack={() => nav.go('menu')} wide>
      <div className="gate" data-testid="gate">
        <div className="gate-hero" style={{ backgroundImage: `url(${gatePicture(map.id)})` }}>
          <div>
            <h3>{map.name}</h3>
            <p>Zu viert auf einer sinkenden Bohrinsel, mitten im Sturm. Haltet zehn Wellen durch, dann holt euch der Hubschrauber.</p>
          </div>
        </div>
        <CrewPlay nav={nav} mode="shift" testId="gate-local" />
      </div>
    </Panel>
  );
}
