import { useEffect } from 'react';
import { EQUIPMENT, WEAPONS, type WeaponCategory } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';

const GROUPS: { label: string; cats: WeaponCategory[] }[] = [
  { label: 'Pistolen', cats: ['pistol'] },
  { label: 'MPs & Schrotflinten', cats: ['smg', 'shotgun'] },
  { label: 'Gewehre', cats: ['rifle', 'dmr', 'sniper'] },
  { label: 'Granaten', cats: ['grenade'] },
];

export function BuyMenu({ game }: { game: Game }) {
  const money = useHud(game.hud, (s) => s.money);
  const team = useHud(game.hud, (s) => s.team);
  const free = useHud(game.hud, (s) => s.mode === 'practice' || s.mode === 'zombie' || s.mode === 'deathmatch');
  const bombMode = useHud(game.hud, (s) => s.mode !== 'deathmatch');
  const buyLeft = useHud(game.hud, (s) => s.round?.buyTimeLeft);
  const canBuy = useHud(game.hud, (s) => s.round?.canBuy);
  useEffect(() => {
    if (canBuy === false) game.closeBuy();
  }, [canBuy, game]);
  let n = 0;
  const hotkeys = new Map<string, string>();
  const item = (id: string, name: string, price: number, ok: boolean, blurb?: string) => {
    const key = ++n <= 9 ? String(n) : '';
    if (key) hotkeys.set(key, id);
    const afford = free || money >= price;
    return (
      <button key={id} className={`buy-item ${afford && ok ? '' : 'disabled'}`} disabled={!ok} title={blurb} onClick={() => afford && game.buy(id)} data-testid={`buy-${id}`}>
        <span className="bi-name">{name}</span>
        <span className="bi-price">{free ? 'gratis' : `$${price}`}</span>
      </button>
    );
  };
  return (
    <div className="buy-menu" data-testid="buy-menu" onContextMenu={(e) => e.preventDefault()}>
      <div className="buy-head">
        <h2>Kaufmenü</h2>
        <div className="money">{free ? 'Ausrüstung frei' : `$${money}`}</div>
        {buyLeft !== undefined && <div className="muted">Kaufzeit: {Math.ceil(buyLeft)} s</div>}
        <button className="close" onClick={() => game.closeBuy()}>
          Schließen (B / Esc)
        </button>
      </div>
      <div className="buy-cols">
        {GROUPS.map((g) => (
          <div className="buy-col" key={g.label}>
            <h3>{g.label}</h3>
            {WEAPONS.filter((w) => g.cats.includes(w.category) && w.price > 0).map((w) => item(w.id, w.name, w.price, free || w.teams.includes((team || 1) as 1 | 2), w.blurb))}
          </div>
        ))}
        <div className="buy-col">
          <h3>Ausrüstung</h3>
          {item('kevlar', EQUIPMENT.kevlar.name, EQUIPMENT.kevlar.price, true)}
          {item('helmet', EQUIPMENT.helmet.name, EQUIPMENT.helmet.price, true)}
          {bombMode && team === 2 && item('defuser', EQUIPMENT.defuser.name, EQUIPMENT.defuser.price, true)}
          <button className="buy-item quick" onClick={() => game.quickBuy()}>
            <span className="bi-name">Schnellkauf (Loadout)</span>
          </button>
        </div>
      </div>
      <p className="hint">Waffen sind teamspezifisch. Graue Einträge: nicht genug Geld. Granatenlimit: 4 (max. 2 Blendgranaten, sonst je eine).</p>
    </div>
  );
}
