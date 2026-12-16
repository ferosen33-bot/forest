/**
 * Offline-Build (`npm run build:offline`): reine Browser-Version ohne Gameserver.
 * Online-Modi, Konten und Ranglisten werden ausgeblendet statt als nicht funktionierende Knöpfe gezeigt.
 */
export const OFFLINE_ONLY = import.meta.env.VITE_OFFLINE_ONLY === '1';
