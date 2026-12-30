import { useState } from 'react';
import { CASES, EQUIPMENT, itemOf, ITEMS, RARITIES, SKINS, WEAPONS, type LookSide } from '@strike/shared';
import type { Show } from '../../game/render/itemStage';
import { audio } from '../../game/audio/audio';
import { useCareers } from '../../career';
import { settings, useSettings, type Loadout } from '../../settings';
import type { Nav } from '../App';
import { Button, Select, Toggle } from '../common';
import { WeaponIcon } from '../icons';
import { CraftButton } from './Depot';
import { Goal } from './Goal';
import { goalOf, ItemPic, ItemTile, nameOf, rarityOf, RarityTag, useSource, Vault, Wallet } from './Vault';

const GROUPS = [
  { name: 'Gewehre', cats: ['rifle', 'dmr', 'sniper'] },
  { name: 'Maschinenpistolen', cats: ['smg'] },
  { name: 'Schrotflinten', cats: ['shotgun'] },
  { name: 'Pistolen', cats: ['pistol'] },
  { name: 'Nahkampf', cats: ['knife'] },
];
const SKINNABLE = WEAPONS.filter((w) => w.category !== 'grenade' && w.id !== 'claws');
const RANK = (id: string) => RARITIES.findIndex((r) => r.id === itemOf(id)?.rarity);

/** Waffenkammer: Lackierung je Waffe und das Paket für den Schnellkauf */
export function ArmoryScreen({ nav }: { nav: Nav }) {
  const s = useSettings();
  const c = useCareers();
  const [source, setSource, both] = useSource();
  const [tab, setTab] = useState<'skins' | 'buy'>('skins');
  const [weapon, setWeapon] = useState(s.loadout.primary[1] ?? 'ak');
  const [side, setSide] = useState<1 | 2>(1);
  /** gesperrter Lack, der nur angesehen wird */
  const [peek, setPeek] = useState<string | null>(null);
  const cur = s.skins[weapon];
  const seen = peek ?? cur;
  const def = WEAPONS.find((w) => w.id === weapon)!;
  const choose = (id: string | null) => {
    const next = Object.fromEntries(Object.entries(s.skins).filter(([w]) => w !== weapon));
    if (id) next[weapon] = id;
    settings.set({ skins: next });
    setPeek(null);
  };
  const tile = (id: string) => {
    const where = c.where(id, weapon);
    return (
      <ItemTile
        key={id}
        id={id}
        testId={`skin-${id}`}
        active={cur === id}
        peek={peek === id}
        locked={where === null}
        title={where === null ? 'Noch gesperrt: Ein Klick zeigt eine Vorschau' : undefined}
        onClick={() => (where === null ? setPeek(peek === id ? null : id) : choose(id))}
        note={where ? <small className="where">{where}</small> : where === null && !itemOf(id) ? <Goal id={id} local={c.local} server={c.server} weapon={weapon} /> : null}
      />
    );
  };
  const mine = (id: string) => c.where(id, weapon) !== null;
  const painted = ITEMS.filter((i) => i.kind === 'skin')
    .map((i) => i.id)
    .sort((a, b) => +mine(b) - +mine(a) || RANK(b) - RANK(a));
  const item = itemOf(seen);
  const owned = seen ? mine(seen) : true;
  const team: LookSide = side;
  const gun = s.loadout.primary[side];
  const show: Show = tab === 'skins' ? { kind: 'weapon', weapon, skin: seen } : { kind: 'figure', team, look: Math.max(0, s.looks[team]), wear: s.wear, weapon: gun, skin: s.skins[gun] };
  return (
    <Vault
      testId="armory"
      title="Waffenkammer"
      onBack={() => nav.go('menu')}
      onEsc={() => (peek ? setPeek(null) : nav.go('menu'))}
      show={show}
      tint={tab === 'skins' ? (rarityOf(seen)?.color ?? null) : side === 1 ? '#ff6a1a' : '#19d3ff'}
      head={
        <>
          <Tabs value={tab} set={setTab} tabs={[['skins', 'Lackierungen'], ['buy', 'Schnellkauf']]} />
          {tab === 'skins' && <Wallet source={source} onSource={setSource} both={both} />}
        </>
      }
      left={
        tab === 'skins' ? (
          GROUPS.map((g) => (
            <section key={g.name}>
              <h3>{g.name}</h3>
              {SKINNABLE.filter((w) => g.cats.includes(w.category)).map((w) => (
                <button
                  key={w.id}
                  className={`gun-row ${w.id === weapon ? 'active' : ''}`}
                  aria-pressed={w.id === weapon}
                  data-testid={`gun-${w.id}`}
                  style={{ '--r': rarityOf(s.skins[w.id])?.color ?? 'transparent' } as React.CSSProperties}
                  onClick={() => {
                    audio.uiClick('click');
                    setWeapon(w.id);
                    setPeek(null);
                  }}
                >
                  <span>
                    <b>{w.name}</b>
                    <small>{nameOf(s.skins[w.id])}</small>
                  </span>
                  <WeaponIcon id={w.id} h={w.slot === 1 ? 20 : 18} />
                </button>
              ))}
            </section>
          ))
        ) : (
          <SideCards side={side} set={(t) => t !== 3 && setSide(t)} sides={[1, 2]} />
        )
      }
      right={
        tab === 'skins' ? (
          <div data-testid="skins">
            <div className="item-grid">
              <ItemTile id="none" name="Werkszustand" testId="skin-none" active={!cur && !peek} pic={<ItemPic id="urban" className="plain" />} onClick={() => choose(null)} />
            </div>
            <h3>Aus Kisten</h3>
            <div className="item-grid">{painted.map(tile)}</div>
            <h3>Durch Spielziele</h3>
            <div className="item-grid">{SKINS.filter((k) => !k.paint).map((k) => tile(k.id))}</div>
          </div>
        ) : (
          <BuyPack side={side} />
        )
      }
      foot={
        tab === 'skins' ? (
          <div className="look" data-testid={peek ? 'skin-peek' : 'look'}>
            <span>
              {item && <RarityTag id={item.rarity} />}
              <b>
                {def.name} · {nameOf(seen)}
              </b>
              <small>
                {(seen && (item?.desc ?? SKINS.find((k) => k.id === seen)?.desc)) || 'Wie aus der Fabrik'}
                {!owned && (item ? ` – aus der ${CASES.find((k) => k.id === item.case)!.name}` : ` – gesperrt: ${goalText(seen!)}`)}
              </small>
            </span>
            {!owned && item && <CraftButton item={item} source={source} nav={nav} />}
            {!owned && item && <Button onClick={() => nav.go('cases')}>Zum Depot</Button>}
          </div>
        ) : (
          <div className="look">
            <span>
              <b>Schnellkauf mit {s.keys.quickBuy.replace('Key', '')}</b>
              <small>Kauft in der Kaufphase dieses Paket, soweit das Geld reicht: Rüstung, Primärwaffe, Pistole, Granaten, Entschärfer.</small>
            </span>
          </div>
        )
      }
    />
  );
}
const goalText = (id: string) => goalOf(id)?.goal ?? '';

