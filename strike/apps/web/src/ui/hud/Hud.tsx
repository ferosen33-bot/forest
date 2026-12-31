import { LevelBadge, Portrait } from '../PlayerCard';
import { LoadingScreen } from '../LoadingScreen';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { PERSON, TITLE_BY_ID, ASSIST_XP, killXp, ARMS_LADDER, hipCrosshair, isFragMode, KF, MODE_NAMES, ORDERS, parseEquipment, parseRank, TEAM_NAMES, TEAM_ROLE, teamNames, WEAPON_BY_ID, ZE_MUTATIONS, type RosterEntry, type ZeMutationId } from '@strike/shared';
import type { Game } from '../../game/Game';
import { INTRO_SHOW, MVP_SHOW, shownWeapon, useHud, type HudState } from '../../game/hudStore';
import { keyLabel, settings, useSettings } from '../../settings';
import { benchText, loadText } from '../../game/benchmark';
import { initials } from '../../game/teamColors';
import { TUTORIAL_STEPS } from '../../game/tutorial';
import { fmtTime } from '../common';
import { RankBadge } from '../RankBadge';
import { Sym, WeaponIcon } from '../icons';
import { BuyMenu } from './BuyMenu';
import { NadeMenu, NadePanel } from './Nades';
import { Crosshair } from './Crosshair';
import { Minimap } from './Minimap';
import { LookCard } from './LookCard';
import { ShiftBar, ShiftCenter, ShiftChoice, ShiftCrew, ShiftMarks, ShiftTask, ShiftUps } from './ShiftHud';
import { CurfewBar, CurfewCenter, CurfewJobs, CurfewLoot, CurfewMarks, CurfewNight, CurfewPack } from './CurfewHud';
import { ReplayBar } from './ReplayBar';
import { Scoreboard } from './Scoreboard';
import { IdleWarning, VotePanel } from './Vote';

/** Vorbereitung hält an, bis alle die Karte geladen haben */
export const waiting = (n: number) => (n === 1 ? 'Ein Mitspieler lädt noch' : `${n} Mitspieler laden noch`);
/** Wird für zeitabhängige Ausblendungen neu gerendert (Killfeed, Treffermarker …). */
export function useTicker(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
  return performance.now() / 1000;
}

const PHASE_LABEL: Record<string, string> = {
  warmup: 'Aufwärmen',
  freeze: 'Kaufphase',
  live: '',
  planted: 'Bombe gelegt',
  roundend: 'Rundenende',
  halftime: 'Halbzeit',
  matchend: 'Matchende',
  countdown: 'Countdown',
  practice: 'Training',
};

function RoundBar({ game }: { game: Game }) {
  const r = useHud(game.hud, (s) => s.round);
  const mode = useHud(game.hud, (s) => s.mode);
  const team = useHud(game.hud, (s) => s.team);
  const you = useHud(game.hud, (s) => s.you);
  const leader = useHud(game.hud, (s) => s.roster.find((p) => p.id === s.round?.frag?.lead)?.name ?? '');
  if (!r) return null;
  const names = teamNames(mode);
  const b = r.bomb;
  const tiles = mode === 'casual' || mode === 'competitive';
  return (
    <div className="roundbar" data-testid="roundbar">
      {tiles && <TeamTiles game={game} side={1} />}
      {mode !== 'practice' && (
        <div className={`score t1 ${team === 1 ? 'mine' : ''}`}>
          <span className="tname">{names[1]}</span>
          <span className="tscore">{r.score[0]}</span>
        </div>
      )}
      <div className={`timer ${r.phase === 'planted' ? 'planted' : ''}`}>
        {r.phase === 'planted' && b ? (
          <span className="bomb-icon" data-testid="bomb-planted">
            ◆<small>{b.site}</small>
          </span>
        ) : mode === 'practice' ? '∞' : fmtTime(r.timeLeft)}
        <div className="phase">{r.frag ? (r.phase === 'freeze' ? 'Gleich geht es los' : r.phase === 'live' ? MODE_NAMES[mode] : 'Ende') : r.pause ? `Auszeit ${names[r.pause]}` : (PHASE_LABEL[r.phase] ?? r.phase)}</div>
        {mode !== 'practice' && mode !== 'zombie' && r.round > 0 && (
          <div className="round-no" data-testid="round-no">
            Runde {r.round}
            {r.overtime ? ` · Verlängerung ${r.overtime}` : ''}
          </div>
        )}
        {r.matchPoint && mode !== 'zombie' && (
          <div className={`match-point mp${r.matchPoint}`} data-testid="match-point">
            {r.matchPoint === 3 ? 'Matchball beide' : `Matchball ${names[r.matchPoint]}`}
          </div>
        )}
      </div>
      {mode !== 'practice' && (
        <div className={`score t2 ${team === 2 ? 'mine' : ''}`}>
          <span className="tscore">{r.score[1]}</span>
          <span className="tname">{names[2]}</span>
        </div>
      )}
      {tiles && <TeamTiles game={game} side={2} />}
      {r.frag && (
        <div className="frag-goal" data-testid="frag-goal">
          {r.frag.level ? (
            <>
              <b>
                Stufe {r.frag.level}/{r.frag.limit}
              </b>
              <span>{r.frag.level < r.frag.limit ? `Danach: ${WEAPON_BY_ID[ARMS_LADDER[r.frag.level]]?.name}` : 'Triff mit dem Messer!'}</span>
              {r.frag.lead !== undefined && <span className="muted">{r.frag.lead === you ? 'Du führst' : `Vorn: ${leader} (${r.frag.leadLevel})`}</span>}
            </>
          ) : (
            <span>Ziel: {r.frag.limit} Abschüsse</span>
          )}
        </div>
      )}
      {r.objective && (
        <div className="objective">
          <b>
            Etappe {r.objective.stage}/{r.objective.stages}:
          </b>{' '}
          {r.objective.label}
          {r.objective.timer > 0 && <span> – {Math.ceil(r.objective.timer)} s</span>}
          {r.objective.progress > 0 && r.objective.progress < 1 && (
            <div className="bar">
              <div style={{ width: `${r.objective.progress * 100}%` }} />
            </div>
          )}
        </div>
      )}
      {r.ze && (
        <div className="ze-status" data-testid="ze-status">
          <span className="ze-h">{r.ze.humans} Überlebende</span>
          <span className="ze-z">{r.ze.zombies} Zombies</span>
          {r.ze.mutation !== 'none' && (
            <span className="ze-mut" title={ZE_MUTATIONS[r.ze.mutation as ZeMutationId]?.desc}>
              ☣ {ZE_MUTATIONS[r.ze.mutation as ZeMutationId]?.label ?? r.ze.mutation}
            </span>
          )}
          {r.ze.lastStand && <span className="ze-last">Letztes Gefecht</span>}
        </div>
      )}
      {r.halftimeIn !== undefined && r.halftimeIn > 0 && r.phase === 'freeze' && mode !== 'practice' && <div className="muted small">{r.overtime ? 'Seitenwechsel' : 'Halbzeit'} in {r.halftimeIn} {r.halftimeIn === 1 ? 'Runde' : 'Runden'}</div>}
    </div>
  );
}

