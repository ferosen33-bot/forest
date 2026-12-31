import { GUN_STAGES, gunStage, itemOf, loreOf, RARITY_BY_ID, SKIN_BY_ID, teller, WEAPON_BY_ID } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { useFile } from '../../dossier';

/** Neben der Waffe beim Ansehen: Lackierung, wer sie wie erzählt, und wie gut man die Waffe schon kennt */
export function LookCard({ game }: { game: Game }) {
  const look = useHud(game.hud, (s) => s.look);
  const { file } = useFile();
  const def = look && WEAPON_BY_ID[look.weapon];
  if (!look || !def) return null;
  const skin = look.skin ? SKIN_BY_ID[look.skin] : undefined,
    item = itemOf(look.skin),
    rare = item && RARITY_BY_ID[item.rarity],
    lore = loreOf(look.skin),
    by = lore && teller(lore.who),
    kills = file.guns[def.id] ?? 0,
    stage = gunStage(kills),
    next = GUN_STAGES[stage],
    from = stage ? GUN_STAGES[stage - 1].need : 0,
    counts = def.category !== 'grenade';
  return (
    <aside className="lookcard" data-testid="look-card" key={def.id} style={{ ['--rc' as string]: rare?.color ?? 'var(--accent)' }}>
      <header>
        <small>{def.name}</small>
        <h3>{skin?.name ?? 'Werkszustand'}</h3>
        <i>{rare ? rare.name : skin ? 'Freigespielt' : 'Ohne Lack, ohne Geschichte. Noch.'}</i>
      </header>
      {lore && by && (
        <blockquote style={{ ['--pc' as string]: by.color }}>
          „{lore.text}“<cite>{by.name}</cite>
        </blockquote>
      )}
      {counts && (
        <footer>
          <span>
            {stage ? GUN_STAGES[stage - 1].name : 'Neu'} <b>{kills.toLocaleString('de-DE')}</b> Abschüsse
          </span>
          <div className="lookbar">
            <i style={{ width: `${next ? Math.min(100, ((kills - from) / (next.need - from)) * 100) : 100}%` }} />
          </div>
        </footer>
      )}
    </aside>
  );
}
