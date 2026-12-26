import { desktop } from './desktop';

/**
 * Offline-Build (`npm run build:offline`): reine Browser-Version ohne Gameserver.
 * Online-Modi, Konten und Ranglisten werden ausgeblendet statt als nicht funktionierende Knöpfe gezeigt.
 * Dasselbe gilt für das eigene Programm, solange dort kein Server eingetragen ist (desktop/strike.json).
 */
export const OFFLINE_ONLY = import.meta.env.VITE_OFFLINE_ONLY === '1' || (!!desktop && !desktop.server);