/** Spieler eines Teams neben dem Spielstand: Mitspieler mit Leben, in der Kaufphase auch Waffe und Geld; Gegner nur „lebt“ oder „tot“ */
function TeamTiles({ game, side }: { game: Game; side: 1 | 2 }) {
  const roster = useHud(game.hud, (s) => s.roster);
  const vit = useHud(game.hud, (s) => s.vit);
  const team = useHud(game.hud, (s) => s.team);
  const you = useHud(game.hud, (s) => s.you);
  const freeze = useHud(game.hud, (s) => s.round?.phase === 'freeze');
  const watched = useHud(game.hud, (s) => s.spec?.id);
  const rows = roster.filter((r) => r.team === side).sort((a, b) => a.id - b.id);
  // in einer Aufzeichnung sieht man beide Teams vollständig
  const mine = useHud(game.hud, (s) => s.replay) || side === team;
  // zur Mitte hin beginnt die Reihe mit dem ersten Spieler
  if (side === 1) rows.reverse();
  return (
    <div className={`tiles t${side} ${mine ? 'mine' : ''}`} data-testid={`tiles-${side}`}>
      {rows.map((r) => (
        <TeamTile key={r.id} r={r} hp={vit[r.id] ?? (r.alive ? 100 : 0)} mine={mine} me={r.id === you} freeze={freeze} color={mine ? game.mateColor(r.id) : null} watched={r.id === watched} />
      ))}
    </div>
  );
}

function TeamTile({ r, hp, mine, me, freeze, color, watched }: { r: RosterEntry; hp: number; mine: boolean; me: boolean; freeze: boolean; color: string | null; watched: boolean }) {
  const eq = mine && freeze && hp > 0 ? parseEquipment(r.eq) : null;
  const ranked = !!r.rank && parseRank(r.rank) >= 0;
  return (
    <div className={`tile ${hp > 0 ? '' : 'dead'} ${me ? 'me' : ''} ${watched ? 'watched' : ''} ${r.connected ? '' : 'dc'}`} title={`${r.name}${r.bot ? ' (Bot)' : ''}`}>
      <div className="tile-pic" style={color && hp > 0 ? { boxShadow: `inset 0 3px 0 ${color}`, color } : undefined}>
        {hp <= 0 ? <Sym id="skull" size={20} /> : ranked || r.fr ? <RankBadge rank={ranked ? r.rank! : -1} size={28} frame={r.fr} animated={false} /> : <b>{initials(r.name, r.bot)}</b>}
        {r.bot && <small>BOT</small>}
      </div>
      {mine && (
        <div className={`tile-hp ${hp <= 25 ? 'low' : ''}`}>
          <i style={{ width: `${hp}%` }} />
        </div>
      )}
      {eq && (
        <div className="tile-eq">
          <WeaponIcon id={eq.primary || eq.pistol} h={11} />
          <span>${r.money}</span>
        </div>
      )}
    </div>
  );
}

function Vitals({ game }: { game: Game }) {
  const hp = useHud(game.hud, (s) => s.hp);
  const armor = useHud(game.hud, (s) => s.armor);
  const helmet = useHud(game.hud, (s) => s.helmet);
  const alive = useHud(game.hud, (s) => s.alive);
  const money = useHud(game.hud, (s) => s.money);
  const mode = useHud(game.hud, (s) => s.mode);
  const defuser = useHud(game.hud, (s) => s.defuser);
  const bomb = useHud(game.hud, (s) => s.bomb);
  const zclass = useHud(game.hud, (s) => s.zclass);
  const team = useHud(game.hud, (s) => s.team);
  if (!alive) return null;
  const zombie = (mode === 'zombie' && team === 2) || zclass > 0;
  return (
    <div className="vitals" data-testid="vitals">
      <div className={`hp ${hp <= 25 ? 'low' : ''}`}>
        <Sym id="heart" size={20} className="icon" />
        <span className="v" data-testid="hp">
          {hp}
        </span>
        <div className="vbar">
          <i style={{ width: `${Math.max(0, Math.min(100, hp))}%` }} />
        </div>
      </div>
      {!zombie && (
        <div className="armor">
          <Sym id={helmet ? 'helmet' : 'kevlar'} size={22} className="icon" />
          <span className="v">{armor}</span>
          <div className="vbar">
            <i style={{ width: `${Math.max(0, Math.min(100, armor))}%` }} />
          </div>
        </div>
      )}
      {zombie && <ZombieAbility game={game} zclass={zclass} />}
      {mode !== 'zombie' && mode !== 'curfew' && mode !== 'shift' && mode !== 'practice' && !isFragMode(mode) && (
        <div className="money" data-testid="money">
          ${money}
        </div>
      )}
      {bomb && (
        <div className="badge bomb">
          <Sym id="bomb" size={20} /> Bombe
        </div>
      )}
      {defuser && (
        <div className="badge kit">
          <Sym id="defuser" size={20} />
        </div>
      )}
    </div>
  );
}

/** Klasse und Sprung-Fähigkeit des eigenen Zombies */
function ZombieAbility({ game, zclass }: { game: Game; zclass: number }) {
  const leap = useHud(game.hud, (s) => s.round?.ze?.leap ?? s.round?.cf?.leap);
  const awaken = useHud(game.hud, (s) => s.round?.ze?.awaken);
  const keys = useSettings().keys;
  return (
    <>
      <div className={`zclass ${zclass === 1 ? 'mother' : ''}`}>{zclass === 1 ? 'Mutterzombie' : 'Infizierter'}</div>
      {awaken !== undefined && (
        <div className="zleap" data-testid="zawaken">
          {zclass === 1 ? 'Erwachen' : 'Verwandlung'} … {Math.ceil(awaken)} s
        </div>
      )}
      {leap !== undefined && awaken === undefined && (
        <div className={`zleap ${leap <= 0 ? 'ready' : ''}`} data-testid="zleap">
          Sprung ({keyLabel(keys.use)}) {leap <= 0 ? 'bereit' : `${Math.ceil(leap)} s`}
        </div>
      )}
    </>
  );
}

