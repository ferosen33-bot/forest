import type { CSSProperties, ReactNode } from 'react';
import { RARITY_NAMES, SET_AT, SET_BONUS, SHIFT, TAG_NAMES, TIERS, UPGRADES, FIRST_WIN, levelOf, tierOpen, type UpTag } from '@strike/shared';
import { useBooks } from '../books';
import { fmtTime } from './common';
import { LevelBar } from './night';
import { tagColor, UpgradeIcon } from './upgradeIcon';
import { TokenIcon } from './vault/Vault';

/** LETZTE SCHICHT zwischen den Läufen: Schichtstufe, Ruf, Sammlung; das Buch des Kontos oder dieses Geräts (../books.ts) */

/** Stufenwahl: Jede gewonnene Schicht öffnet die nächste. Mit anderen (`room`) wählt nur einer für alle */
export function TierPick({ room }: { room?: { tier: number; pick?: (t: number) => void } }) {
  const books = useBooks(),
    b = books.shift,
    tier = room?.tier ?? b.tier,
    pick = room ? room.pick : books.setTier;
  return (
    <div className="sb-tiers" role="radiogroup" aria-label="Schichtstufe">
      {TIERS.map((t, i) => {
        const open = tierOpen(b, i),
          won = b.wins[i] > 0;
        return (
          <button key={t.name} role="radio" aria-checked={tier === i} disabled={!open || !pick} className={`${tier === i ? 'on' : ''} ${won ? 'won' : ''}`} onClick={() => pick?.(i)} data-testid={`shift-tier-${i}`}>
            <b>{t.name}</b>
            <span>{!open ? `Gewinne „${TIERS[i - 1].name}“` : i === 0 ? 'Zum Einsteigen' : `Gegner ${Math.round((t.hp - 1) * 100)} % zäher, Ruf ×${String(t.fame).replace('.', ',')}`}</span>
            <em>
              {won ? (
                `Gerettet in ${fmtTime(b.fast[i])}`
              ) : open && b.best[i] ? (
                `Bisher Welle ${b.best[i]} von ${SHIFT.waves}`
              ) : (
                <>
                  Erster Sieg: <TokenIcon size={14} /> {FIRST_WIN[i]}
                </>
              )}
            </em>
          </button>
        );
      })}
    </div>
  );
}

/** Alle Verbesserungen nach Sorte; was man schon einmal hatte, ist aufgedeckt */
export function UpgradeBook({ fresh = [] }: { fresh?: readonly string[] }) {
  const { seen } = useBooks().shift;
  return (
    <div className="sb-book" data-testid="shift-book">
      {(Object.keys(TAG_NAMES) as UpTag[]).map((t) => {
        const list = UPGRADES.filter((u) => u.tag === t);
        return (
          <section key={t} style={{ ['--u' as string]: tagColor(t) } as CSSProperties}>
            <h4>
              {TAG_NAMES[t]}
              <span>
                {list.filter((u) => seen.includes(u.id)).length}/{list.length}
              </span>
            </h4>
            <p>
              Ab {SET_AT} Stufen: {SET_BONUS[t]}
            </p>
            <div>
              {list.map((u) => {
                const has = seen.includes(u.id);
                return (
                  <figure key={u.id} className={`r${u.rarity} ${has ? 'has' : ''} ${fresh.includes(u.id) ? 'fresh' : ''}`} title={has ? `${u.name} (${RARITY_NAMES[u.rarity]}): ${u.text(1)}` : `${RARITY_NAMES[u.rarity]}, noch nicht entdeckt`}>
                    <UpgradeIcon id={u.id} size={26} />
                    <figcaption>{has ? u.name : '?'}</figcaption>
                  </figure>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function ShiftRules() {
  const steps = [
    ['Zehn Wellen', 'Sie klettern über die Reling und das Meer steigt. Hinter jeder Welle wählst du eine Verbesserung. Drei Stufen derselben Sorte ergeben einen Satz.'],
    ['Ruhige See oder Sturm', 'Vor den meisten Wellen stimmt ihr ab. Ein Sturm macht die Welle gefährlicher und bringt vier bessere Karten und mehr Geld.'],
    ['Einsätze', `Mitten in der Welle ruft die Insel um Hilfe: Lauf hin und halte E. Das hilft sofort und bringt eine Karte mehr.`],
    ['Wer fällt, liegt erst einmal', `Kollegen können ${SHIFT.revive.bleed} Sekunden lang aufhelfen (E halten). Liegen alle vier, ist die Schicht vorbei.`],
    ['Boss in Welle 5 und 10', 'Der Vorarbeiter stürmt los und schlägt auf das Deck. Am Ende greifen Fangarme aus der Tiefe nach der Insel.'],
    ['Rettung', `Danach habt ihr ${SHIFT.evac} Sekunden bis zum Hubschrauberdeck.`],
  ];
  return (
    <ol className="curfew-steps sb-rules" data-testid="shift-rules">
      {steps.map(([a, b]) => (
        <li key={a}>
          <b>{a}</b>
          <span>{b}</span>
        </li>
      ))}
    </ol>
  );
}

/** Vor der Schicht: Stufe, Start (`children`), Ruf, Sammlung */
export function ShiftBoard({ children }: { children?: ReactNode }) {
  const { shift: b, night } = useBooks(),
    { fame } = night;
  return (
    <div className="sb" data-testid="shift-board" data-tier={b.tier}>
      <TierPick />
      {children}
      <LevelBar l={levelOf(fame)} />
      <details className="nb-rules" open={!b.runs}>
        <summary>So läuft eine Schicht ab</summary>
        <ShiftRules />
      </details>
      <details className="nb-rules">
        <summary>
          Verbesserungen: {b.seen.length} von {UPGRADES.length} entdeckt
        </summary>
        <UpgradeBook />
      </details>
      {b.runs > 0 && (
        <p className="muted">
          {b.runs} {b.runs === 1 ? 'Schicht' : 'Schichten'} · {b.wins.reduce((s, n) => s + n, 0)}-mal gerettet · {b.kills.toLocaleString('de-DE')} Gegner ausgeschaltet
        </p>
      )}
    </div>
  );
}
