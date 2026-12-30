import type { MapDef } from '../world/types';
import { buildBlacktide } from './blacktide';
import { buildDustfront } from './dustfront';
import { buildHub } from './hub';
import { buildTraining } from './training';
import { buildIronworks } from './ironworks';
import { buildNeonDistrict } from './neon';
import { buildFrostline } from './frostline';
import { buildTerrarium } from './terrarium';
import { buildZeOutbreak } from './ze_outbreak';
import { buildZeLastTrain } from './ze_lasttrain';
import { buildZeWhiteout } from './ze_whiteout';

export interface MapInfo {
  id: string;
  name: string;
  subtitle: string;
  mode: MapDef['mode'];
  build: () => MapDef;
}

export const MAPS: MapInfo[] = [
  { id: 'dustfront', name: 'DUSTFRONT', subtitle: 'Moderne Wüstenstadt', mode: 'bomb', build: buildDustfront },
  { id: 'ironworks', name: 'IRONWORKS', subtitle: 'Industrie- und Hafenareal', mode: 'bomb', build: buildIronworks },
  { id: 'neon', name: 'NEON DISTRICT', subtitle: 'Großstadt bei Nacht', mode: 'bomb', build: buildNeonDistrict },
  { id: 'frostline', name: 'FROSTLINE', subtitle: 'Arktische Forschungsanlage', mode: 'bomb', build: buildFrostline },
  { id: 'terrarium', name: 'TERRARIUM', subtitle: 'Regenwald unter Glas', mode: 'bomb', build: buildTerrarium },
  { id: 'ze_outbreak', name: 'ZE OUTBREAK', subtitle: 'Flucht durch die Quarantänezone', mode: 'zombie', build: buildZeOutbreak },
  { id: 'ze_lasttrain', name: 'ZE LAST TRAIN', subtitle: 'Der letzte Zug aus der Industriestadt', mode: 'zombie', build: buildZeLastTrain },
  { id: 'ze_whiteout', name: 'ZE WHITEOUT', subtitle: 'Schneesturm über der Polarstation', mode: 'zombie', build: buildZeWhiteout },
  { id: 'blacktide', name: 'BLACKTIDE', subtitle: 'Bohrinsel im Sturm', mode: 'shift', build: buildBlacktide },
  { id: 'training', name: 'PROVING GROUNDS', subtitle: 'Trainingsarena', mode: 'training', build: buildTraining },
];

/** Die begehbare Basis steht in keiner Kartenauswahl */
export const HUB_MAP: MapInfo = { id: 'hub', name: 'SIGNAL BAY', subtitle: 'Deine Basis', mode: 'hub', build: buildHub };

export const BOMB_MAPS = MAPS.filter((m) => m.mode === 'bomb').map((m) => m.id);
export const ZOMBIE_MAPS = MAPS.filter((m) => m.mode === 'zombie').map((m) => m.id);
/** Karten, auf denen LETZTE SCHICHT läuft */
export const SHIFT_MAPS = MAPS.filter((m) => m.mode === 'shift').map((m) => m.id);

const cache = new Map<string, MapDef>();
export function getMap(id: string): MapDef {
  let m = cache.get(id);
  if (!m) {
    const info = id === HUB_MAP.id ? HUB_MAP : MAPS.find((x) => x.id === id);
    if (!info) throw new Error(`Unbekannte Map: ${id}`);
    m = info.build();
    cache.set(id, m);
  }
  return m;
}
export const isMapId = (id: unknown): id is string => typeof id === 'string' && MAPS.some((m) => m.id === id);