function Ammo({ game }: { game: Game }) {
  const name = useHud(game.hud, (s) => s.weaponName);
  const id = useHud(game.hud, (s) => s.weaponId);
  const mag = useHud(game.hud, (s) => s.mag);
  const magMax = useHud(game.hud, (s) => s.magMax);
  const reserve = useHud(game.hud, (s) => s.reserve);
  const reloading = useHud(game.hud, (s) => s.reloading);
  const slots = useHud(game.hud, (s) => s.slots);
  const alive = useHud(game.hud, (s) => s.alive && !s.curfew?.ride);
  if (!alive) return null;
  const def = WEAPON_BY_ID[id];
  const showAmmo = def && def.category !== 'knife' && def.category !== 'grenade';
  return (
    <div className="ammo" data-testid="ammo">
      <div className="slots">
        {[1, 2, 3, 4].map((n) => {
          const list = slots.filter((s) => s.slot === n);
          if (!list.length) return null;
          return (
            <div key={n} className={`slot s${n} ${list.some((s) => s.active) ? 'active' : ''}`}>
              {list.map((s, i) => (
                <WeaponIcon key={i} id={s.id} h={n === 1 ? 26 : n === 3 ? 13 : 20} className={s.active ? 'on' : ''} />
              ))}
              <span className="skey">{n}</span>
            </div>
          );
        })}
      </div>
      <div className="wname">{name}</div>
      {showAmmo && (
        <div className="count">
          <span className={`mag ${mag <= Math.ceil(magMax * 0.2) ? 'low' : ''}`} data-testid="mag">
            {mag}
          </span>
          <span className="res"> / {reserve}</span>
        </div>
      )}
      {reloading >= 0 && (
        <div className="reload-bar">
          <div style={{ width: `${reloading * 100}%` }} />
        </div>
      )}
    </div>
  );
}

function Killfeed({ game }: { game: Game }) {
  const now = useTicker(500);
  const feed = useHud(game.hud, (s) => s.killfeed);
  return (
    <div className="killfeed" data-testid="killfeed">
      {feed
        .filter((k) => now - k.t < 7)
        .map((k) => (
          <div key={k.id} className={`kill ${k.mine ? 'mine' : ''} ${now - k.t > 6.5 ? 'out' : ''}`}>
            {!!((k.f ?? 0) & KF.BLIND) && <Sym id="blind" />}
            {k.killer && (
              <span className={`t${k.killerTeam}`} style={{ color: k.colors?.[0] }}>
                {k.killer}
              </span>
            )}
            {k.assist && (
              <>
                <span className="plus">+</span>
                {!!((k.f ?? 0) & KF.FLASH_ASSIST) && <Sym id="flash" size={14} />}
                <span className={`t${k.assistTeam}`} style={{ color: k.colors?.[2] }}>
                  {k.assist}
                </span>
              </>
            )}
            {!!((k.f ?? 0) & KF.AIR) && <Sym id="air" />}
            {k.infect ? <span className="weapon">infiziert</span> : ['fall', 'world', 'bomb', 'crush', 'zombie'].includes(k.weapon) ? <Sym id={k.weapon === 'bomb' ? 'bomb' : 'skull'} /> : <WeaponIcon id={k.weapon} h={WEAPON_BY_ID[k.weapon]?.category === 'grenade' ? 18 : 16} className="weapon" />}
            {!!((k.f ?? 0) & KF.NOSCOPE) && <Sym id="noscope" />}
            {!!((k.f ?? 0) & KF.SMOKE) && <Sym id="smoke" />}
            {k.wb && <Sym id="wall" />}
            {k.hs && <Sym id="hs" size={19} />}
            <span className={`t${k.victimTeam}`} style={{ color: k.colors?.[1] }}>
              {k.victim}
            </span>
          </div>
        ))}
    </div>
  );
}

/** Nach dem Tod und am Rundenende: wem man wie viel Schaden gemacht hat und umgekehrt */
function DamageReport({ game }: { game: Game }) {
  const now = useTicker(500);
  const r = useHud(game.hud, (s) => s.report);
  const mvp = useHud(game.hud, (s) => s.mvp);
  const kc = useHud(game.hud, (s) => !!s.killcam);
  // Während der Wiederholung bleibt das Bild frei, danach steht der Bericht noch ein paar Sekunden
  const seen = useRef(0);
  if (kc) seen.current = now;
  if (!r || kc || now - Math.max(r.t, seen.current - 3) > 9 || (mvp && now > mvp.t)) return null;
  const cell = ([d, n]: [number, number]) => (n ? `${d} in ${n}` : '–');
  return (
    <div className="dmg-report" data-testid="damage-report">
      <h4>Schadensbericht</h4>
      <table>
        <thead>
          <tr>
            <th />
            <th>ausgeteilt</th>
            <th>eingesteckt</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={x.name} className={x.alive ? '' : 'dead'}>
              <td className={`t${x.team}`}>
                {!x.alive && <Sym id="skull" size={13} />} {x.name}
              </td>
              <td>{cell(x.given)}</td>
              <td>{cell(x.taken)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Team-Sprachchat: wer gerade spricht, eigener Sendestatus, Hinweis bei fehlendem Mikrofon. */
function VoicePanel({ game }: { game: Game }) {
  const v = useHud(game.hud, (s) => s.voice);
  const roster = useHud(game.hud, (s) => s.roster);
  const you = useHud(game.hud, (s) => s.you);
  const team = useHud(game.hud, (s) => s.team);
  const keys = useSettings().keys;
  if (!v || v.mode === 'off') return null;
  const name = (pid: number) => roster.find((r) => r.id === pid)?.name ?? `#${pid}`;
  const speaking = v.peers.filter((p) => p.speaking);
  const linked = v.peers.filter((p) => p.state === 'connected').length;
  const failed = v.peers.filter((p) => p.state === 'failed').length;
  return (
    <div className={`voice-panel t${team}`} data-testid="voice-panel" data-linked={linked}>
      {v.transmitting && (
        <div className="voice-row me" data-testid="voice-tx">
          <MicIcon level={v.level} />
          <span>{name(you)}</span>
          <span className="voice-tag">sendet</span>
        </div>
      )}
      {speaking.map((p) => (
        <div key={p.pid} className="voice-row" data-testid="voice-speaking">
          <MicIcon level={0.08} />
          <span>{name(p.pid)}</span>
        </div>
      ))}
      {!v.transmitting && !speaking.length && v.peers.length > 0 && (
        <div className="voice-idle muted small">
          Team-Voice {linked}/{v.peers.length}
          {v.mode === 'ptt' ? ` · ${keyLabel(keys.voice)} halten` : ' · Sprachaktivierung'}
          {failed > 0 && <span className="warn"> · {failed} ohne Verbindung</span>}
        </div>
      )}
      {v.mic === 'denied' && <div className="voice-idle warn small">Mikrofon blockiert</div>}
    </div>
  );
}

function MicIcon({ level }: { level: number }) {
  const h = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(1e-6, level)) + 50) / 44));
  return (
    <svg className="mic-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden>
      <rect x="5" y="1.5" width="6" height="9" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <rect x="6.2" y={2.7 + 6.6 * (1 - h)} width="3.6" height={6.6 * h} rx="1.6" fill="currentColor" />
      <path d="M3 8a5 5 0 0 0 10 0M8 13v2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Chat({ game }: { game: Game }) {
  const now = useTicker(1000);
  const chat = useHud(game.hud, (s) => s.chat);
  const open = useHud(game.hud, (s) => s.chatOpen);
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) {
      setText('');
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);
  const visible = open ? chat.slice(-12) : chat.filter((c) => now - c.t < 10).slice(-6);
  return (
    <div className={`chat ${open ? 'open' : ''}`}>
      {visible.map((c) => (
        <div key={c.id} className={`line ${c.kind}`}>
          {c.from && (
            <b>
              {c.team ? '(Team) ' : ''}
              {c.from}
              {c.at && <span className="at"> · {c.at}</span>}:{' '}
            </b>
          )}
          {c.text}
        </div>
      ))}
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            game.sendChat(text, open === 'team');
          }}
        >
          <span>{open === 'team' ? 'Team:' : 'Alle:'}</span>
          <input
            ref={input}
            value={text}
            maxLength={120}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.code === 'Escape') game.closeChat();
              e.stopPropagation();
            }}
          />
        </form>
      )}
    </div>
  );
}

