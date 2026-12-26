import { getMap, MODE_NAMES, type ModeId } from '@strike/shared';
import { Store } from './store';

/** Was gerade gespielt wird, für die Freundesliste von Steam; '' = in der Basis oder in keinem Spiel */
class Place extends Store<{ match: string }> {
  constructor() {
    super({ match: '' });
  }
  play(mode: ModeId, mapId: string) {
    this.set({ match: mode === 'hub' ? '' : `${MODE_NAMES[mode]} · ${getMap(mapId).name}` });
  }
  stop() {
    this.set({ match: '' });
  }
}
export const place = new Place();
