import { useEffect, useRef } from 'react';
import { BOXES, CURFEW, SQUADS, type CurfewResult, type RosterEntry } from '@strike/shared';
import type { Game } from '../../game/Game';
import { useHud } from '../../game/hudStore';
import { keyLabel, useSettings } from '../../settings';
import { fmtTime } from '../common';
import { Sym } from '../icons';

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
          {STAGES[cf.st] ?? 'Ergebnis'}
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

/** Rucksack (unten links neben Leben und Weste) */
export function CurfewBag({ game }: { game: Game }) {
  const bag = useHud(game.hud, (s) => s.round?.cf?.bag ?? 0);
  const gold = useHud(game.hud, (s) => s.round?.cf?.gold ?? 0);
  const infected = useHud(game.hud, (s) => s.zclass > 0);
  return (
    <>
      {!infected && (
        <div className={`cf-bag ${bag >= CURFEW.bag ? 'full' : ''}`} data-testid="curfew-bag" title={`Beute im Rucksack: ${bag} von ${CURFEW.bag}. Jedes Stück macht dich etwas langsamer.`}>
          <Sym id="bag" size={22} className="icon" />
          <span className="v">{bag}</span>
          <div className="vbar cf-slots">
            {Array.from({ length: CURFEW.bag }, (_, i) => (
              <i key={i} className={i < bag ? 'on' : ''} />
            ))}
          </div>
        </div>
      )}
      {(infected || gold > 0) && (
        <div className="cf-gold" data-testid="curfew-gold" title={`Kopfgeld: ${CURFEW.bounty} je Mensch eines anderen Trupps`}>
          <span>Kopfgeld</span>
          <span className="v">{gold}</span>
        </div>
      )}
    </>
  );
}

const R = 25,
  AROUND = 2 * Math.PI * R;

/** Mitte: Behälter oder Zugtür in Reichweite, Wiedereinstieg, Hinweis auf die Taschenlampe */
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
  const [kind, prog] = u ?? [0, 0];
  const full = cf.bag >= CURFEW.bag;
  const label = !u ? '' : kind === 4 ? 'Haupttresor – öffnet erst bei Stromausfall' : kind === 3 ? (cf.free ? 'Einsteigen' : 'Zug ist voll') : `${BOXES[kind as 0 | 1 | 2].name} aufbohren`;
  const hint = !u || kind === 4 || (kind === 3 && !cf.free) ? '' : kind === 3 ? 'Halten. Die Beute im Rucksack ist dann sicher.' : full ? 'Dein Rucksack ist voll, die Beute fällt auf den Boden' : `${BOXES[kind as 0 | 1 | 2].loot} Beute · ${BOXES[kind as 0 | 1 | 2].time} s · laut`;
  return (
    <>
      {alive && u && (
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
            {cf.st >= 2 ? 'Zurück als Infizierter' : 'Zurück im Spiel'} in {cf.back} s
          </span>
        </div>
      )}
      {live && alive && me.dark && !infected && !me.ride && !u && (
        <div className={`cf-lamp ${me.light ? 'on' : ''}`} data-testid="curfew-lamp">
          <kbd>{keyLabel(keys.light)}</kbd> Taschenlampe {me.light ? 'aus: So sieht man dich schlechter' : 'an'}
        </div>
      )}
      {me.ride && cf.st === 3 && <div className="cf-lamp on">Du sitzt im Zug. Deine Beute ist sicher.</div>}
    </>
  );
}

/** Marker im Raum: der wartende Zug und, für Infizierte, Lärm. Läuft an React vorbei, weil sie jedem Bild folgen. */
export function CurfewMarks({ game }: { game: Game }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = box.current!;
    const els = Array.from({ length: 7 }, (_, i) => {
      const el = document.createElement('div');
      el.className = i ? 'cf-noise' : 'cf-train';
      el.innerHTML = i ? '<i></i><i></i><span></span>' : '<b>LETZTER ZUG</b><span></span>';
      el.style.display = 'none';
      return root.appendChild(el);
    });
    let raf = 0;
    const put = (el: HTMLElement, x: number, y: number, z: number, size = 1) => {
      const p = game.screenPoint(x, y, z, 48);
      if (p.edge) {
        // außerhalb des Blicks: auf einem Ring um die Mitte, dort verdeckt nichts die übrige Anzeige
        const w = root.parentElement!.clientWidth,
          h = root.parentElement!.clientHeight,
          a = Math.atan2(p.y - h / 2, p.x - w / 2);
        p.x = w / 2 + Math.cos(a) * h * 0.36;
        p.y = h / 2 + Math.sin(a) * h * 0.3;
      }
      el.style.display = 'flex';
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -50%) scale(${size})`;
      el.classList.toggle('edge', p.edge);
      const t = el.lastElementChild!,
        s = `${Math.round(p.dist)} m`;
      if (t.textContent !== s) t.textContent = s;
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
                      {res && <td>{e?.[2] ?? 0}</td>}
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
