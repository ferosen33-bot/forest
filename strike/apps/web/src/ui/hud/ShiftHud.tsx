import { useEffect, useRef, type CSSProperties } from 'react';
import { isBoss, RARITY_NAMES, SET_AT, SET_BONUS, SHIFT, STORMS, TAG_NAMES, TASK_GAIN, TIERS, UPGRADES, UPGRADE_BY_ID, UPGRADE_INDEX, tagLevel, type ShiftInfo, type UpTag } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel, useSettings } from '../../settings';
import { fmtTime } from '../common';
import { tagColor, UpgradeChip, UpgradeIcon } from '../upgradeIcon';
import { waiting } from './Hud';

/** LETZTE SCHICHT: Anzeige im Spiel. Alle Zahlen kommen aus `round.sf` (ShiftInfo). */

const useShift = (game: Game) => useHud(game.hud, (s) => s.round?.sf);
/** eigene Verbesserungen als Nachschlagetabelle */
const owned = (sf: Pick<ShiftInfo, 'up'>) => Object.fromEntries(sf.up.map(([i, n]) => [UPGRADES[i].id, n]));

/** Welle, Restzeit oder Gegner, Boss, Sturm */
export function ShiftBar({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.round);
  const sea = useHud(game.hud, (s) => s.sea);
  const sf = r?.sf;
  if (!r || !sf) return null;
  const timed = sf.st === 'prep' || sf.st === 'rest' || sf.st === 'evac';
  const storm = sf.storm && STORMS[sf.storm];
  return (
    <div className="roundbar sh-bar" data-testid="shift-bar" data-st={sf.st} data-wave={sf.wave}>
      <div className="sh-side">
        <b>{sf.st === 'evac' ? 'Rettung' : `Welle ${Math.max(1, sf.st === 'rest' ? sf.wave + 1 : sf.wave)}`}</b>
        <span>{sf.st === 'evac' ? 'Aufs Hubschrauberdeck' : `von ${SHIFT.waves}`}</span>
      </div>
      <div className={`timer ${sf.st === 'evac' ? 'cf-hot' : ''}`}>
        {timed ? fmtTime(r.timeLeft) : sf.st === 'end' ? '–' : sf.left}
        <div className="phase">{r.wait ? waiting(r.wait) : { prep: 'Vorbereiten', rest: 'Pause', wave: 'Gegner übrig', boss: 'Boss', evac: 'bis zum Abflug', end: 'Ende' }[sf.st]}</div>
      </div>
      <div className="sh-side">
        <b>{TIERS[sf.tier].name}</b>
        <span className={sea !== null && sea > -5.4 ? 'sh-sea high' : 'sh-sea'}>{sea === null ? 'Schichtstufe' : sea >= 0 ? 'Meer auf dem Hauptdeck' : `Meer ${(-sea).toFixed(1).replace('.', ',')} m unter Deck`}</span>
      </div>
      <div className="objective sh-goal">
        <div className="sh-steps" aria-hidden>
          {Array.from({ length: SHIFT.waves }, (_, i) => {
            const w = i + 1,
              done = w < sf.wave || (w === sf.wave && (sf.st === 'rest' || sf.st === 'evac'));
            return <i key={i} className={`${isBoss(w) ? 'boss' : ''} ${done ? 'done' : w === sf.wave ? 'on' : ''}`} />;
          })}
        </div>
        {sf.boss && (
          <div className="sh-boss" data-testid="shift-boss" data-hp={sf.boss.hp}>
            <b>{sf.boss.n}</b>
            <span>
              <i style={{ transform: `scaleX(${sf.boss.hp})` }} />
              <u style={{ transform: `scaleX(${sf.boss.hp})` }} />
            </span>
          </div>
        )}
        {storm && (sf.st === 'wave' || sf.st === 'boss') && (
          <div className="sh-storm" data-testid="shift-storm">
            Sturm: <b>{storm.name}</b> {storm.text}
          </div>
        )}
        {sf.fence !== undefined && <div className="sh-fence">Reling unter Strom: {sf.fence} s</div>}
      </div>
    </div>
  );
}

