import { useEffect, useRef, useState } from 'react';
import { computeDamage, EQUIPMENT, MOVEMENT, parseEquipment, WEAPON_BY_ID, WEAPON_CLASSES, WEAPONS, type WeaponDef } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel, useSettings } from '../../settings';
import { Sym, WeaponIcon, type SymbolId } from '../icons';

/** fünf Waffenspalten nach Preis, darunter Granaten und Ausrüstung */
const GROUPS = [...WEAPON_CLASSES, { name: 'Granaten', cats: ['grenade'] as const }];
const GUNS = WEAPONS.filter((w) => w.category !== 'knife' && w.category !== 'grenade');

/** Treffer bis zum Ausschalten auf 15 m, Gegner mit Weste und Helm */
function hitsToKill(w: WeaponDef, region: 'head' | 'chest') {
  let hp = 100,
    armor = 100;
  for (let n = 1; n <= 30; n++) {
    for (let i = 0; i < w.pellets; i++) {
      const d = computeDamage(w, region, 15, armor, true);
      hp -= d.health;
      armor = Math.max(0, armor - d.armor);
    }
    if (hp <= 0) return n;
  }
  return 30;
}
/** Hochziehen über die ersten zehn Schuss in Grad: je kleiner, desto leichter zu halten */
const climb = (w: WeaponDef) => (w.auto ? w.pattern.slice(0, 10).reduce((a, [, p]) => a + Math.abs(p), 0) : (w.pattern[0]?.[1] ?? 0) * 2);
/** Entfernung in m, auf der ein ruhiger Schuss den Kopf (12 cm Radius) sicher trifft */
const reach = (w: WeaponDef) => 0.12 / Math.tan((Math.max(0.02, w.zoomSpread ?? w.spread.stand) * Math.PI) / 180);

const max = (f: (w: WeaponDef) => number) => Math.max(...GUNS.map(f));
const M = { dmg: max((w) => w.damage * w.pellets), rate: max((w) => 1 / w.fireInterval), climb: max(climb), mag: max((w) => w.magSize) };

function Stat({ label, v, text }: { label: string; v: number; text: string }) {
  return (
    <div className="bs-row">
      <span>{label}</span>
      <div className="bs-bar">
        <i style={{ width: `${Math.round(Math.max(0.03, Math.min(1, v)) * 100)}%` }} />
      </div>
      <b>{text}</b>
    </div>
  );
}

function Details({ id }: { id: string }) {
  const w = WEAPON_BY_ID[id];
  if (!w) {
    const e = EQUIPMENT[id as keyof typeof EQUIPMENT];
    if (!e) return <div className="buy-info empty">Zeige auf einen Gegenstand, um seine Werte zu sehen.</div>;
    return (
      <div className="buy-info">
        <div className="bi-big">
          <Sym id={id as SymbolId} size={74} />
        </div>
        <h3>{e.name}</h3>
        <p>{id === 'kevlar' ? 'Schützt Brust und Bauch. Weniger Schaden, weniger Wackeln bei Treffern.' : id === 'helmet' ? 'Schützt auch den Kopf: viele Pistolen und MPs brauchen dann einen Treffer mehr.' : 'Entschärft die Bombe in der halben Zeit.'}</p>
      </div>
    );
  }
  const gun = w.category !== 'grenade';
  return (
    <div className="buy-info" data-testid="buy-info">
      <div className="bi-big">
        <WeaponIcon id={id} h={gun ? 64 : 74} />
      </div>
      <h3>{w.name}</h3>
      <p>{w.blurb}</p>
      {gun && (
        <>
          <Stat label="Schaden" v={(w.damage * w.pellets) / M.dmg} text={w.pellets > 1 ? `${w.pellets}×${w.damage}` : String(w.damage)} />
          <Stat label="Feuerrate" v={1 / w.fireInterval / M.rate} text={`${Math.round(60 / w.fireInterval)}/min`} />
          <Stat label="Panzerung" v={w.armorPen} text={`${Math.round(w.armorPen * 100)} %`} />
          <Stat label="Kontrolle" v={1 - climb(w) / M.climb} text={`${climb(w).toFixed(1)}°`} />
          <Stat label="Magazin" v={w.magSize / M.mag} text={`${w.magSize}/${w.reserve}`} />
          <Stat label="Tempo" v={(w.speedFactor - 0.6) / 0.4} text={`${(MOVEMENT.runSpeed * w.speedFactor).toFixed(1)} m/s`} />
          <div className="bs-kill">
            <span>
              <Sym id="hs" size={16} /> {hitsToKill(w, 'head')}
            </span>
            <span>
              <Sym id="kevlar" size={16} /> {hitsToKill(w, 'chest')}
            </span>
            <small>Treffer bis zum Ausschalten auf 15 m (mit Weste und Helm)</small>
          </div>
          <div className="bs-foot">
            Sicherer Kopfschuss bis {Math.min(99, Math.round(reach(w)))} m · {w.killReward} $ je Abschuss
          </div>
        </>
      )}
    </div>
  );
}

