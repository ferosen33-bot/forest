import { getMap } from '@strike/shared';
import { settings } from '../settings';
import { preloadFpHands } from './render/fphands';
import { prefetchGi } from './render/gi/volume';
import { preloadProps, propsFor } from './render/props';
import { preloadCharacters, TEAM_FIGURES, ZOMBIE_FIGURES } from './render/rig';
import { prefetchSurfaces } from './render/textures';
import { preloadWeaponModels } from './render/weaponModels';

const begun = new Set<string>();

/**
 * Lädt im Menü schon, was die gewählte Map braucht. Alles landet in denselben Zwischenspeichern, aus denen sich das Spiel
 * beim Start bedient; was noch unterwegs ist, wartet der Ladebildschirm ab.
 */
export async function prefetchMap(id: string) {
  if (begun.has(id)) return;
  begun.add(id);
  const map = getMap(id), pause = () => new Promise((r) => setTimeout(r, 60));
  prefetchGi(map);
  prefetchSurfaces(map, settings.get().effects === 'high' ? 'high' : 'low');
  void preloadWeaponModels();
  await preloadProps(propsFor(map));
  await preloadFpHands();
  // einzeln: das Aufbereiten einer Figur hält die Seite kurz an
  for (const f of map.mode === 'zombie' ? ZOMBIE_FIGURES : TEAM_FIGURES) {
    await pause();
    await preloadCharacters([f]);
  }
}