function Card({ game, id, k, n, own }: { game: Game; id: string; k: number; n: number; own: Record<string, number> }) {
  const u = UPGRADE_BY_ID[id],
    set = tagLevel(own, u.tag) + 1;
  return (
    <button
      className={`sh-card r${u.rarity}`}
      style={{ ['--u' as string]: tagColor(u.tag), ['--n' as string]: k } as CSSProperties}
      onClick={() => game.shiftPick(k)}
      data-testid={`shift-card-${k}`}
      data-up={id}
    >
      <kbd>{k + 1}</kbd>
      <small>{RARITY_NAMES[u.rarity]}</small>
      <UpgradeIcon id={id} size={58} />
      <b>{u.name}</b>
      <span>{u.text(Math.min(u.max, n + 1))}</span>
      <em>
        {u.max > 1 && (
          <i className="lvl">
            {Array.from({ length: u.max }, (_, q) => (
              <u key={q} className={q < n ? 'on' : q === n ? 'next' : ''} />
            ))}
          </i>
        )}
        <i className={`set ${set >= SET_AT ? 'full' : ''}`}>
          {TAG_NAMES[u.tag]} {Math.min(set, SET_AT)}/{SET_AT}
        </i>
      </em>
      <q>{set >= SET_AT ? SET_BONUS[u.tag] : `Ab ${SET_AT}: ${SET_BONUS[u.tag]}`}</q>
    </button>
  );
}

/** Pause: erst die Verbesserung, dann ruhige See oder Sturm, dann bereit */
export function ShiftChoice({ game }: { game: Game }) {
  const sf = useShift(game);
  const buy = useHud(game.hud, (s) => s.buyOpen);
  const alive = useHud(game.hud, (s) => s.alive);
  const replay = useHud(game.hud, (s) => s.replay);
  const keys = useSettings().keys;
  // In einer Aufzeichnung gibt es nichts zu wählen
  if (!sf || buy || replay || (sf.st !== 'rest' && sf.st !== 'prep')) return null;
  const { offer, vote, ready } = sf;
  const own = owned(sf);
  const open = !!offer && offer.i < 0,
    ask = !open && !!vote && vote.mine < 0;
  return (
    <div className="sh-choice" data-testid="shift-choice" data-step={open ? 'pick' : ask ? 'vote' : 'ready'}>
      {open && (
        <>
          <h3>{sf.wave ? `Welle ${sf.wave} geschafft` : 'Vor der ersten Welle'} – wähle eine Verbesserung</h3>
          <div className="sh-cards" key={`${sf.wave}`}>
            {offer.c.map((id, k) => (
              <Card key={id} game={game} id={id} k={k} n={own[id] ?? 0} own={own} />
            ))}
          </div>
        </>
      )}
      {ask && (
        <>
          <h3>Wie soll Welle {sf.wave + 1} werden?</h3>
          <div className="sh-votes">
            <button onClick={() => game.shiftVote(0)} data-testid="shift-calm">
              <kbd>1</kbd>
              <b>Ruhige See</b>
              <span>Eine normale Welle, danach drei Karten zur Wahl.</span>
            </button>
            <button className="danger" onClick={() => game.shiftVote(1)} data-testid="shift-danger">
              <kbd>2</kbd>
              <b>Sturm: {STORMS[vote.s].name}</b>
              <span>{STORMS[vote.s].text}. Dafür vier bessere Karten und {SHIFT.money.danger} mehr Geld.</span>
            </button>
          </div>
        </>
      )}
      {!open && !ask && ready && (
        <div className="sh-ready" data-testid="shift-ready" data-on={ready[2]}>
          {vote && (
            <span className={vote.mine ? 'danger' : ''}>
              {vote.mine ? `Sturm: ${STORMS[vote.s].name}` : 'Ruhige See'}
              {vote.n[0] + vote.n[1] > 1 && ` (${vote.n[vote.mine as 0 | 1]} von ${vote.n[0] + vote.n[1]})`}
            </span>
          )}
          {!vote && sf.st === 'rest' && isBoss(sf.wave + 1) && <span className="danger">Als Nächstes kommt ein Boss</span>}
          {ready[2] ? (
            <b>Bereit{ready[1] > 1 ? ` · ${ready[0]} von ${ready[1]}` : ', gleich geht es weiter'}</b>
          ) : (
            <b>
              <kbd>{keyLabel(keys.voteYes)}</kbd> Welle früher starten
            </b>
          )}
          {alive && !ready[2] && (
            <b>
              <kbd>{keyLabel(keys.buy)}</kbd> Kaufen
            </b>
          )}
        </div>
      )}
    </div>
  );
}

