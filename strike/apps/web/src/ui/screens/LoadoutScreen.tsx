import { useSyncExternalStore } from 'react';
import { EQUIPMENT, WEAPONS } from '@strike/shared';
import { settings, type Loadout } from '../../settings';
import { Panel, Select, Toggle } from '../common';
import type { Nav } from '../App';

function useSettings() {
  return useSyncExternalStore(
    (l) => settings.subscribe(l),
    () => settings.get(),
  );
}

export function LoadoutScreen({ nav }: { nav: Nav }) {
  const s = useSettings();
  const L = s.loadout;
  const set = (p: Partial<Loadout>) => settings.set({ loadout: { ...L, ...p } });
  const prim = (t: 1 | 2) => WEAPONS.filter((w) => w.slot === 1 && w.teams.includes(t));
  const pist = (t: 1 | 2) => WEAPONS.filter((w) => w.slot === 2 && w.teams.includes(t));
  const nades = WEAPONS.filter((w) => w.category === 'grenade');
  const cost = (t: 1 | 2) => {
    const p = WEAPONS.find((w) => w.id === L.primary[t])?.price ?? 0;
    const a = L.armor === 'helmet' ? EQUIPMENT.helmet.price : L.armor === 'kevlar' ? EQUIPMENT.kevlar.price : 0;
    const g = L.grenades.reduce((sum, id) => sum + (WEAPONS.find((w) => w.id === id)?.price ?? 0), 0);
    return p + a + g + (t === 2 && L.defuser ? EQUIPMENT.defuser.price : 0);
  };
  return (
    <Panel title="Loadouts" onBack={() => nav.go('menu')} wide>
      <p className="hint">Der Schnellkauf ({s.keys.quickBuy}) kauft in der Kaufphase dieses Paket, soweit dein Geld reicht. Reihenfolge: Rüstung, Primärwaffe, Pistole (falls nicht die Standardpistole), Granaten, Entschärfer.</p>
      <div className="cards two">
        {([1, 2] as const).map((t) => (
          <section className="card" key={t}>
            <h3>{t === 1 ? 'Angreifer · RAVEN' : 'Verteidiger · AEGIS'}</h3>
            <Select label="Primärwaffe" value={L.primary[t]} options={prim(t).map((w) => ({ value: w.id, label: `${w.name} – $${w.price}` }))} onChange={(v) => set({ primary: { ...L.primary, [t]: v } })} />
            <Select label="Pistole (Kauf)" value={L.pistol[t]} options={pist(t).map((w) => ({ value: w.id, label: `${w.name} – $${w.price}` }))} onChange={(v) => set({ pistol: { ...L.pistol, [t]: v } })} />
            <p className="muted">{WEAPONS.find((w) => w.id === L.primary[t])?.blurb}</p>
            <p>
              Gesamtkosten: <b>${cost(t)}</b>
            </p>
          </section>
        ))}
        <section className="card">
          <h3>Ausrüstung</h3>
          <Select
            label="Rüstung"
            value={L.armor}
            options={[
              { value: 'none', label: 'Keine' },
              { value: 'kevlar', label: `${EQUIPMENT.kevlar.name} – $${EQUIPMENT.kevlar.price}` },
              { value: 'helmet', label: `${EQUIPMENT.helmet.name} – $${EQUIPMENT.helmet.price}` },
            ]}
            onChange={(v) => set({ armor: v })}
          />
          {nades.map((n) => (
            <Toggle key={n.id} label={`${n.name} – $${n.price}`} value={L.grenades.includes(n.id)} onChange={(on) => set({ grenades: on ? [...L.grenades, n.id] : L.grenades.filter((g) => g !== n.id) })} />
          ))}
          <Toggle label={`${EQUIPMENT.defuser.name} (nur Verteidiger) – $${EQUIPMENT.defuser.price}`} value={L.defuser} onChange={(v) => set({ defuser: v })} />
        </section>
      </div>
    </Panel>
  );
}

export { useSettings };