export function Tabs<T extends string>({ value, set, tabs }: { value: T; set: (t: T) => void; tabs: [T, string][] }) {
  return (
    <div className="vault-tabs" role="tablist">
      {tabs.map(([id, label]) => (
        <button
          key={id}
          role="tab"
          aria-selected={value === id}
          className={value === id ? 'on' : ''}
          data-testid={`tab-${id}`}
          onClick={() => {
            audio.uiClick('click');
            set(id);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const SIDE = {
  1: { name: 'RAVEN', sub: 'Angreifer', color: 'var(--raven)' },
  2: { name: 'AEGIS', sub: 'Verteidiger', color: 'var(--aegis)' },
  3: { name: 'Überlebende', sub: 'Zombie Escape', color: '#4fe39a' },
} as const;
export function SideCards({ side, set, sides }: { side: LookSide; set: (s: LookSide) => void; sides: LookSide[] }) {
  return (
    <>
      <h3>Seite</h3>
      {sides.map((t) => (
        <button
          key={t}
          className={`side-card ${t === side ? 'active' : ''}`}
          aria-pressed={t === side}
          data-testid={`side-${t}`}
          style={{ '--r': SIDE[t].color } as React.CSSProperties}
          onClick={() => {
            audio.uiClick('click');
            set(t);
          }}
        >
          <b>{SIDE[t].name}</b>
          <small>{SIDE[t].sub}</small>
        </button>
      ))}
    </>
  );
}

function BuyPack({ side }: { side: 1 | 2 }) {
  const L = useSettings().loadout;
  const set = (p: Partial<Loadout>) => settings.set({ loadout: { ...L, ...p } });
  const opts = (slot: 1 | 2) => WEAPONS.filter((w) => w.slot === slot && w.teams.includes(side)).map((w) => ({ value: w.id, label: `${w.name} – $${w.price}` }));
  const price = (id: string) => WEAPONS.find((w) => w.id === id)?.price ?? 0;
  const armor = L.armor === 'none' ? 0 : EQUIPMENT[L.armor].price;
  const cost = price(L.primary[side]) + armor + L.grenades.reduce((sum, id) => sum + price(id), 0) + (side === 2 && L.defuser ? EQUIPMENT.defuser.price : 0);
  return (
    <div className="buy-pack">
      <h3>Waffen</h3>
      <Select label="Primärwaffe" value={L.primary[side]} options={opts(1)} onChange={(v) => set({ primary: { ...L.primary, [side]: v } })} />
      <Select label="Pistole" value={L.pistol[side]} options={opts(2)} onChange={(v) => set({ pistol: { ...L.pistol, [side]: v } })} />
      <p className="vault-note">{WEAPONS.find((w) => w.id === L.primary[side])?.blurb}</p>
      <h3>Ausrüstung für beide Seiten</h3>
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
      {WEAPONS.filter((w) => w.category === 'grenade').map((n) => (
        <Toggle key={n.id} label={`${n.name} – $${n.price}`} value={L.grenades.includes(n.id)} onChange={(on) => set({ grenades: on ? [...L.grenades, n.id] : L.grenades.filter((g) => g !== n.id) })} />
      ))}
      <Toggle label={`${EQUIPMENT.defuser.name} (nur AEGIS) – $${EQUIPMENT.defuser.price}`} value={L.defuser} onChange={(v) => set({ defuser: v })} />
      <p className="buy-total">
        Zusammen <b>${cost}</b>
      </p>
    </div>
  );
}
