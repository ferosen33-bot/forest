import { onlineOnly, REWARD_BY_ID, rewardAt, type Career } from '@strike/shared';

/** Ziel und Stand einer Freischaltung (der jeweils weitere der beiden Stände); beim Meisterschliff zählt die gezeigte Waffe */
export function Goal({ id, local, server, weapon }: { id: string; local: Career; server: Career | null; weapon?: string }) {
  const r = REWARD_BY_ID[id];
  if (!r) return null;
  const now = Math.max(rewardAt(r, local, weapon), server ? rewardAt(r, server, weapon) : -1);
  return (
    <small className="goal">
      {r.goal}
      {onlineOnly(r) ? <i>nur im Online-Ranked</i> : r.need > 1 && <i>{`${Math.min(now, r.need)} / ${r.need}`}</i>}
    </small>
  );
}