export function BuyMenu({ game }: { game: Game }) {
  const money = useHud(game.hud, (s) => s.money);
  const team = useHud(game.hud, (s) => s.team);
  const you = useHud(game.hud, (s) => s.you);
  const free = useHud(game.hud, (s) => s.mode === 'practice' || s.mode === 'zombie' || s.mode === 'curfew' || s.mode === 'shift' || s.mode === 'deathmatch');
  const bombMode = useHud(game.hud, (s) => s.mode !== 'deathmatch' && s.mode !== 'curfew' && s.mode !== 'shift');
  const buyLeft = useHud(game.hud, (s) => s.round?.buyTimeLeft);
  const canBuy = useHud(game.hud, (s) => s.round?.canBuy);
  const refund = useHud(game.hud, (s) => s.round?.refund)?.join() ?? '';
  const slots = useHud(game.hud, (s) => s.slots);
  const armor = useHud(game.hud, (s) => s.armor);
  const helmet = useHud(game.hud, (s) => s.helmet);
  const kit = useHud(game.hud, (s) => s.defuser);
  const roster = useHud(game.hud, (s) => s.roster);
  const keys = useSettings().keys;
  const [hover, setHover] = useState('');
  const [group, setGroup] = useState(-1);
  useEffect(() => {
    if (canBuy === false) game.closeBuy();
  }, [canBuy, game]);

  const back = refund ? refund.split(',') : [];
  const owned = new Set(slots.map((s) => s.id));
  const side = (team || 1) as 1 | 2;
  const cols: { label: string; items: { id: string; name: string; price: number; ok: boolean }[] }[] = [
    ...GROUPS.map((g) => ({ label: g.name, items: WEAPONS.filter((w) => (g.cats as readonly string[]).includes(w.category) && w.price > 0 && (free || w.teams.includes(side))).map((w) => ({ id: w.id, name: w.name, price: w.price, ok: true })) })),
    {
      label: 'Ausrüstung',
      items: [
        { id: 'kevlar', name: EQUIPMENT.kevlar.name, price: EQUIPMENT.kevlar.price, ok: armor < 100 },
        { id: 'helmet', name: EQUIPMENT.helmet.name, price: armor >= 100 && !helmet ? EQUIPMENT.helmet.price - EQUIPMENT.kevlar.price : EQUIPMENT.helmet.price, ok: !(armor >= 100 && helmet) },
        ...(bombMode && team === 2 ? [{ id: 'defuser', name: EQUIPMENT.defuser.name, price: EQUIPMENT.defuser.price, ok: !kit }] : []),
      ],
    },
  ];

  // Zifferntasten: erst die Spalte, dann der Gegenstand
  const st = useRef({ group, cols, money });
  st.current = { group, cols, money };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === keys.buy) {
        e.preventDefault();
        e.stopPropagation();
        game.closeBuy();
        return;
      }
      if (e.code === 'Backspace' || e.code === 'Digit0') return setGroup(-1);
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (!m) return;
      e.preventDefault();
      e.stopPropagation();
      const n = Number(m[1]) - 1,
        c = st.current;
      if (c.group < 0) {
        if (c.cols[n]) setGroup(n);
        return;
      }
      const it = c.cols[c.group].items[n];
      if (it) {
        setHover(it.id);
        game.buy(it.id);
        // Granaten und Ausrüstung kauft man oft zu mehreren: Spalte offen lassen
        if (c.group < WEAPON_CLASSES.length) setGroup(-1);
      }
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [game, keys.buy]);

  const mates = roster.filter((r) => r.team === team && r.id !== you && r.sq === roster.find((x) => x.id === you)?.sq);
  return (
    <div className={`buy-menu t${side}`} data-testid="buy-menu" onContextMenu={(e) => e.preventDefault()}>
      <div className="buy-head">
        <h2>Kaufmenü</h2>
        <div className="money">{free ? 'Ausrüstung frei' : `$${money}`}</div>
        {buyLeft !== undefined && <div className="muted">Kaufzeit: {Math.ceil(buyLeft)} s</div>}
        <button className="buy-quick" onClick={() => game.quickBuy()} data-testid="buy-quick">
          Schnellkauf (Loadout)
        </button>
        <button className="close" onClick={() => game.closeBuy()}>
          Schließen ({keyLabel(keys.buy)} / Esc)
        </button>
      </div>
      <div className="buy-body">
        <div className="buy-cols">
          {cols.map((c, gi) => (
            <div className={`buy-col ${gi < WEAPON_CLASSES.length ? 'guns' : 'gear'} ${group === gi ? 'sel' : group >= 0 ? 'dim' : ''}`} key={c.label}>
              <h3>
                <kbd>{gi + 1}</kbd> {c.label}
              </h3>
              <div className="buy-items">
                {c.items.map((it, i) => {
                  const def = WEAPON_BY_ID[it.id];
                  const have = def ? owned.has(def.id) : it.id === 'kevlar' ? armor > 0 : it.id === 'helmet' ? helmet : kit;
                  const afford = free || money >= it.price;
                  const can = afford && it.ok;
                  const gun = !!def && def.category !== 'grenade';
                  return (
                    <div key={it.id} className={`buy-card ${can ? '' : 'disabled'} ${have ? 'have' : ''} ${gun ? '' : 'small'}`} onMouseEnter={() => setHover(it.id)}>
                      <button className="buy-item" onClick={() => can && game.buy(it.id)} onFocus={() => setHover(it.id)} data-testid={`buy-${it.id}`}>
                        <span className="bi-pic">{def ? <WeaponIcon id={it.id} h={gun ? 38 : 30} /> : <Sym id={it.id as SymbolId} size={30} />}</span>
                        <span className="bi-name">
                          {group === gi && <kbd>{i + 1}</kbd>} {gun ? it.name : it.name.replace(/granate$/, '')}
                        </span>
                        <span className="bi-price">{free ? 'gratis' : `$${it.price}`}</span>
                      </button>
                      {!free && (back.includes(it.id) || (gun && money >= it.price)) && (
                        <div className="bc-act">
                          {gun && money >= it.price && (
                            <button onClick={() => game.gift(it.id)} title="Für einen Mitspieler kaufen und vor die Füße legen" data-testid={`gift-${it.id}`}>
                              verschenken
                            </button>
                          )}
                          {back.includes(it.id) && (
                            <button className="ref" onClick={() => game.refund(it.id)} title="Unbenutzt zum vollen Preis zurückgeben" data-testid={`refund-${it.id}`}>
                              zurückgeben
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <Details id={hover || slots.find((s) => s.slot === 1)?.id || slots.find((s) => s.slot === 2)?.id || ''} />
      </div>
      {!free && mates.length > 0 && (
        <div className="buy-team" data-testid="buy-team">
          {mates.map((r) => {
            const eq = parseEquipment(r.eq);
            return (
              <div key={r.id} className="bt-row">
                <span className="bt-name">{r.name}</span>
                <span className="bt-money">{r.money >= 0 ? `$${r.money}` : ''}</span>
                <span className="bt-eq">
                  {eq && (
                    <>
                      <WeaponIcon id={eq.primary || eq.pistol} h={15} />
                      {eq.nades.map((k, i) => (
                        <WeaponIcon key={i} id={k} h={15} />
                      ))}
                      {eq.armor > 0 && <Sym id={eq.armor === 2 ? 'helmet' : 'kevlar'} size={15} />}
                      {eq.defuser && <Sym id="defuser" size={15} />}
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="hint">Ziffern: erst Spalte, dann Gegenstand. Unbenutztes lässt sich in der Kaufzeit zum vollen Preis zurückgeben. Granaten: höchstens 4 (2 Blendgranaten, sonst je eine).</p>
    </div>
  );
}
