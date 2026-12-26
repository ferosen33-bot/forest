import { useState, useSyncExternalStore } from 'react';
import { EMBLEM_FRAMES, EQUIPMENT, onlineOnly, REWARD_BY_ID, SKINS, WEAPONS, type Career } from '@strike/shared';
import { useCareers } from '../../career';
import { RankBadge } from '../RankBadge';
import { SkinPreview } from '../SkinPreview';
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
      <SkinPicker />
      <FramePicker />
    </Panel>
  );
}

const SKINNABLE = WEAPONS.filter((w) => w.category !== 'grenade' && w.id !== 'claws');
const SWATCH: Record<string, string> = {
  camo: 'radial-gradient(circle at 30% 35%, B 0 22%, transparent 23%), radial-gradient(circle at 70% 65%, C 0 18%, transparent 19%), radial-gradient(circle at 75% 20%, B 0 12%, transparent 13%), A',
  carbon: 'repeating-linear-gradient(45deg, A 0 3px, B 3px 6px)',
  lines: 'linear-gradient(90deg, transparent 45%, B 45% 52%, transparent 52%), linear-gradient(0deg, transparent 60%, B 60% 66%, transparent 66%), A',
  stripes: 'repeating-linear-gradient(110deg, A 0 7px, B 7px 11px)',
  oxide: 'radial-gradient(circle at 60% 40%, B 0 30%, transparent 45%), linear-gradient(135deg, A, C)',
  hex: 'radial-gradient(circle, A 0 55%, B 56% 62%, A 63%)',
  topo: 'repeating-radial-gradient(ellipse at 30% 120%, C 0 6px, B 6px 7.5px, A 7.5px 13px)',
  facet: 'conic-gradient(from 20deg at 35% 55%, A 0 60deg, B 60deg 130deg, C 130deg 170deg, B 170deg 235deg, A 235deg 300deg, B 300deg)',
};
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Ziel und Stand einer Freischaltung (der jeweils weitere der beiden Stände) */
function Goal({ id, local, server }: { id: string; local: Career; server: Career | null }) {
  const r = REWARD_BY_ID[id];
  if (!r) return null;
  const now = Math.max(local[r.stat], server?.[r.stat] ?? -1);
  return (
    <small className="goal">
      🔒 {r.goal}
      {onlineOnly(r) ? <i>nur im Online-Ranked</i> : <i>{`${Math.min(now, r.need)} / ${r.need}`}</i>}
    </small>
  );
}

/** Emblem-Rahmen: Zierde um das Rangemblem in Punktetafel, MVP-Anzeige und Profil */
function FramePicker() {
  const s = useSettings();
  const c = useCareers();
  return (
    <section className="card skins-card" data-testid="frames">
      <h3>Emblem-Rahmen</h3>
      <p className="muted">Ein Rahmen um dein Emblem in der Punktetafel, bei der MVP-Anzeige und im Profil. Alle Rahmen werden freigespielt.</p>
      <div className="skin-grid frame-grid">
        <button className={`skin-tile ${!s.emblemFrame ? 'active' : ''}`} onClick={() => settings.set({ emblemFrame: '' })} data-testid="frame-none">
          <RankBadge rank={-1} size={56} animated={false} />
          Ohne Rahmen
        </button>
        {EMBLEM_FRAMES.map((f) => {
          const where = c.where(f.id);
          return (
            <button key={f.id} className={`skin-tile ${s.emblemFrame === f.id ? 'active' : ''} ${where === null ? 'locked' : ''}`} disabled={where === null} onClick={() => settings.set({ emblemFrame: f.id })} data-testid={`frame-${f.id}`}>
              <RankBadge rank={-1} size={74} animated={false} frame={f.id} />
              {f.name}
              {where ? <small className="where">{where}</small> : null}
              {where === null && <Goal id={f.id} local={c.local} server={c.server} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Waffen-Skins: rein kosmetisch, für andere Spieler online sichtbar; einige werden freigespielt (rewards.ts). */
function SkinPicker() {
  const s = useSettings();
  const c = useCareers();
  const [weapon, setWeapon] = useState(s.loadout.primary[1] ?? 'ak');
  const cur = s.skins[weapon];
  /** gesperrter Skin, der nur angesehen wird */
  const [peek, setPeek] = useState<string | null>(null);
  const choose = (id: string | null) => {
    const next = Object.fromEntries(Object.entries(s.skins).filter(([w]) => w !== weapon));
    if (id) next[weapon] = id;
    settings.set({ skins: next });
    setPeek(null);
  };
  const count = Object.keys(s.skins).length;
  return (
    <section className="card skins-card" data-testid="skins">
      <h3>Waffen-Skins</h3>
      <p className="muted">Rein kosmetisch – kein Shop, keine Kisten. Acht Skins sind frei, acht weitere schaltest du durch Ränge und Spielziele frei. Andere Spieler sehen deinen Skin online an deiner Waffe. Höchstens 8 Waffen mit eigenem Skin ({count}/8).</p>
      <div className="skins-row">
        <div className="skins-left">
          <Select label="Waffe" value={weapon} options={SKINNABLE.map((w) => ({ value: w.id, label: `${w.name}${s.skins[w.id] ? ' ●' : ''}` }))} onChange={setWeapon} />
          <SkinPreview weaponId={weapon} skin={peek ?? cur} />
          {peek && (
            <p className="muted" data-testid="skin-peek">
              Vorschau „{SKINS.find((k) => k.id === peek)?.name}“ – noch gesperrt: {REWARD_BY_ID[peek]?.goal}
            </p>
          )}
        </div>
        <div className="skin-grid">
          <button className={`skin-tile ${!cur ? 'active' : ''}`} onClick={() => choose(null)} data-testid="skin-none">
            <span className="sw" style={{ background: 'linear-gradient(135deg, #3a3d42, #1d1f22)' }} />
            Werkszustand
          </button>
          {SKINS.filter((k) => !k.paint).map((k) => {
            const where = c.where(k.id);
            return (
            <button
              key={k.id}
              className={`skin-tile ${cur === k.id ? 'active' : ''} ${where === null ? 'locked' : ''} ${peek === k.id ? 'peek' : ''}`}
              disabled={where !== null && !cur && count >= 8}
              title={where === null ? `${k.desc} (gesperrt – Klick zeigt eine Vorschau)` : k.desc}
              onClick={() => (where === null ? setPeek(peek === k.id ? null : k.id) : choose(k.id))}
              data-testid={`skin-${k.id}`}
            >
              <span className="sw" style={{ background: SWATCH[k.pattern ?? 'camo'].replace(/\bA\b/g, hex(k.colors[0])).replace(/\bB\b/g, hex(k.colors[1])).replace(/\bC\b/g, hex(k.colors[2])) }} />
              {k.name}
              {where ? <small className="where">{where}</small> : null}
              {where === null && <Goal id={k.id} local={c.local} server={c.server} />}
            </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export { useSettings };