/** Mannschaft unter der Karte: Leben, wer liegt und wie lange noch */
export function ShiftCrew({ game }: { game: Game }) {
  const sf = useShift(game);
  const roster = useHud(game.hud, (s) => s.roster);
  const vit = useHud(game.hud, (s) => s.vit);
  const you = useHud(game.hud, (s) => s.you);
  if (!sf) return null;
  return (
    <ul className="sh-crew" data-testid="shift-crew">
      {sf.crew
        .filter(([id]) => id !== you)
        .map(([id, state, rest]) => {
          const hp = Math.min(100, vit[id] ?? 0);
          return (
            <li key={id} className={state ? (state === 1 ? 'down' : 'out') : hp < 35 ? 'low' : ''} data-state={state}>
              <span>{roster.find((p) => p.id === id)?.name ?? ''}</span>
              <b>{state === 1 ? `liegt · ${rest} s` : state === 2 ? 'raus bis zur Pause' : hp}</b>
              <i style={{ transform: `scaleX(${state ? (state === 1 ? rest / SHIFT.revive.bleed : 0) : hp / 100})` }} />
            </li>
          );
        })}
    </ul>
  );
}

/** Eigene Sammlung unten in der Mitte; volle Sätze leuchten */
export function ShiftUps({ game }: { game: Game }) {
  const sf = useShift(game);
  const buy = useHud(game.hud, (s) => s.buyOpen);
  if (!sf?.up.length || buy) return null;
  const own = owned(sf),
    tags = [...new Set(sf.up.map(([i]) => UPGRADES[i].tag))].sort((a, b) => tagLevel(own, b) - tagLevel(own, a)) as UpTag[];
  return (
    <div className="sh-ups" data-testid="shift-ups" data-count={sf.up.length}>
      {tags.map((t) => {
        const n = tagLevel(own, t);
        return (
          <span key={t} className={n >= SET_AT ? 'full' : ''} style={{ ['--u' as string]: tagColor(t) }} title={n >= SET_AT ? `Satz ${TAG_NAMES[t]}: ${SET_BONUS[t]}` : `${TAG_NAMES[t]} ${n}/${SET_AT}`}>
            {sf.up
              .filter(([i]) => UPGRADES[i].tag === t)
              .map(([i, k]) => (
                <UpgradeChip key={`${i}:${k}`} i={i} n={k} size={22} />
              ))}
          </span>
        );
      })}
    </div>
  );
}

const R = 22,
  LEN = 2 * Math.PI * R;
/** Handgriff mit Fortschritt; am Boden: wer kommt und wie lange noch */
export function ShiftCenter({ game }: { game: Game }) {
  const sf = useShift(game);
  const you = useHud(game.hud, (s) => s.you);
  const roster = useHud(game.hud, (s) => s.roster);
  if (!sf || sf.st === 'end') return null;
  const me = sf.crew.find((c) => c[0] === you);
  if (me && me[1] === 1)
    return (
      <div className="cf-back sh-down" data-testid="shift-down">
        <b>Du liegst am Boden</b>
        <span>{me[2] <= 2 && sf.up.some(([i]) => i === UPGRADE_INDEX.again) ? 'Zweite Luft: Gleich stehst du wieder' : `Halte durch: Noch ${me[2]} s kann dir jemand aufhelfen`}</span>
        <i style={{ transform: `scaleX(${me[2] / SHIFT.revive.bleed})` }} />
      </div>
    );
  if (me && me[1] === 2)
    return (
      <div className="cf-back sh-down" data-testid="shift-out">
        <b>Du bist raus</b>
        <span>Nach dieser Welle stehst du wieder auf</span>
      </div>
    );
  if (!sf.act) return null;
  const [kind, at, id] = sf.act,
    who = kind === 1 ? roster.find((p) => p.id === id)?.name : undefined;
  return (
    <div className={`cf-use ${kind === 1 ? 'k3' : ''}`} data-testid="shift-act">
      <svg viewBox="0 0 54 54" width="54" height="54">
        <circle cx="27" cy="27" r={R} className="bg" />
        <circle cx="27" cy="27" r={R} className="fg" strokeDasharray={`${at * LEN} ${LEN}`} transform="rotate(-90 27 27)" />
        <text x="27" y="32" textAnchor="middle">
          {Math.round(at * 100)}
        </text>
      </svg>
      <div>
        <b>{kind === 1 ? `Hilft auf${who ? `: ${who}` : ''}` : (game.rig?.tasks[sf.task?.[0] ?? 0]?.name ?? 'Einsatz')}</b>
        <span>{kind === 1 ? 'Du nimmst dabei nur halben Schaden' : sf.task ? TASK_GAIN[sf.task[0]] : ''}</span>
      </div>
    </div>
  );
}
/** Laufender Einsatz als Zeile unter der Mannschaft */
export function ShiftTask({ game }: { game: Game }) {
  const sf = useShift(game);
  if (!sf?.task) return null;
  const [i, rest] = sf.task;
  return (
    <div className="sh-task" data-testid="shift-task">
      <b>{game.rig?.tasks[i].name}</b>
      <span>{TASK_GAIN[i]}. Dazu eine Karte mehr zur Wahl.</span>
      <i style={{ transform: `scaleX(${Math.min(1, rest / SHIFT.task.limit)})` }} />
    </div>
  );
}

