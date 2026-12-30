import { useState } from 'react';
import { getMap, SHIFT } from '@strike/shared';
import { LocalConnection } from '../../net/connection';
import { settings } from '../../settings';
import { shiftBook } from '../../shift';
import { useAccount } from '../account';
import type { Nav } from '../App';
import { Button, Panel, Select } from '../common';
import { ShiftBoard } from '../shiftBoard';
import { usePrefetchedMap } from '../usePrefetchedMap';
import { gatePicture, SKILLS } from './GateScreen';

export const SHIFT_MAP = 'blacktide';
/** LETZTE SCHICHT starten; die Stufe steht im Schichtbuch */
export const startShift = (nav: Nav, playerName: string, botSkill: number) => nav.start(new LocalConnection({ mode: 'shift', mapId: SHIFT_MAP, playerName, bots: SHIFT.crew - 1, botSkill, tier: shiftBook.get().tier }));

/** Hinter dem Tor am Hafen: LETZTE SCHICHT (vorerst nur mit Bots) */
export function ShiftScreen({ nav }: { nav: Nav }) {
  const acc = useAccount();
  usePrefetchedMap(SHIFT_MAP);
  const [skill, setSkill] = useState('0.55');
  const map = getMap(SHIFT_MAP);
  return (
    <Panel title="Letzte Schicht" onBack={() => nav.go('menu')} wide>
      <div className="gate" data-testid="gate">
        <div className="gate-hero" style={{ backgroundImage: `url(${gatePicture(SHIFT_MAP)})` }}>
          <div>
            <h3>{map.name}</h3>
            <p>Zu viert auf einer sinkenden Bohrinsel, mitten im Sturm. Haltet zehn Wellen durch, dann holt euch der Hubschrauber.</p>
          </div>
        </div>
        <ShiftBoard>
          <div className="gate-ways">
            <section className="card">
              <h3>Mit Bots</h3>
              <p>Drei als BOT gekennzeichnete Kollegen kämpfen an deiner Seite. Ein Lauf dauert etwa {SHIFT.minutes} Minuten.</p>
              <Select label="Bot-Stärke" value={skill} options={SKILLS} onChange={setSkill} />
              <Button kind="primary" onClick={() => startShift(nav, acc.me?.user.name ?? (settings.get().playerName || 'Spieler'), +skill)} testId="gate-local">
                Schicht antreten
              </Button>
            </section>
          </div>
        </ShiftBoard>
      </div>
    </Panel>
  );
}