function Center({ game }: { game: Game }) {
  const now = useTicker(250);
  const c = useHud(game.hud, (s) => s.center);
  const spec = useHud(game.hud, (s) => s.spec);
  const kc = useHud(game.hud, (s) => s.killcam);
  const alive = useHud(game.hud, (s) => s.alive);
  const action = useHud(game.hud, (s) => s.action);
  const team = useHud(game.hud, (s) => s.team);
  const loading = useHud(game.hud, (s) => s.loading);
  const pickup = useHud(game.hud, (s) => s.pickup);
  const zombie = useHud(game.hud, (s) => s.zclass > 0);
  const rounds = useHud(game.hud, (s) => s.mode === 'casual' || s.mode === 'competitive');
  const curfew = useHud(game.hud, (s) => s.mode === 'curfew' || s.mode === 'shift');
  const mvp = useHud(game.hud, (s) => s.mvp);
  const replay = useHud(game.hud, (s) => s.replay);
  const keys = useSettings().keys;
  return (
    <>
      {pickup && alive && action <= 0 && (
        <div className="pickup-hint" data-testid="pickup-hint">
          <kbd>{zombie ? 'Linke Maustaste' : keyLabel(keys.use)}</kbd> {pickup}
        </div>
      )}
      {c && now - c.t < 3.5 && (
        <div className="center-msg" style={{ color: c.color }} data-testid="center-msg">
          <div>{c.text}</div>
          {c.sub && <div className="sub">{c.sub}</div>}
        </div>
      )}
      {action > 0 && (
        <div className={`action-wrap ${team === 1 ? 'plant' : 'defuse'}`}>
          {team === 1 ? 'Bombe wird gelegt' : 'Bombe wird entschärft'} · {Math.round(action * 100)} %
          <div className="action-bar">
            <div style={{ width: `${action * 100}%` }} />
          </div>
        </div>
      )}
      {!alive && !replay && !loading && !curfew && team !== 0 && !kc && !spec && !(mvp && now > mvp.t) && <div className="spectating">{rounds ? 'Ausgeschaltet – in der nächsten Runde bist du wieder dabei' : 'Ausgeschaltet – gleich geht es weiter'}</div>}
    </>
  );
}

/** Bestätigung für den eigenen Abschuss: Name, Kopfschuss, Zähler dieser Runde; darunter Vorlagen */
function KillBanner({ game, now }: { game: Game; now: number }) {
  const k = useHud(game.hud, (s) => s.myKill);
  const a = useHud(game.hud, (s) => s.myAssist);
  const mvp = useHud(game.hud, (s) => s.mvp);
  const mode = useHud(game.hud, (s) => s.mode);
  const replay = useHud(game.hud, (s) => s.replay);
  const xp = useSettings().xpPops && mode !== 'practice' && !replay;
  if (mvp && now > mvp.t) return null;
  const showK = k && now - k.t < 2.2,
    showA = a && now - a.t < 1.8;
  if (!showK && !showA) return null;
  return (
    <>
      {showK && now - k.t < 0.5 && <div key={`f${k.t}`} className="kill-flash" />}
      <div className="kill-banner" data-testid="kill-banner">
        {showK && (
          <div key={k.t} className={`kb-main ${k.hs ? 'hs' : ''} ${now - k.t > 1.8 ? 'out' : ''}`}>
            <span className="kb-label">{k.hs ? 'Kopfschuss' : 'Ausgeschaltet'}</span>
            <span className={`kb-name t${k.team}`}>{k.name}</span>
            <span className="kb-pips" aria-label={`${k.n} Abschüsse`}>
              {k.n <= 5 ? Array.from({ length: Math.max(1, k.n) }, (_, i) => <i key={i} />) : <b>×{k.n}</b>}
            </span>
            {xp && <span className="kb-xp">+{killXp(mode, k.hs)}</span>}
          </div>
        )}
        {showA && (
          <div key={`a${a.t}`} className="kb-assist">
            Vorlage · {a.name}
            {xp && <span className="kb-xp">+{ASSIST_XP}</span>}
          </div>
        )}
      </div>
    </>
  );
}

/** Überschrift und Satz zur Leistung des besten Spielers */
export function mvpText(m: Pick<NonNullable<HudState['mvp']>, 'why' | 'k' | 'n'>): { head: string; line: string } {
  const kills = m.k === 1 ? '1 Abschuss' : `${m.k} Abschüsse`;
  switch (m.why) {
    case 'ace':
      return { head: 'Ass!', line: `Alle ${m.n} Gegner allein ausgeschaltet` };
    case 'clutch':
      return { head: `1 gegen ${m.n} gewonnen`, line: m.k ? `Als Letzter übrig, ${kills}` : 'Als Letzter übrig' };
    case 'defuse':
      return { head: 'Bombe entschärft', line: m.k ? kills : 'Runde gerettet' };
    case 'plant':
      return { head: 'Bombe gelegt', line: m.k ? kills : 'Bis zur Detonation gehalten' };
    default:
      return { head: 'Bester Spieler', line: m.k ? kills : 'Meister Schaden im Team' };
  }
}

/** Untertitel der Funksprüche unter der Minimap */
/** Funkmenü: Ziffer drücken, das Spiel läuft weiter */
function RadioMenu({ game }: { game: Game }) {
  const list = useHud(game.hud, (s) => s.radioMenu);
  const keys = useSettings().keys;
  if (!list) return null;
  return (
    <div className="radio-menu" data-testid="radio-menu">
      <h3>Funk ans Team</h3>
      <ol>
        {list.map((id, i) => (
          <li key={id}>
            <kbd>{(i + 1) % 10}</kbd> {ORDERS[id]?.label}
          </li>
        ))}
      </ol>
      <p>{keyLabel(keys.radio)} schließt</p>
    </div>
  );
}