/** Zeichen im Raum: wer liegt, der Einsatz, das Hubschrauberdeck, bei Bedarf der nächste Schrank */
export function ShiftMarks({ game }: { game: Game }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = box.current!;
    const els = Array.from({ length: 7 }, () => {
      const el = document.createElement('div');
      el.className = 'sh-mark';
      el.innerHTML = '<i></i><b></b><span></span>';
      el.style.display = 'none';
      return root.appendChild(el);
    });
    let raf = 0,
      used = 0;
    const mark = (kind: string, name: string, x: number, y: number, z: number, note: string, near: number, ring = true) => {
      const el = els[used];
      if (!el) return;
      const p = game.screenPoint(x, y, z, 48);
      if (p.dist < near || (p.edge && !ring)) return;
      used++;
      if (p.edge) {
        const w = root.parentElement!.clientWidth,
          h = root.parentElement!.clientHeight,
          a = Math.atan2(p.y - h / 2, p.x - w / 2);
        p.x = w / 2 + Math.cos(a) * h * 0.36;
        p.y = h / 2 + Math.sin(a) * h * 0.3;
      }
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%)`;
      if (el.dataset.k !== kind) el.dataset.k = kind;
      const set = (i: number, s: string) => void (el.children[i].textContent !== s && (el.children[i].textContent = s));
      set(1, name);
      set(2, `${Math.round(p.dist)} m${note}`);
    };
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const s = game.hud.get(),
        sf = s.round?.sf,
        rig = game.rig;
      used = 0;
      if (sf && rig && !s.buyOpen && !s.result) {
        for (const [id, st, rest, x, y, z] of sf.crew) if (st === 1 && id !== s.you) mark('down', game.playerName(id), x, y + 0.9, z, ` · ${rest} s`, 1.6);
        if (sf.task && s.alive) {
          const t = rig.tasks[sf.task[0]];
          mark('task', t.name, t.pos.x, t.pos.y + 1.6, t.pos.z, ` · ${sf.task[1]} s`, 2.4);
        }
        if (sf.st === 'evac' && s.alive) mark('heli', 'HUBSCHRAUBER', rig.pad.pos.x, rig.pad.pos.y + 1.8, rig.pad.pos.z, '', rig.pad.r);
        if (s.alive && sf.st !== 'evac' && sf.st !== 'end') {
          // Wer kaum Leben oder Munition hat, sieht den nächsten passenden Schrank
          const want: ('ammo' | 'med')[] = [];
          if (s.hp < 45) want.push('med');
          if (s.reserve <= 12 && s.weaponId && s.slots.some((q) => q.active && (q.slot === 1 || q.slot === 2))) want.push('ammo');
          for (const kind of want) {
            let best = -1,
              bd = 60;
            rig.lockers.forEach((l, i) => {
              if (l.kind !== kind || sf.used & (1 << i)) return;
              const d = Math.hypot(l.pos.x - game.eye.x, (l.pos.y + 1.6 - game.eye.y) * 3, l.pos.z - game.eye.z);
              if (d < bd) (bd = d), (best = i);
            });
            if (best >= 0) mark(kind, kind === 'med' ? 'Verbandschrank' : 'Munition', rig.lockers[best].pos.x, rig.lockers[best].pos.y + 1.5, rig.lockers[best].pos.z, '', 2);
          }
        }
      }
      for (let i = used; i < els.length; i++) els[i].style.display = 'none';
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      root.replaceChildren();
    };
  }, [game]);
  return <div className="cf-marks sh-marks" ref={box} />;
}
