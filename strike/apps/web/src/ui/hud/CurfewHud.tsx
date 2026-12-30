import { useEffect, useRef } from 'react';
import { BOXES, CURFEW, NIGHTS, NIGHT_EYE, RARITIES, SQUADS, TOOLS, TREASURE, bestTier, jobGoal, jobText, lootColor, worth, type CurfewResult, type RosterEntry } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel, useSettings } from '../../settings';
import { fmtTime } from '../common';
import { LootPic, LootTile, ToolIcon } from '../loot';
import { useTicker, waiting } from './Hud';

const STAGES = ['Ausrüsten', 'Einstieg', 'Stromausfall', 'Letzter Zug', 'Abfahrt'];

/** Trupps, Abschnitt, Restzeit und was gerade zählt */
export function CurfewBar({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.round);
  const roster = useHud(game.hud, (s) => s.roster);
  const vit = useHud(game.hud, (s) => s.vit);
  const you = useHud(game.hud, (s) => s.you);
  const cf = r?.cf;
  if (!r || !cf) return null;
  const squads = SQUADS.map((q, i) => ({ ...q, i, rows: roster.filter((p) => p.sq === i).sort((a, b) => a.id - b.id) }));
  const mine = roster.find((p) => p.id === you)?.sq;
  // eigener Trupp ganz links, damit man ihn nicht suchen muss
  if (mine !== undefined) squads.sort((a, b) => +(b.i === mine) - +(a.i === mine) || a.i - b.i);
  const block = (q: (typeof squads)[number]) => (
    <div key={q.i} className={`cf-squad ${q.i === mine ? 'mine' : ''}`} style={{ ['--c' as string]: q.color }} title={`Trupp ${q.name}`}>
      <span className="cf-pips">
        {q.rows.map((p) => {
          const dead = (vit[p.id] ?? 1) <= 0;
          return (
            <i key={p.id} className={`${p.team === 2 ? 'inf' : ''} ${dead ? 'dead' : ''} ${p.id === you ? 'me' : ''}`} title={`${p.name}${p.bot ? ' (Bot)' : ''}: ${dead ? 'ausgeschaltet' : p.team === 2 ? 'infiziert' : 'Mensch'}`}>
              {q.i === mine && p.team === 1 && !dead && <u style={{ height: `${Math.min(100, vit[p.id] ?? 100)}%` }} />}
            </i>
          );
        })}
      </span>
      <b>{q.name}</b>
    </div>
  );
  return (
    <div className="roundbar cf-bar" data-testid="curfew-bar">
      <div className="cf-squads">{squads.slice(0, 2).map(block)}</div>
      <div className={`timer ${cf.st === 2 || cf.st === 3 ? 'cf-hot' : ''}`}>
        {cf.st >= 4 ? '0:00' : fmtTime(r.timeLeft)}
        <div className="phase" data-testid="curfew-stage">
          {r.wait ? waiting(r.wait) : (STAGES[cf.st] ?? 'Ergebnis')}
        </div>
      </div>
      <div className="cf-squads">{squads.slice(2).map(block)}</div>
      <div className="objective cf-goal">
        <div>{r.objective?.label}</div>
        <div className="cf-steps">
          {STAGES.map((s, i) => (
            <i key={s} className={i < cf.st ? 'done' : i === cf.st ? 'on' : ''} />
          ))}
        </div>
        <div className="cf-count">
          <span className="ze-h">{cf.humans} Menschen</span>
          {cf.st >= 2 && <span className="ze-z">{cf.zombies} Infizierte</span>}
          {cf.st === 3 && (
            <span className={`cf-seats ${cf.free <= 2 ? 'few' : ''}`} data-testid="curfew-seats">
              {cf.free === 1 ? 'Noch 1 Platz' : `Noch ${cf.free} Plätze`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Lage der Nacht und was der eigene Trupp zusammen hat (unter der Leiste) */
export function CurfewNight({ game }: { game: Game }) {
  const me = useHud(game.hud, (s) => s.curfew);
  const sum = useHud(game.hud, (s) => s.round?.cf?.sum ?? 0);
  if (!me) return null;
  const n = NIGHTS[me.night];
  return (
    <div className="cf-night">
      <span style={{ color: n.color }} title={n.text} data-testid="curfew-night">
        {n.name}
      </span>
      <span style={{ color: SQUADS[me.squad].color }}>
        Euer Trupp <b data-testid="curfew-sum">{sum}</b>
      </span>
      {me.power > 0 && <span className="cf-power">Notstrom {me.power} s</span>}
    </div>
  );
}

/** Aufträge unter der Karte: zählen im Spiel mit, damit man sieht, was noch fehlt */
export function CurfewJobs({ game }: { game: Game }) {
  const jobs = useHud(game.hud, (s) => s.jobs);
  const now = useTicker(500);
  if (!jobs.length) return null;
  return (
    <ul className="cf-jobs" data-testid="curfew-jobs">
      {jobs.map((j) => (
        <li key={j.job.id} className={`${j.done ? 'done' : ''} ${now - j.t < 2.5 ? 'hot' : ''}`} data-job={j.job.id}>
          <span>{jobText(j.job)}</span>
          <b>{j.done ? 'Erledigt' : `${j.got}/${jobGoal(j.job)}`}</b>
          <i style={{ transform: `scaleX(${j.got / jobGoal(j.job)})` }} />
        </li>
      ))}
    </ul>
  );
}

/** Ein Feld mit Taste: Werkzeug eines Menschen oder Schrei eines Infizierten */
function Gadget({ art, name, count, wait, of, k }: { art: number; name: string; count?: number; wait: number; of: number; k: string }) {
  return (
    <div className={`cf-gadget ${wait > 0 || count === 0 ? 'wait' : ''}`} title={name} data-testid="curfew-gadget">
      <ToolIcon i={art} />
      {wait > 0 && count !== 0 && <i style={{ height: `${Math.min(100, (wait / of) * 100)}%` }} />}
      {wait > 0 && count !== 0 ? <b>{wait}</b> : count !== undefined && <b>{count}</b>}
      <kbd>{k}</kbd>
      <span>{name}</span>
    </div>
  );
}

/** Unten in der Mitte: Rucksack mit Bildern, Werkzeug und Gesichertes; als Infizierter Stufe, Schrei und Kopfgeld */
export function CurfewPack({ game }: { game: Game }) {
  const cf = useHud(game.hud, (s) => s.round?.cf);
  const me = useHud(game.hud, (s) => s.curfew);
  const alive = useHud(game.hud, (s) => s.alive);
  const infected = useHud(game.hud, (s) => s.zclass > 0);
  const buy = useHud(game.hud, (s) => s.buyOpen);
  const key = keyLabel(useSettings().keys.gadget);
  if (!cf || !me || !alive || buy) return null;
  if (infected) {
    const lvl = cf.lvl ?? 0;
    return (
      <div className="cf-pack inf" data-testid="curfew-infected">
        <Gadget art={4} name="Schrei" wait={cf.cry ?? 0} of={CURFEW.scream.cooldown} k={key} />
        <div className="cf-rage">
          <b>{lvl ? `Stufe ${lvl}` : 'Frisch infiziert'}</b>
          <span className="cf-lvls">
            {Array.from({ length: CURFEW.levels }, (_, i) => (
              <i key={i} className={i < lvl ? 'on' : ''} />
            ))}
          </span>
          <span>{cf.need === undefined ? 'Jeder Fang bringt Kopfgeld' : cf.need > 0 ? `Noch ${cf.need} ${cf.need === 1 ? 'Fang' : 'Fänge'}, dann bist du wieder ein Mensch` : 'Du wirst wieder ein Mensch'}</span>
        </div>
        <div className="cf-worth" data-testid="curfew-gold">
          <b>{cf.gold}</b>
          <span>Kopfgeld</span>
        </div>
      </div>
    );
  }
  const full = cf.bag.length >= CURFEW.bag;
  const eye = cf.bag.includes(NIGHT_EYE);
  const t = cf.tool;
  return (
    <div className={`cf-pack ${full ? 'full' : ''} ${cf.st === 0 ? 'up' : ''}`} data-testid="curfew-bag" data-count={cf.bag.length}>
      {t && <Gadget art={t[0]} name={TOOLS[t[0]].name} count={t[1]} wait={t[2]} of={Math.max(1, TOOLS[t[0]].cd)} k={key} />}
      <div className="cf-slots">
        {Array.from({ length: CURFEW.bag }, (_, i) => {
          const l = cf.bag[i];
          return l === undefined ? (
            <i key={i} />
          ) : (
            <i key={`${i}:${l}`} className={`on r${TREASURE[l].tier}`} style={{ ['--r' as string]: lootColor(l) }} title={`${TREASURE[l].name} · ${TREASURE[l].value}`}>
              <LootPic i={l} />
            </i>
          );
        })}
        {eye && <em>Du trägst das Nachtauge: Alle sehen, wo du bist</em>}
        {full && !eye && <em>Voll: Das Wertvollste bleibt, der Rest fällt heraus</em>}
      </div>
      <div className="cf-worth">
        <b>{worth(cf.bag)}</b>
        <span>{cf.safe.length || cf.gold ? `+${worth(cf.safe) + cf.gold} sicher` : 'im Rucksack'}</span>
      </div>
    </div>
  );
}

const FROM = ['Lagerkiste', 'Tresor', 'Haupttresor', 'Zug', 'Haupttresor', 'Abwurf', 'Mit der Rohrpost gesichert', 'Gefunden'];
/** So lange bleibt eine Fundkarte stehen (s), je seltener, desto länger */
const stay = (items: number[]) => 2.6 + bestTier(items) * 0.55;

/** Fundkarten: was gerade in den Rucksack wandert */
export function CurfewLoot({ game }: { game: Game }) {
  const cards = useHud(game.hud, (s) => s.loot);
  const now = useTicker(200);
  const c = cards.at(-1);
  if (!c || now - c.t > stay(c.items)) return null;
  const top = bestTier(c.items);
  return (
    <div key={c.id} className={`cf-loot r${top}`} style={{ ['--r' as string]: RARITIES[top].color, ['--t' as string]: `${stay(c.items)}s` }} data-testid="curfew-loot">
      <h4>
        {c.secret && <mark>Geheimfach</mark>}
        {FROM[c.from]} <b>+{worth(c.items)}</b>
      </h4>
      <div>
        {c.items.map((i, n) => (
          <LootTile key={n} i={i} n={n} />
        ))}
      </div>
    </div>
  );
}

const R = 25,
  AROUND = 2 * Math.PI * R;

/** Mitte: Behälter, Abwurf, Rohrpost oder Zugtür in Reichweite, Wiedereinstieg, Hinweis auf die Taschenlampe */
export function CurfewCenter({ game }: { game: Game }) {
  const cf = useHud(game.hud, (s) => s.round?.cf);
  const me = useHud(game.hud, (s) => s.curfew);
  const alive = useHud(game.hud, (s) => s.alive);
  const infected = useHud(game.hud, (s) => s.zclass > 0);
  const live = useHud(game.hud, (s) => s.round?.phase === 'live');
  const keys = useSettings().keys;
  if (!cf || !me) return null;
  const u = cf.use;
  const use = keyLabel(keys.use);
  const [kind, prog, at] = u ?? [0, 0, 0];
  const box = kind < 3 ? BOXES[kind as 0 | 1 | 2] : null;
  const drilling = alive && !!box && !!cf.chk;
  const label = !u ? '' : box ? `${box.name} aufbohren` : kind === 4 ? 'Haupttresor – öffnet erst bei Stromausfall' : kind === 5 ? 'Abwurf aufbrechen' : kind === 6 ? 'Rohrpost: bestes Stück sofort sichern' : cf.free ? 'Einsteigen' : 'Zug ist voll';
  const hint = !u || kind === 4 || (kind === 3 && !cf.free) ? '' : kind === 3 ? 'Halten. Die Beute im Rucksack ist dann sicher.' : kind === 5 ? 'Halten. Drei Stücke, episch oder besser.' : kind === 6 ? 'Halten. Geht einmal je Nacht und ist gut zu hören.' : cf.tip === at ? 'Hier liegt etwas Legendäres' : `${box!.loot} Stücke · höchstens ${box!.time} s · laut`;
  return (
    <>
      {drilling && <DrillRing game={game} kind={kind as 0 | 1 | 2} />}
      {alive && u && !drilling && (
        <div className={`cf-use k${kind}`} data-testid="curfew-use">
          {kind !== 4 && (
            <svg viewBox="0 0 60 60" width="60" height="60">
              <circle cx="30" cy="30" r={R} className="bg" />
              <circle cx="30" cy="30" r={R} className="fg" strokeDasharray={`${prog * AROUND} ${AROUND}`} transform="rotate(-90 30 30)" />
              <text x="30" y="31" dominantBaseline="middle" textAnchor="middle">
                {prog > 0 ? `${Math.round(prog * 100)}` : use}
              </text>
            </svg>
          )}
          <div>
            <b>{label}</b>
            {hint && <span>{hint}</span>}
          </div>
        </div>
      )}
      {!alive && cf.back !== undefined && (
        <div className="cf-back" data-testid="curfew-back">
          <b>{cf.st >= 2 ? 'Du wirst infiziert' : 'Deine Beute liegt, wo du gefallen bist'}</b>
          <span>
            {cf.st >= 2 ? `Zurück als Infizierter in ${cf.back} s. Zwei Fänge bringen dich ins Leben zurück.` : `Zurück im Spiel in ${cf.back} s`}
          </span>
        </div>
      )}
      {live && alive && me.dark && !infected && !me.ride && !u && !me.power && (
        <div className={`cf-lamp ${me.light ? 'on' : ''}`} data-testid="curfew-lamp">
          <kbd>{keyLabel(keys.light)}</kbd> Taschenlampe {me.light ? 'aus: So sieht man dich schlechter' : 'an'}
        </div>
      )}
      {me.ride && cf.st === 3 && <div className="cf-lamp on">Du sitzt im Zug. Deine Beute ist sicher.</div>}
    </>
  );
}

const RING = 62,
  RING_LEN = 2 * Math.PI * RING;
/** Kreisbogen als Strichmuster: von `a` bis `b` (Anteile 0…1, oben beginnend) */
const arc = (a: number, b: number, len: number) => ({ strokeDasharray: `${(b - a) * len} ${len}`, strokeDashoffset: -a * len });

/**
 * Bohren mit Timing: Ein Zeiger läuft um das Fadenkreuz, ein Klick im hellen Feld bohrt schneller und leiser, daneben verkantet
 * der Bohrer. Der Zeiger läuft an React vorbei, weil er jedem Bild folgt.
 */
function DrillRing({ game, kind }: { game: Game; kind: 0 | 1 | 2 }) {
  const box = useRef<HTMLDivElement>(null);
  const chk = useHud(game.hud, (s) => s.round?.cf?.chk);
  const prog = useHud(game.hud, (s) => s.round?.cf?.use?.[1] ?? 0);
  const { secret } = BOXES[kind];
  useEffect(() => {
    const needle = box.current!.querySelector<SVGElement>('.needle')!,
      field = box.current!.querySelector<SVGElement>('.field')!;
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = game.hud.get().round?.cf?.chk;
      if (!c) return;
      const hit = c[2] !== 0 && c[3] >= c[0],
        phase = ((hit ? c[3] : game.curfewTick()) - c[0]) / 64 / CURFEW.drill.sweep;
      const on = phase >= 0 && phase <= 1;
      needle.style.opacity = on ? '1' : '0';
      needle.setAttribute('transform', `rotate(${(Math.min(1, Math.max(0, phase)) * 360).toFixed(1)} 80 80)`);
      // Das Feld erscheint kurz vor dem Umlauf: genug Zeit hinzusehen
      field.style.opacity = String(hit ? 0.35 : phase < -0.45 ? 0 : on ? 1 : 0.6);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  if (!chk) return null;
  const { win, sweet } = CURFEW.drill,
    [, at, last, tick, perfect] = chk;
  const word = last === 2 ? 'Perfekt' : last === 1 ? 'Treffer' : last === -1 ? 'Verkantet' : '';
  return (
    <div className="cf-drill" ref={box} data-testid="curfew-drill" data-perfect={perfect}>
      <svg viewBox="0 0 160 160" width="190" height="190">
        <circle cx="80" cy="80" r={RING} className="bg" />
        <circle cx="80" cy="80" r={RING + 11} className="prog" strokeDasharray={`${prog * 2 * Math.PI * (RING + 11)} 999`} transform="rotate(-90 80 80)" />
        <g className="field" transform="rotate(-90 80 80)">
          <circle cx="80" cy="80" r={RING} className="win" style={arc(at - win / 2, at + win / 2, RING_LEN)} />
          <circle cx="80" cy="80" r={RING} className="sweet" style={arc(at - sweet / 2, at + sweet / 2, RING_LEN)} />
        </g>
        <g className="needle">
          <line x1="80" y1="8" x2="80" y2="31" />
        </g>
      </svg>
      {word && (
        <b key={tick} className={`word h${last}`}>
          {word}
          {last === 2 && perfect > 1 ? ` ×${perfect}` : ''}
        </b>
      )}
      <div className="cf-drill-info">
        <b>{Math.round(prog * 100)} %</b>
        {secret > 0 && (
          <span className={perfect >= secret ? 'open' : ''} title="Genug perfekte Treffer öffnen ein Geheimfach mit einem Stück mehr">
            Geheimfach
            {Array.from({ length: secret }, (_, i) => (
              <i key={i} className={i < perfect ? 'on' : ''} />
            ))}
          </span>
        )}
        {game.perfectSeen < 4 && <em>Klick, wenn der Zeiger im hellen Feld steht: schneller und leiser</em>}
      </div>
    </div>
  );
}

type MarkKind = 'tip' | 'drop' | 'alarm' | 'boss' | 'eye' | 'man' | 'inf' | 'box';
const MARK_TEXT: Record<MarkKind, string> = { tip: 'Legendär', drop: 'Abwurf', alarm: 'Alarm-Tresor', boss: 'Nachtwächter', eye: 'Nachtauge', man: '', inf: '', box: '' };
const POOL = 26;

/** Marker im Raum: der wartende Zug, Ereignisse, das Nachtauge, Sonar und, für Infizierte, Lärm. Läuft an React vorbei, weil sie jedem Bild folgen. */
export function CurfewMarks({ game }: { game: Game }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = box.current!;
    const add = (cls: string, html: string) => {
      const el = document.createElement('div');
      el.className = cls;
      el.innerHTML = html;
      el.style.display = 'none';
      return root.appendChild(el);
    };
    const els = Array.from({ length: 7 }, (_, i) => add(i ? 'cf-noise' : 'cf-train', i ? '<i></i><i></i><span></span>' : '<b>LETZTER ZUG</b><span></span>'));
    const marks = Array.from({ length: POOL }, () => add('cf-mark', '<i></i><b></b><span></span>'));
    let raf = 0;
    /** `ring`: außerhalb des Blicks auf einem Ring um die Mitte statt gar nicht; liefert den Abstand */
    const put = (el: HTMLElement, x: number, y: number, z: number, size = 1, note = '', ring = true, near = 0) => {
      const p = game.screenPoint(x, y, z, 48);
      // Wer davorsteht, braucht das Zeichen nicht mehr
      if (p.edge || p.dist < near) {
        if (!ring || p.dist < near) {
          el.style.display = 'none';
          return p.dist;
        }
        // außerhalb des Blicks: auf einem Ring um die Mitte, dort verdeckt nichts die übrige Anzeige
        const w = root.parentElement!.clientWidth,
          h = root.parentElement!.clientHeight,
          a = Math.atan2(p.y - h / 2, p.x - w / 2);
        p.x = w / 2 + Math.cos(a) * h * 0.36;
        p.y = h / 2 + Math.sin(a) * h * 0.3;
      }
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%) scale(${size.toFixed(2)})`;
      el.classList.toggle('edge', p.edge);
      const t = el.lastElementChild!,
        s = `${Math.round(p.dist)} m${note}`;
      if (t.textContent !== s) t.textContent = s;
      return p.dist;
    };
    let used = 0;
    const mark = (kind: MarkKind, x: number, y: number, z: number, o: { size?: number; note?: string; color?: string; ring?: boolean; near?: number } = {}) => {
      const el = marks[used];
      if (!el) return;
      used++;
      if (el.dataset.k !== kind) {
        el.dataset.k = kind;
        el.children[1].textContent = MARK_TEXT[kind];
      }
      el.style.setProperty('--m', o.color ?? '');
      put(el, x, y, z, o.size, o.note, o.ring, o.ring === false ? 0 : (o.near ?? 3.5));
    };
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const s = game.hud.get(),
        cf = s.round?.cf,
        b = s.round?.bomb;
      if (b?.state === 5 && s.alive && !s.zclass && !s.curfew?.ride) put(els[0], b.x, b.y + 1.9, b.z);
      else els[0].style.display = 'none';
      for (let i = 1; i < els.length; i++) {
        const n = s.alive ? cf?.hear?.[i - 1] : undefined;
        if (n) put(els[i], n[0], n[1] + 1.2, n[2], 0.6 + n[3] * 0.7);
        else els[i].style.display = 'none';
      }
      used = 0;
      const snap = game.curfewSnap,
        def = game.curfewDef;
      if (cf && snap && def && s.alive && !s.curfew?.ride && cf.st < 4 && !s.buyOpen) {
        const tick = game.curfewTick(),
          left = (t: number) => Math.max(0, Math.ceil((t - tick) / 64)),
          h = root.parentElement!.clientHeight;
        if (!s.zclass) {
          if (cf.tip !== undefined && cf.use?.[2] !== cf.tip) mark('tip', def.boxes[cf.tip].pos.x, def.boxes[cf.tip].pos.y + 1.7, def.boxes[cf.tip].pos.z);
          for (const [k, st, t] of snap.d ?? []) if (st < 2) mark('drop', def.drops[k].x, def.drops[k].y + 1.8, def.drops[k].z, { note: st ? '' : ` · ${left(t + CURFEW.drop.fall * 64)} s` });
          if (snap.al) mark('alarm', def.boxes[snap.al[0]].pos.x, def.boxes[snap.al[0]].pos.y + 2.4, def.boxes[snap.al[0]].pos.z, { note: ` · ${left(snap.al[1])} s` });
          const boss = game.curfewBoss();
          if (boss) mark('boss', boss.x, boss.y + 0.35, boss.z, { near: 9 });
        }
        if (cf.eye) mark('eye', cf.eye[0], cf.eye[1] + 0.9, cf.eye[2], { note: cf.eye[3] ? ` · ${game.playerName(cf.eye[3])}` : '' });
        for (const at of cf.scan ?? []) {
          const [x, y, z, k] = at;
          if (game.shining.has(at)) continue;
          // so groß wie der Mensch dahinter
          const d = Math.hypot(x - game.eye.x, y - game.eye.y, z - game.eye.z),
            px = Math.min(3, Math.max(0.35, (1.5 * h) / Math.max(1, d) / 90));
          if (k < 10) mark(k === 1 ? 'man' : 'inf', x, y, z, { size: Math.max(0.5, px * 0.5), ring: false });
          else mark('box', x, y, z, { size: Math.max(0.55, px * 0.6), ring: false, color: RARITIES[k - 10].color });
        }
      }
      for (let i = used; i < POOL; i++) if (marks[i].style.display !== 'none') marks[i].style.display = 'none';
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      root.replaceChildren();
    };
  }, [game]);
  return <div ref={box} className="cf-marks" />;
}

/** Punktetafel und Ergebnis nach Trupps; mit `res` stehen Beute, Kopfgeld und die Plätze im Zug dabei */
export function SquadTables({ rows, you, res }: { rows: Pick<RosterEntry, 'id' | 'name' | 'bot' | 'team' | 'kills' | 'deaths' | 'sq'>[]; you: number; res?: CurfewResult | null }) {
  const by = new Map(res?.players.map((p) => [p[0], p]));
  const total = (i: number) => (res ? res.squads[i][0] + res.squads[i][1] : 0);
  const order = SQUADS.map((_, i) => i);
  if (res) order.sort((a, b) => +(b === res.win) - +(a === res.win) || total(b) - total(a));
  return (
    <div className="cf-tables">
      {order.map((i) => (
        <div key={i} className={`cf-table ${res?.win === i ? 'won' : ''}`} style={{ ['--c' as string]: SQUADS[i].color }}>
          <h3>
            Trupp {SQUADS[i].name}
            {res && (
              <span>
                {total(i)} Punkte{res.win === i ? ' · Sieger' : ''}
              </span>
            )}
          </h3>
          <table className="table">
            <thead>
              <tr>
                <th>Spieler</th>
                <th>Zustand</th>
                {res && <th>Beute</th>}
                {res && <th>Kopfgeld</th>}
                <th>K</th>
                <th>T</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((p) => (by.get(p.id)?.[1] ?? p.sq) === i)
                .map((p) => {
                  const e = by.get(p.id);
                  return (
                    <tr key={p.id} className={p.id === you ? 'me' : ''}>
                      <td>
                        {p.name}
                        {p.bot && <span className="badge">BOT</span>}
                      </td>
                      <td>{e?.[4] ? <b className="cf-in">Im Zug</b> : p.team === 2 ? <span className="cf-inf">Infiziert</span> : res ? 'Zurückgeblieben' : 'Mensch'}</td>
                      {res && (
                        <td className="cf-haul">
                          {[...(e?.[5] ?? [])]
                            .sort((a, b) => b - a)
                            .map((l, k) => (
                              <i key={k} title={`${TREASURE[l].name} · ${TREASURE[l].value}`} style={{ ['--r' as string]: lootColor(l) }}>
                                <LootPic i={l} />
                              </i>
                            ))}
                          {e?.[2] ?? 0}
                        </td>
                      )}
                      {res && <td>{e?.[3] ?? 0}</td>}
                      <td>{p.kills}</td>
                      <td>{p.deaths}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