function RadioLog({ game }: { game: Game }) {
  const now = useTicker(250);
  const r = useHud(game.hud, (s) => s.radio).filter((x) => now - x.t < 4);
  if (!r.length) return null;
  return (
    <div className="radio-log" data-testid="radio-log">
      {r.map((x) => (
        <div key={x.id} className={now - x.t > 3.5 ? 'out' : ''}>
          <b className={`t${x.team}`}>{x.name}</b> {x.text}
          {x.at && <span className="at">{x.at}</span>}
        </div>
      ))}
    </div>
  );
}

/** Vorstellung des eigenen Teams zu Beginn der ersten Runde; die Figuren zeichnet render/mvpStage.ts in das Bildfeld */
function TeamIntro({ game }: { game: Game }) {
  const now = useTicker(100);
  const m = useHud(game.hud, (s) => s.intro);
  const mapName = useHud(game.hud, (s) => s.mapName);
  const mode = useHud(game.hud, (s) => s.mode);
  if (!m) return null; // Game.ts nimmt die Einblendung wieder weg
  return (
    <div className={`intro t${m.team} ${now > m.t + INTRO_SHOW - 0.35 ? 'out' : ''}`} data-testid="team-intro">
      <div className="intro-head">
        <span>
          {mapName} · {MODE_NAMES[mode]}
        </span>
        <h2>{TEAM_NAMES.bomb[m.team]}</h2>
        <span>{TEAM_ROLE[m.team]}: {m.team === 1 ? 'Legt die Bombe auf Platz A oder B' : 'Haltet die Plätze A und B'}</span>
      </div>
      <div className="intro-pic" id="intro-slot" />
      <div className="intro-names">
        {m.players.map((p) => (
          <div key={p.id} className={p.me ? 'me' : ''}>
            {p.badge ? <LevelBadge lv={p.badge.lv} size={30} /> : null}
            {(p.frame || (p.rank && parseRank(p.rank) >= 0)) && <RankBadge rank={p.rank && parseRank(p.rank) >= 0 ? p.rank : -1} size={34} frame={p.frame} animated={false} />}
            <span className="intro-who">
              <b>{p.name}</b>
              <small>{(p.badge && TITLE_BY_ID[p.badge.ti]?.name) ?? PERSON[p.who]?.job}</small>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function MvpPanel({ game }: { game: Game }) {
  const now = useTicker(100);
  const m = useHud(game.hud, (s) => s.mvp);
  if (!m || now < m.t || now > m.t + MVP_SHOW) return null;
  const { head, line } = mvpText(m);
  const big = m.why === 'ace' || m.why === 'clutch';
  return (
    <div className={`mvp t${m.team} ${big ? 'big' : ''} ${now > m.t + MVP_SHOW - 0.3 ? 'out' : ''}`} data-testid="mvp">
      <div className="mvp-pic" id="mvp-slot" />
      <div className="mvp-body">
        <span className="mvp-tag">★ MVP</span>
        <span className="mvp-head">{head}</span>
        <span className="mvp-name">
          {(m.frame || (m.rank && parseRank(m.rank) >= 0)) && <RankBadge rank={m.rank && parseRank(m.rank) >= 0 ? m.rank : -1} size={34} frame={m.frame} animated={false} />} {m.name}
        </span>
        <span className="mvp-line">
          {line}
        </span>
        {m.who && <q className="mvp-say">{PERSON[m.who].quote}</q>}
        <span className="mvp-line dim">{[m.d > 0 && `${m.d} Schaden`, m.k > 0 && m.weapon].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
  );
}

function HitAndDamage({ game }: { game: Game }) {
  const now = useTicker(50);
  const hit = useHud(game.hud, (s) => s.hit);
  const dmg = useHud(game.hud, (s) => s.damage);
  const burn = now - useHud(game.hud, (s) => s.burnAt);
  const age = now - hit.t;
  const hold = hit.kill ? 0.5 : 0.25;
  return (
    <>
      {age < hold && (
        <svg className={`hitmarker ${hit.hs ? 'hs' : ''} ${hit.kill ? 'kill' : ''}`} width="40" height="40" style={{ opacity: 1 - age / hold, transform: hit.kill ? `scale(${1 + Math.min(1, age / 0.12) * 0.45})` : undefined }}>
          <path d="M6 6 L14 14 M34 6 L26 14 M6 34 L14 26 M34 34 L26 26" strokeWidth={hit.kill ? 3.5 : 2.5} />
        </svg>
      )}
      {burn < 0.7 && <div className="burn-edge" data-testid="burning" style={{ opacity: 1 - burn / 0.7 }} />}
      <KillBanner game={game} now={now} />
      {dmg
        .filter((d) => now - d.t < 1.2)
        .map((d, i) => (
          <div key={i} className="dmg-ind" style={{ transform: `translate(-50%,-50%) rotate(${-d.angle}rad)`, opacity: 1 - (now - d.t) / 1.2 }}>
            <div className="arc" />
          </div>
        ))}
    </>
  );
}

function Overlays({ game }: { game: Game }) {
  const flash = useHud(game.hud, (s) => s.flash);
  const scoped = useHud(game.hud, (s) => s.scoped);
  const zNear = useHud(game.hud, (s) => s.zNear);
  const zvision = useHud(game.hud, (s) => ((s.mode === 'zombie' && s.team === 2) || s.zclass > 0) && s.alive);
  return (
    <>
      {zvision && <div className="zvision" data-testid="zvision" />}
      {zNear > 0 && <div className="zdanger" style={{ opacity: 0.25 + zNear * 0.75 }} />}
      {scoped && (
        <div className="scope">
          <div className="scope-ring" />
          <div className="scope-h" />
          <div className="scope-v" />
        </div>
      )}
      {flash > 0 && <div className="flash" style={{ opacity: flash }} />}
    </>
  );
}

/** Platz des Fadenkreuzes; mit `follow` bei jedem Bild um den Rückstoß versetzt */
function CrosshairSlot({ game, follow, children }: { game: Game; follow: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!follow || !el) return;
    let id = 0;
    const loop = () => {
      const [x, y] = game.aimShift();
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      id = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(id);
      el.style.transform = '';
    };
  }, [game, follow]);
  return (
    <div className="xh-wrap" ref={ref}>
      {children}
    </div>
  );
}

export function PerfNet({ game }: { game: Game }) {
  const s = useSettings();
  const perf = useHud(game.hud, (x) => x.perf);
  const net = useHud(game.hud, (x) => x.net);
  const offline = useHud(game.hud, (x) => x.offline);
  if (!s.perfOverlay && !s.netOverlay) return null;
  return (
    <div className="perf" data-testid="perf">
      {s.perfOverlay && (
        <>
          <div>
            {perf.fps} FPS · {perf.frameMs} ms (p99 {perf.p99}, max {perf.worst})
          </div>
          <div>
            Draw Calls {perf.calls} · {(perf.tris / 1000).toFixed(0)}k Dreiecke · Auflösung {Math.round(perf.scale * 100)} %
          </div>
          <div className="muted small">{perf.gpu}</div>
        </>
      )}
      {s.netOverlay &&
        (offline ? (
          <div>Offline (lokale Simulation) · Tick {net.tick}</div>
        ) : (
          <>
            <div>
              Ping {net.ping} ms · Jitter {net.jitter} ms · {net.snapHz} Snapshots/s
            </div>
            <div>
              Interp {net.interpMs} ms · Vorhersagefehler {net.predErr} cm (max {net.predMax}) · Korrekturen {net.corrections} · offen {net.pending}
            </div>
          </>
        ))}
    </div>
  );
}

function DebugPanel({ game }: { game: Game }) {
  const dbg = useHud(game.hud, (s) => s.debug);
  const recoil = useHud(game.hud, (s) => s.recoil);
  const inacc = useHud(game.hud, (s) => s.inaccuracy);
  const speed = useHud(game.hud, (s) => s.speed);
  const net = useHud(game.hud, (s) => s.net);
  if (!dbg) return null;
  const pts = recoil?.pattern ?? [];
  // Muster als kumulierte Punkte (positiver Rückstoß-Yaw lenkt den Schuss nach rechts, Pitch nach oben)
  let x = 0,
    y = 0;
  const cum = pts.map(([py, pp]) => {
    x += py;
    y -= pp;
    return [x, y];
  });
  const maxR = Math.max(1, ...cum.map(([a, b]) => Math.max(Math.abs(a), Math.abs(b))));
  const sc = 70 / maxR;
  return (
    <div className="debug" data-testid="debug">
      <div>
        <b>Debug</b> (grün = Client-Schuss, rot = Server-Treffer · Hitboxen eingeblendet)
      </div>
      <div>
        Tempo {speed.toFixed(2)} m/s · Ungenauigkeit {inacc.toFixed(2)}° · Vorhersagefehler {net.predErr} cm
      </div>
      {recoil && (
        <svg width="160" height="160" className="recoil-svg">
          <g transform="translate(80,150)">
            {cum.map(([a, b], i) => (
              <circle key={i} cx={a * sc} cy={b * sc} r={i === Math.min(recoil.index, cum.length) - 1 ? 4 : 2} fill={i < recoil.index ? '#ffd166' : '#666'} />
            ))}
            <circle cx={recoil.yaw * sc} cy={-recoil.pitch * sc} r={5} fill="none" stroke="#ff4d4d" />
          </g>
        </svg>
      )}
    </div>
  );
}

function TrainingPanel({ game }: { game: Game }) {
  const mode = useHud(game.hud, (s) => s.mode);
  const t = useHud(game.hud, (s) => s.training);
  if (mode !== 'practice' || game.nades) return null;
  const acc = t.shots ? ((t.hits / t.shots) * 100).toFixed(0) : '–';
  return (
    <>
    <SprayCard game={game} />
    <div className="training" data-testid="training">
      <div>
        <b>Training</b> · Tempo <span data-testid="speed">{t.speed.toFixed(2)}</span> m/s
      </div>
      <div>
        Schüsse {t.shots} · Treffer {t.hits} ({acc} %) · Kopf {t.hs}
      </div>
      {t.last && (
        <div>
          Letzter Treffer: {t.last.region} · {t.last.dist.toFixed(1)} m · {Math.round(t.last.dmg)} Schaden
        </div>
      )}
      <div className="muted small">Ausrüstung frei: B öffnet das Kaufmenü (gratis).</div>
    </div>
    </>
  );
}

/** Trefferbild der letzten Salve: grau, wohin sie ohne Gegenhalten gewandert wäre, farbig die eigenen Schüsse */
function SprayCard({ game }: { game: Game }) {
  const s = useHud(game.hud, (x) => x.spray);
  const def = s && WEAPON_BY_ID[s.id];
  if (!s || !def) return null;
  // Bildausschnitt: ganzes Muster der Waffe, damit der Maßstab während der Salve ruhig bleibt
  let x = 0,
    y = 0;
  const all = def.pattern.slice(0, -1).map(([a, b]) => [(x += a), (y += b)]);
  const top = Math.max(2, ...all.map((p) => p[1])) + 0.6,
    k = 150 / (top + 1.4),
    wide = 92 / k;
  const at = ([a, b]: readonly number[]) => [100 + Math.max(-wide, Math.min(wide, a)) * k, 10 + (top - Math.max(-1.2, Math.min(top + 0.4, b))) * k];
  const head = (Math.atan(0.135 / 15) * 180) / Math.PI;
  return (
    <div className="spray-card" data-testid="spray-card">
      <div className="spray-head">
        <b>{def.name}</b>
        <span>{s.pts.length} Schuss</span>
      </div>
      <svg viewBox="0 0 200 172" role="img" aria-label={`Trefferbild, ${s.held} Prozent ausgeglichen`}>
        <circle cx={at([0, 0])[0]} cy={at([0, 0])[1]} r={head * k} className="spray-headring" />
        <polyline points={all.map((p) => at(p).map((v) => v.toFixed(1)).join()).join(' ')} className="spray-free" />
        {s.free.map((p, i) => (
          <circle key={`f${i}`} cx={at(p)[0]} cy={at(p)[1]} r={1.7} className="spray-ghost" />
        ))}
        {s.pts.map((p, i) => (
          <circle key={i} cx={at(p)[0]} cy={at(p)[1]} r={i === s.pts.length - 1 ? 3.6 : 2.6} className={i === s.pts.length - 1 ? 'spray-shot now' : 'spray-shot'} />
        ))}
      </svg>
      <div className="spray-foot">
        {s.rated ? (
          <span>
            Gegengehalten <b data-testid="spray-held">{s.held}{'\u00a0'}%</b>
          </span>
        ) : (
          <span>Weiter schießen und gegenhalten</span>
        )}
        {s.best > 0 && <span>Beste {s.best}{'\u00a0'}%</span>}
      </div>
      <div className="muted small">Kreis: ein Kopf auf 15 m</div>
    </div>
  );
}

/** Nach dem Tod: wem man zuschaut, mit dessen Leben, Rüstung und Waffe */
function SpecCard({ game }: { game: Game }) {
  const p = useHud(game.hud, (s) => s.spec);
  const mvp = useHud(game.hud, (s) => s.mvp);
  const now = useTicker(250);
  const keys = useSettings().keys;
  const replay = useHud(game.hud, (s) => s.replay);
  if (!p || (mvp && now > mvp.t)) return null;
  const def = WEAPON_BY_ID[p.weapon];
  const ammo = def && def.category !== 'knife' && def.category !== 'grenade';
  const ranked = !!p.rank && parseRank(p.rank) >= 0;
  const color = game.mateColor(p.id);
  return (
    <div className="spec" data-testid="spectate">
      <div className={`spec-card t${p.team}`} style={color ? { borderLeftColor: color } : undefined}>
        {(ranked || p.frame) && <RankBadge rank={ranked ? p.rank! : -1} size={38} frame={p.frame} animated={false} />}
        <div className="spec-who">
          <small>{p.hp > 0 ? 'Du siehst zu' : 'Ausgeschaltet'}</small>
          <b data-testid="spectate-name">{p.name}</b>
        </div>
        <div className={`spec-v ${p.hp <= 25 ? 'low' : ''}`}>
          <Sym id="heart" size={17} /> {p.hp}
        </div>
        <div className="spec-v">
          <Sym id={p.helmet ? 'helmet' : 'kevlar'} size={18} /> {p.armor}
        </div>
        {p.kit && (
          <div className="spec-v">
            <Sym id="defuser" size={18} />
          </div>
        )}
        <div className="spec-gun">
          {p.hp > 0 && <WeaponIcon id={p.weapon} h={22} />}
          {ammo && p.hp > 0 && (
            <span>
              <b>{p.mag}</b> / {p.reserve}
            </span>
          )}
        </div>
      </div>
      {!replay && <div className="spec-keys">
        <kbd>Linksklick</kbd> nächster <kbd>Rechtsklick</kbd> voriger <kbd>{keyLabel(keys.jump)}</kbd> {p.first ? 'Schulterblick' : 'Ich-Ansicht'}
      </div>}
    </div>
  );
}

function KillcamOverlay({ game }: { game: Game }) {
  const k = useHud(game.hud, (s) => s.killcam);
  const s = useSettings();
  if (!k) return null;
  return (
    <div className="killcam" data-testid="killcam">
      <div className="kc-frame" />
      <div className="kc-banner">
        <span className="kc-tag">KILLCAM</span>
        {k.who && <Portrait who={k.who} />}
        <span className="kc-who">
          <span>
            Getötet von <b>{k.killer}</b> {k.badge && <LevelBadge lv={k.badge.lv} size={22} />}
          </span>
          <small>{[k.badge && TITLE_BY_ID[k.badge.ti]?.name, k.weapon, k.hs && 'Kopfschuss'].filter(Boolean).join(' · ')}</small>
        </span>
        <span className="kc-skip">
          <kbd>{keyLabel(s.keys.jump)}</kbd> überspringen
        </span>
        <div className="kc-bar">
          <div style={{ width: `${Math.round(k.progress * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}

function TutorialPanel({ game }: { game: Game }) {
  const t = useHud(game.hud, (s) => s.tutorial);
  const s = useSettings();
  if (!t) return null;
  const k = (a: string) => `[${keyLabel(s.keys[a as keyof typeof s.keys] ?? a)}]`;
  const step = TUTORIAL_STEPS[t.index];
  return (
    <div className="tutorial" data-testid="tutorial">
      <div className="tu-head">
        <b>Grundkurs</b>
        <span className="muted">
          {Math.min(t.index + 1, TUTORIAL_STEPS.length)} / {TUTORIAL_STEPS.length}
        </span>
      </div>
      <ol className="tu-steps">
        {TUTORIAL_STEPS.map((x, i) => (
          <li key={x.id} className={i < t.index ? 'done' : i === t.index ? 'cur' : ''} data-testid={i === t.index ? 'tutorial-current' : undefined}>
            {i < t.index ? '✓ ' : ''}
            {x.title}
          </li>
        ))}
      </ol>
      {t.done ? (
        <div className="tu-hint" data-testid="tutorial-done">
          Alle Grundlagen geschafft. Übe weiter frei hier oder starte im Menü „Offline gegen Bots“.
        </div>
      ) : (
        <>
          <div className="tu-hint">{step.hint(k)}</div>
          <div className="tu-bar">
            <div style={{ width: `${Math.round(t.progress * 100)}%` }} />
          </div>
        </>
      )}
    </div>
  );
}

export function ConnBanner({ game }: { game: Game }) {
  const st = useHud(game.hud, (s) => s.status);
  const msg = useHud(game.hud, (s) => s.statusMsg);
  if (st === 'connected') return null;
  if (st === 'connecting') return <div className="conn-banner">Verbinde …</div>;
  if (st === 'reconnecting') return <div className="conn-banner warn">Verbindung unterbrochen – versuche erneut zu verbinden …</div>;
  return (
    <div className="conn-banner error" data-testid="disconnected">
      Verbindung getrennt{msg ? `: ${msg}` : ''}.{' '}
      <button className="btn" onClick={() => void game.leave()}>
        {settings.get().home === 'hub' ? 'Zur Basis' : 'Zum Menü'}
      </button>
    </div>
  );
}

/** Fortschritt beim Laden, gezählt in Dateien */
export function LoadBar({ game }: { game: Game }) {
  const share = useHud(game.hud, (s) => s.loadShare);
  return (
    <div className="loading-bar" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${share * 100}%` }} />
    </div>
  );
}
export function Hud({ game, children }: { game: Game; children?: ReactNode }) {
  const canShop = useHud(game.hud, (s) => s.mode !== 'armsrace');
  const curfew = useHud(game.hud, (s) => s.mode === 'curfew');
  const shift = useHud(game.hud, (s) => s.mode === 'shift');
  const s = useSettings();
  const spread = useHud(game.hud, (x) => x.spread);
  const scoped = useHud(game.hud, (x) => x.scoped);
  // im letzten Zug ist die Waffe weggesteckt: kein Fadenkreuz, keine Waffenleiste
  const aims = useHud(game.hud, (x) => ((x.alive && !x.curfew?.ride) || !!x.killcam || !!(x.spec?.first && x.spec.hp > 0)) && hipCrosshair(shownWeapon(x)));
  // Tastenhilfe nur, wenn Zeit zum Lesen ist
  const calm = useHud(game.hud, (x) => x.mode === 'practice' || (x.alive && ['warmup', 'freeze', 'countdown'].includes(x.round?.phase ?? '')));
  const sb = useHud(game.hud, (x) => x.showScoreboard);
  const buy = useHud(game.hud, (x) => x.buyOpen);
  const nadeMenu = useHud(game.hud, (x) => x.nadeMenu);
  const result = useHud(game.hud, (x) => x.result);
  const loading = useHud(game.hud, (x) => x.loading);
  const bench = useHud(game.hud, (x) => x.bench);
  const replay = useHud(game.hud, (x) => x.replay);
  const keys = s.keys;
  if (bench)
    return (
      <div className="hud">
        {loading && (
          <LoadingScreen game={game} />
        )}
        <BenchOverlay game={game} bench={bench} />
      </div>
    );
  return (
    <div className={replay ? 'hud replaying' : 'hud'}>
      {loading && (
        <LoadingScreen game={game} />
      )}
      <Overlays game={game} />
      {aims && !scoped && (
        <CrosshairSlot game={game} follow={!!s.crosshair.follow}>
          <Crosshair c={s.crosshair} spread={spread} />
        </CrosshairSlot>
      )}
      <HitAndDamage game={game} />
      {!result && <MvpPanel game={game} />}
      {!result && <TeamIntro game={game} />}
      <div className="tl">
        <Minimap game={game} />
        {curfew && !result && <CurfewJobs game={game} />}
        {shift && !result && (
          <div className="sh-left">
            <ShiftCrew game={game} />
            <ShiftTask game={game} />
          </div>
        )}
        <VoicePanel game={game} />
        <VotePanel game={game} />
        <RadioLog game={game} />
        <NadePanel game={game} />
      </div>
      <IdleWarning game={game} />
      <RadioMenu game={game} />
      {curfew ? <CurfewBar game={game} /> : shift ? <ShiftBar game={game} /> : <RoundBar game={game} />}
      <Killfeed game={game} />
      <DamageReport game={game} />
      <Center game={game} />
      {curfew && !result && <CurfewNight game={game} />}
      {curfew && !result && <CurfewCenter game={game} />}
      {curfew && !result && <CurfewLoot game={game} />}
      {curfew && !result && <CurfewPack game={game} />}
      {curfew && !result && <CurfewMarks game={game} />}
      {shift && !result && (
        <>
          <ShiftMarks game={game} />
          <ShiftCenter game={game} />
          <ShiftUps game={game} />
          <ShiftChoice game={game} />
        </>
      )}
      <Chat game={game} />
      <Vitals game={game} />
      <Ammo game={game} />
      <PerfNet game={game} />
      <DebugPanel game={game} />
      <TrainingPanel game={game} />
      <TutorialPanel game={game} />
      <KillcamOverlay game={game} />
      <SpecCard game={game} />
      {!result && <LookCard game={game} />}
      {replay && !loading && <ReplayBar game={game} />}
      <ConnBanner game={game} />
      {sb && !result && <Scoreboard game={game} />}
      {buy && !result && <BuyMenu game={game} />}
      {nadeMenu && <NadeMenu game={game} />}
      {calm && !buy && !nadeMenu && !sb && (
        <div className="keyhint">
          {[
            ...(game.nades
              ? [
                  [keyLabel(keys.slot4), 'Granate wechseln'],
                  [keyLabel(keys.nadeMenu), 'Wurfstellen'],
                  [keyLabel(keys.nadeBack), 'Zurück zum letzten Wurf'],
                  [keyLabel(keys.nadeSave), 'Wurf speichern'],
                  [keyLabel(keys.nadeLine), 'Flugbahn an/aus'],
                  [keyLabel(keys.nadeClear), 'Aufräumen'],
                ]
              : [
                  canShop && [keyLabel(keys.buy), 'Kaufen'],
                  [keyLabel(keys.scoreboard), 'Punktetafel'],
                  [`${keyLabel(keys.chat)} / ${keyLabel(keys.teamChat)}`, 'Chat'],
                  [keyLabel(keys.radio), 'Funk'],
                  game.voice && [keyLabel(keys.voice), 'Sprechen'],
                  shift && [keyLabel(keys.use), 'Aufhelfen, Einsätze, Schränke'],
                  curfew && [keyLabel(keys.use), 'Bohren, einsteigen'],
                  curfew && [keyLabel(keys.light), 'Taschenlampe'],
                  curfew && [keyLabel(keys.gadget), 'Werkzeug wechseln'],
                ]),
            ['Esc', 'Menü'],
          ]
            .filter((x): x is string[] => !!x)
            .map(([k, t]) => (
              <span key={t}>
                <kbd>{k}</kbd> {t}
              </span>
            ))}
        </div>
      )}
      {children}
    </div>
  );
}

function BenchOverlay({ game, bench }: { game: Game; bench: NonNullable<ReturnType<Game['hud']['get']>['bench']> }) {
  const [copied, setCopied] = useState(false);
  const r = bench.result;
  if (!r)
    return (
      <div className="bench-run" data-testid="bench-run">
        <div className="bench-label">{bench.phase === 'warmup' ? 'Leistungstest: Aufwärmen …' : `Leistungstest läuft · ${Math.round(bench.progress * 100)} %`}</div>
        <div className="bench-bar">
          <i style={{ width: `${bench.progress * 100}%` }} />
        </div>
      </div>
    );
  return (
    <div className="bench-result" data-testid="bench-result">
      <h2>Leistungstest – {r.map}</h2>
      <div className="bench-grid">
        <div>
          <b>{r.avgFps}</b>
          <span>Ø FPS</span>
        </div>
        <div>
          <b>{r.low1Fps}</b>
          <span>1 % low FPS</span>
        </div>
        <div>
          <b>{r.p99Ms} ms</b>
          <span>p99 Bildzeit</span>
        </div>
        <div>
          <b>{r.maxMs} ms</b>
          <span>längstes Bild</span>
        </div>
      </div>
      <p className="muted small">
        {r.frames} Bilder in {r.seconds} s · Ø {r.avgCalls} Draw Calls · Ø {(r.avgTris / 1000).toFixed(0)}k Dreiecke · Auflösung Ø {Math.round(r.avgScale * 100)} %
        <br />
        Spielcode Ø {r.cpuAvgMs} ms · Grafikkarte {r.gpuAvgMs === null ? 'nicht messbar' : `Ø ${r.gpuAvgMs} ms`} · Bildschirm {r.hz} Hz
        <br />
        {r.load && (
          <>
            {loadText(r.load)}
            <br />
          </>
        )}
        {r.gpu} · {r.viewport} · Profil {r.profile}
      </p>
      <p className="muted small" data-testid="bench-stalls">
        {r.stallCount ? `Aussetzer: ${r.stallCount} – ${r.stalls.map((s) => `${s.ms} ms bei ${s.at} s (${s.why})`).join('; ')}` : 'Keine Aussetzer'}
      </p>
      <div className="bench-actions">
        <button
          className="btn"
          onClick={() => {
            void navigator.clipboard?.writeText(benchText(r)).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
        >
          {copied ? 'Kopiert' : 'Ergebnis kopieren'}
        </button>
        <button className="btn primary" onClick={() => void game.leave()} data-testid="bench-leave">
          Zurück zum Menü
        </button>
      </div>
    </div>
  );
}
