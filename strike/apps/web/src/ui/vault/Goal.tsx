import { onlineOnly, REWARD_BY_ID, type Career } from '@strike/shared';

/** Ziel und Stand einer Freischaltung (der jeweils weitere der beiden Stände) */
export function Goal({ id, local, server }: { id: string; local: Career; server: Career | null }) {
  const r = REWARD_BY_ID[id];
  if (!r) return null;
  const now = Math.max(local[r.stat], server?.[r.stat] ?? -1);
  return (
    <small className="goal">
      {r.goal}
      {onlineOnly(r) ? <i>nur im Online-Ranked</i> : <i>{`${Math.min(now, r.need)} / ${r.need}`}</i>}
    </small>
  );
}
