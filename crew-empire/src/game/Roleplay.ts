// Rollenspiel mit echten Spielern: Dienste (Polizei, Sanitäter, Mechaniker, Taxi) mit Uniform,
// Dienstwagen und Gehalt; Chat mit Hörweite; Interaktionen (Geld geben, Ausweis, Handschellen,
// Strafzettel, Festnahme, Wiederbeleben, Reparieren, Mitfahren); Notrufe mit Standort.
// Jeder Client entscheidet über sich selbst (z. B. ob er einen Strafzettel bezahlt) – es gibt
// keinen Spielleiter-Server. Deshalb: Reichweiten prüfen, Beträge begrenzen, Stummschalten möglich.
import type * as THREE from 'three';
import type { Character } from '../entities/Character';
import type { Outfit } from '../entities/CharacterModel';
import type { Vehicle, VehicleKind } from '../entities/Vehicle';
import type { Multiplayer } from '../net/Multiplayer';
import { hears, MAX_CASH, MAX_HIT, phoneNumber, SHOT_WRAP, type ActKind, type ChatChannel, type ChatCommand, type JobId, type Pose, chatRange } from '../net/Protocol';
import { JOB_INFO, type RemotePlayer } from '../net/RemotePlayer';
import type { Chat, MenuItem } from '../ui/Chat';
import { slur } from './Drunk';
import { Feed, type Post } from './Feed';
import { BILL_AMOUNTS, BILL_REASONS, decodeBill, encodeBill, MAX_OPEN_BILLS, type Bill } from './Bills';
import { GANG_PRICE, gangName, sameGang } from './Gang';
import { ILLEGAL, ITEMS, ITEM_IDS, count } from './Items';
import type { GameStateData } from './State';
import { allowedHits, canDriveBy, decodeHits, isGun, refillShots, SHOT_BURST, shotDamage, WEAPONS, weaponByIndex } from './Weapons';

export interface JobDef {
  id: JobId;
  label: string;
  icon: string;
  text: string;
  salary: number;
  car: { kind: VehicleKind; color: string } | null;
  uniform: ((o: Outfit) => Outfit) | null;
}

/** Admin-Anzug: schwarz mit Gold, gut erkennbar */
export function adminOutfit(o: Outfit): Outfit {
  return { ...o, jacket: '#121214', top: 'jacket', jacketLeather: false, shortSleeves: false, pants: '#121214', jeans: false, shorts: false, shoes: '#0c0c0c', accent: '#ffd76a', headwear: 'none', glasses: true, jewelry: 'chain' };
}

export const JOB_DEFS: Record<JobId, JobDef> = {
  civ: { id: 'civ', label: 'Zivilist', icon: '🧍', text: 'Kein Dienst: Crew, Reviere, Aufträge – dein eigenes Leben.', salary: 0, car: null, uniform: null },
  police: {
    id: 'police', label: 'Polizei', icon: '👮', salary: 180,
    text: 'Streife fahren, Notrufe annehmen, Gesuchte festnehmen. Handschellen, Strafzettel, Festnahme. Sirene: Hupe im Streifenwagen.',
    car: { kind: 'police', color: '#f4f4f4' },
    uniform: (o) => ({ ...o, jacket: '#1b2a4a', top: 'uniform', jacketLeather: false, shortSleeves: true, pants: '#141c2e', jeans: false, shorts: false, shoes: '#0d0d0d', accent: '#e8c547', headwear: 'police' }),
  },
  medic: {
    id: 'medic', label: 'Sanitäter', icon: '🚑', salary: 160,
    text: 'Bewusstlose Spieler wiederbeleben, Verletzte behandeln, Notrufe annehmen.',
    car: { kind: 'van', color: '#f2f2f2' },
    uniform: (o) => ({ ...o, jacket: '#c8102e', top: 'uniform', jacketLeather: false, shortSleeves: true, pants: '#24272e', jeans: false, shorts: false, shoes: '#111111', accent: '#ffffff', headwear: 'none' }),
  },
  mech: {
    id: 'mech', label: 'Mechaniker', icon: '🔧', salary: 120,
    text: 'Autos anderer Spieler an Ort und Stelle reparieren. Rechnung stellst du im Rollenspiel.',
    car: { kind: 'van', color: '#ff7f11' },
    uniform: (o) => ({ ...o, jacket: '#ff7f11', top: 'longsleeve', jacketLeather: false, shortSleeves: false, pants: '#3a3f47', jeans: false, shorts: false, shoes: '#1a1a1a', accent: '#ff7f11', headwear: 'cap' }),
  },
  taxi: {
    id: 'taxi', label: 'Taxifahrer', icon: '🚕', salary: 60,
    text: 'Fahr echte Spieler durch die Stadt (sie steigen bei dir ein) – oder KI-Fahrgäste.',
    car: { kind: 'taxi', color: '#ffc300' },
    uniform: (o) => ({ ...o, headwear: 'cap', accent: '#ffd23f' }),
  },
};

/** Was das Rollenspiel vom Spiel braucht */
export interface RpHost {
  readonly state: GameStateData;
  readonly player: Character;
  readonly mp: Multiplayer;
  readonly chat: Chat;
  /** eigenes Auto (Fahrer) */
  readonly car: Vehicle | null;
  /** Mitfahrer bei diesem Spieler */
  readonly riding: RemotePlayer | null;
  readonly indoors: boolean;
  readonly wanted: number;
  toast(text: string, kind?: 'info' | 'good' | 'bad' | 'level'): void;
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  sound(kind: 'cash' | 'bad' | 'click' | 'radio' | 'door' | 'punch' | 'ring' | 'sms'): void;
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
  setOutfit(o: Outfit): void;
  /** nach Dienstwechsel: Kleidung neu bestimmen (Admin-Anzug) */
  dressed(): void;
  spawnDutyCar(kind: VehicleKind, color: string): void;
  board(r: RemotePlayer): void;
  leaveRide(): void;
  arrested(byName: string): void;
  /** Menüeinträge „Geschenk geben“ für diesen Spieler */
  giftMenu(r: RemotePlayer): MenuItem[];
  gotGift(from: RemotePlayer, item: number): void;
  /** sitze ich in der Zelle? Polizei-Spieler kann entlassen */
  readonly jailed: boolean;
  freed(byName: string): void;
  /** Wohnungs-Einträge im Spielermenü (einladen, hinausbitten) */
  homeMenu(r: RemotePlayer): MenuItem[];
  homeAct(from: RemotePlayer, a: 'knock' | 'invite' | 'letIn' | 'kick', n: number): void;
  /** Handel: Einträge „Verkaufen“ und eingehende Angebote/Zahlungen */
  tradeMenu(r: RemotePlayer): MenuItem[];
  tradeAct(from: RemotePlayer, a: 'offer' | 'buy' | 'sold', n: number, near: boolean): void;
  /** Treffer von einem anderen Spieler (`shot` = Schuss statt Schlag, `head` = Kopftreffer) */
  hitBy(dmg: number, from: THREE.Vector3, shot?: boolean, head?: boolean): void;
  /** Wand zwischen zwei Punkten (draußen die Stadt, drinnen der Raum)? */
  lineBlocked(ax: number, az: number, bx: number, bz: number): boolean;
  /** Schusswaffen abnehmen (Polizei) – gibt die Namen zurück */
  seizeWeapons(): string[];
  save(): void;
}

const SALARY_EVERY = 180; // Sekunden im Dienst
const CUFF_MAX = 300;
const ESCORT_DIST = 1.4;
/** kurze Gesten enden von selbst (Sekunden) */
const TIMED_POSE: Partial<Record<Pose, number>> = { wave: 4, cheer: 5, facepalm: 3.5, yes: 3, salute: 4 };
export const DUEL_BETS = [50, 200, 500] as const;

export class Roleplay {
  job: JobId = 'civ';
  /** eigene Haltung (Emote) */
  pose: Pose = 'none';
  /** gefesselt von (Peer-ID) */
  cuffedBy: string | null = null;
  /** wird abgeführt von (Peer-ID) */
  escortBy: string | null = null;
  /** bewusstlos und wartet auf Sanitäter */
  downed = false;
  private cuffT = 0;
  private salaryT = 0;
  private lastHit = new Map<string, number>();
  /** je Spieler: Schusszähler bei der letzten angenommenen Treffermeldung, Zeit und Feuerraten-Guthaben */
  private shotUsed = new Map<string, { n: number; t: number; tokens: number }>();
  private wantedSeen = new Map<string, number>();
  private callAt: { x: number; z: number } | null = null;
  private ownOutfit: Outfit | null = null;
  private duels = new Map<string, { bet: number; until: number }>();
  /** Telefonat: wählt (out), klingelt bei mir (in), verbunden (on) */
  call: { id: string; name: string; state: 'out' | 'in' | 'on'; t: number } | null = null;
  private ringT = 0;
  /** offene Rechnungen an mich */
  readonly bills: Bill[] = [];
  /** von mir gestellte Rechnungen: Peer-ID → Beträge */
  private issued = new Map<string, number[]>();
  private poseSeen: Pose = 'none';
  private poseT = 0;
  /** Birdy: Posts aller Spieler */
  readonly feed = new Feed();
  /** neuer Post von jemand anderem */
  onPost: ((p: Post) => void) | null = null;
  /** Rollen/Bewerbungen geändert (Handy neu zeichnen) */
  onStaffChange: (() => void) | null = null;
  /** Alkoholpegel (setzt das Spiel) – fürs Lallen */
  drunk = 0;

  constructor(private h: RpHost) {
    const mp = h.mp;
    mp.onChat = (from, ch, tx, at) => this.heard(from, ch, tx, at);
    mp.onAct = (from, a, n) => this.acted(from, a, n);
    mp.onJoin = (p) => h.chat.add('sys', ` ist in die Stadt gekommen`, p.name);
    mp.onLeave = (p) => {
      h.chat.add('sys', ` hat die Stadt verlassen`, p.name);
      if (p.id === this.cuffedBy) this.uncuff();
      if (p.id === this.call?.id) this.endCall('Verbindung getrennt');
      this.shotUsed.delete(p.id);
    };
    mp.onStaffNotice = (tx, k) => { h.toast(tx, k); h.sound(k === 'bad' ? 'bad' : 'sms'); };
    mp.onStaff = () => {
      // Rolle entzogen, während ich im Dienst bin: Dienst beenden
      if ((this.job === 'police' || this.job === 'medic') && !mp.mayWork(this.job)) this.setJob('civ');
      this.onStaffChange?.();
    };
    mp.onCallTalk = (from, tx) => {
      if (this.call?.state !== 'on' || this.call.id !== from.id) return;
      h.chat.add('whisper', `: ${tx}`, `📞 ${from.name}`);
    };
  }

  get cuffed(): boolean {
    return !!this.cuffedBy;
  }

  // ---------------------------------------------------------------- Dienst

  setJob(j: JobId): void {
    if (j === this.job) return;
    const h = this.h;
    if (!h.mp.mayWork(j)) {
      const where = j === 'police' ? 'im Polizeirevier' : 'im Krankenhaus';
      const app = h.mp.staff.myApp();
      h.toast(app && app.job === j && app.status === 'open'
        ? `Deine Bewerbung als ${JOB_DEFS[j].label} wird noch geprüft.`
        : `${JOB_DEFS[j].label}: nur nach angenommener Bewerbung – bewirb dich am Empfang ${where}.`, 'bad');
      return;
    }
    if (this.job !== 'civ' && this.ownOutfit) { h.setOutfit(this.ownOutfit); this.ownOutfit = null; }
    this.job = j;
    this.salaryT = 0;
    const def = JOB_DEFS[j];
    if (def.uniform) {
      this.ownOutfit = h.state.outfit ? { ...h.state.outfit } : null;
      if (this.ownOutfit) h.setOutfit(def.uniform(this.ownOutfit));
    }
    h.dressed();
    if (j === 'civ') h.toast('Dienst beendet', 'info');
    else {
      h.toast(`${def.icon} Dienst als ${def.label} angetreten`, 'good');
      if (h.mp.online) h.mp.chat('radio', `${def.label} ${h.state.playerName} ist im Dienst.`, h.player.position);
    }
  }

  /** Kleidung geändert (Editor): im Dienst die Uniform darüber behalten */
  outfitChanged(o: Outfit): Outfit {
    const def = JOB_DEFS[this.job];
    if (!def.uniform) return o;
    this.ownOutfit = { ...o };
    return def.uniform(o);
  }

  dutyCar(): void {
    const c = JOB_DEFS[this.job].car;
    if (c) this.h.spawnDutyCar(c.kind, c.color);
  }

  /** Anzahl Spieler in einem Dienst (inkl. mir) */
  onDuty(j: JobId): number {
    let n = this.job === j ? 1 : 0;
    for (const r of this.h.mp.remotes.values()) if (r.state.job === j) n++;
    return n;
  }

  // ---------------------------------------------------------------- Chat

  command(c: ChatCommand): void {
    const h = this.h;
    if (c.kind === 'emote') {
      if (this.cuffed && c.pose !== 'cuffed') { h.chat.add('sys', 'Mit Handschellen geht das nicht.'); return; }
      this.pose = this.pose === c.pose ? 'none' : c.pose;
      return;
    }
    if (c.kind !== 'chat') return;
    const me = h.state.playerName;
    if (c.ch === 'post' || c.ch === 'dark') { this.post(c.tx, c.ch === 'dark'); return; }
    if (c.ch === 'group') {
      const g = h.state.gang;
      if (!g) { h.chat.add('sys', 'Du bist in keiner Gang (Handy → Gang).'); return; }
      h.chat.add('ooc', `: ${c.tx}`, `[${g.name}] ${me}`);
      h.mp.chat('group', c.tx, h.player.position);
      return;
    }
    if (c.ch === 'say' || c.ch === 'shout' || c.ch === 'whisper') c = { ...c, tx: slur(c.tx, this.drunk) };
    if (c.ch === 'radio' && this.job === 'civ') { h.chat.add('sys', 'Funk gibt es nur im Dienst (Handy → Dienst).'); return; }
    if (!h.mp.online && c.ch !== 'roll' && c.ch !== 'me' && c.ch !== 'do') { h.chat.add('sys', 'Niemand hört dich – keine Verbindung zu anderen Spielern.'); }
    this.line(c.ch, me, c.tx, this.job, true);
    const partner = this.call?.state === 'on' ? h.mp.byId(this.call.id) : null;
    if (partner && (c.ch === 'say' || c.ch === 'shout' || c.ch === 'whisper')) h.mp.callTalk(partner, c.tx);
    if (c.ch === 'call') h.toast('📞 Notruf abgesetzt – Polizei & Sanitäter haben deinen Standort', 'info');
    h.mp.chat(c.ch, c.tx, h.player.position);
  }

  private line(ch: ChatChannel, name: string, tx: string, job: JobId, self = false): void {
    const c = this.h.chat;
    switch (ch) {
      case 'say': c.add(self ? 'self' : 'say', `: ${tx}`, name); break;
      case 'shout': c.add('shout', ` schreit: ${tx}`, name); break;
      case 'whisper': c.add('whisper', ` flüstert: ${tx}`, name); break;
      case 'me': c.add('me', `* ${name} ${tx}`); break;
      case 'do': c.add('do', `* ${tx} (( ${name} ))`); break;
      case 'ooc': c.add('ooc', `: ${tx}`, `[OOC] ${name}`); break;
      case 'radio': c.add('radio', `: ${tx}`, `[Funk ${JOB_INFO[job].label}] ${name}`); break;
      case 'roll': c.add('roll', ` würfelt ${tx.replace('/', ' von ')}`, `🎲 ${name}`); break;
      case 'call': c.add('call', `: ${tx}`, `📞 NOTRUF von ${name}`); break;
      case 'post': case 'dark': case 'group': break; // Birdy-App bzw. eigene Zeile
    }
  }

  /** Birdy-Post absetzen. null = ok, sonst Hinweis */
  post(tx: string, dark: boolean): string | null {
    const h = this.h;
    const text = tx.trim().slice(0, 140);
    if (!text) return 'Schreib erst etwas.';
    const now = performance.now();
    const wait = this.feed.wait(now);
    if (wait) return `Noch ${wait} s bis zum nächsten Post.`;
    if (!h.mp.online) return 'Keine Verbindung – niemand würde deinen Post sehen.';
    this.feed.posted(now);
    this.feed.add('me', dark ? 'Anonym' : h.state.playerName, text, dark, true);
    h.mp.chat(dark ? 'dark' : 'post', text, h.player.position);
    return null;
  }

  private heard(from: RemotePlayer, ch: ChatChannel, tx: string, at: { x: number; z: number }): void {
    const h = this.h;
    const p = h.player.position;
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (!hears(ch, this.job, from.state.job, d)) return;
    if (ch === 'group') {
      const g = h.state.gang;
      if (!g || !sameGang(g.name, from.state.g)) return;
      h.chat.add('ooc', `: ${tx}`, `[${g.name}] ${from.name}`);
      h.sound('radio');
      return;
    }
    if (ch === 'post' || ch === 'dark') {
      const p = this.feed.add(from.id, ch === 'dark' ? 'Anonym' : from.name, tx, ch === 'dark', false);
      if (p) this.onPost?.(p);
      return;
    }
    // Hörweite gilt nur im selben Raum (Wohnungen liegen alle am selben Ort)
    if (!from.sameRoom && chatRange(ch) !== Infinity) return;
    this.line(ch, from.name, tx, from.state.job);
    if (ch === 'say' || ch === 'shout' || ch === 'whisper') from.say(tx, ch);
    else if (ch === 'me') from.say(`* ${tx}`, 'me');
    else if (ch === 'do') from.say(`* ${tx}`, 'do');
    else if (ch === 'roll') from.say(`🎲 ${tx.replace('/', ' von ')}`, 'roll');
    if (ch === 'radio') h.sound('radio');
    if (ch === 'call') {
      h.sound('bad');
      this.callAt = { x: at.x, z: at.z };
      h.setWaypoint(this.callAt, `📞 Notruf von ${from.name} – GPS gesetzt`);
    }
  }

  // ---------------------------------------------------------------- Interaktion

  /** Menü für einen Spieler zu Fuß in der Nähe */
  openMenu(r: RemotePlayer): void {
    const h = this.h;
    const s = r.state;
    const items: MenuItem[] = [];
    const cash = h.state.cash;
    for (const n of [50, 200, 1000]) items.push({ label: `💵 ${n} $ geben`, disabled: cash < n, run: () => this.giveCash(r, n) });
    items.push(...h.homeMenu(r));
    items.push(...h.tradeMenu(r));
    const gang = h.state.gang;
    if (gang?.leader && !sameGang(gang.name, s.g)) items.push({ label: `🏴 In „${gang.name}“ aufnehmen`, run: () => { h.mp.act(r, 'ginvite'); h.toast(`Einladung in „${gang.name}“ an ${r.name} geschickt`); } });
    if (gang?.leader && sameGang(gang.name, s.g)) items.push({ label: `🚪 Aus „${gang.name}“ werfen`, danger: true, run: () => { h.mp.act(r, 'gkick'); this.gangSay(`${r.name} wurde aus der Gang geworfen.`); } });
    items.push({ label: '🎲 Würfelduell um Geld …', disabled: cash < DUEL_BETS[0], run: () => h.chat.menu(`🎲 Würfelduell mit ${r.name}`, 'Beide würfeln zwei Würfel – die höhere Summe gewinnt den Einsatz', DUEL_BETS.map((b) => ({ label: `🎲 um ${b} $`, disabled: h.state.cash < b, run: () => this.duel(r, b) }))) });
    items.push(...h.giftMenu(r));
    items.push({ label: '🧾 Rechnung stellen …', run: () => this.billMenu(r) });
    items.push({ label: '🪪 Ausweis zeigen', run: () => { h.mp.act(r, 'id'); h.chat.add('me', `* ${h.state.playerName} zeigt ${r.name} den Ausweis.`); } });
    if (this.job === 'police' && s.j) {
      items.push({ label: '🔓 Aus der Haft entlassen', run: () => { h.mp.act(r, 'free'); h.chat.add('me', `* ${h.state.playerName} schließt die Zelle auf und lässt ${r.name} gehen.`); } });
    }
    if (this.job === 'police') {
      const mine = s.pose === 'cuffed';
      items.push({ label: mine ? '🔓 Handschellen abnehmen' : '🔒 Handschellen anlegen', run: () => this.police(r, mine ? 'uncuff' : 'cuff') });
      if (mine) {
        items.push({ label: '🚶 Abführen (folgt dir, steigt mit ein)', run: () => this.police(r, 'escort') });
        items.push({ label: '🚔 Festnehmen (ins Revier)', danger: true, run: () => this.police(r, 'arrest') });
      }
      items.push({ label: '🔍 Durchsuchen', disabled: s.pose !== 'cuffed' && s.pose !== 'handsup', run: () => { h.mp.act(r, 'frisk'); h.chat.add('me', `* ${h.state.playerName} tastet ${r.name} ab und durchsucht die Taschen.`); } });
      items.push({ label: '🍺 Alkoholtest', run: () => { h.mp.act(r, 'breath'); h.chat.add('me', `* ${h.state.playerName} hält ${r.name} ein Alkoholtestgerät hin.`); } });
      for (const n of [100, 300, 750]) items.push({ label: `🧾 Strafzettel ${n} $`, run: () => { h.mp.act(r, 'fine', n); h.chat.add('sys', `Strafzettel über ${n} $ an ${r.name} ausgestellt.`); } });
    }
    if (this.job === 'medic') {
      items.push({ label: '💉 Wiederbeleben', disabled: !s.ko, run: () => this.medic(r, 'revive') });
      items.push({ label: '🩹 Behandeln (+Leben)', disabled: s.ko || s.hp >= 0.98, run: () => this.medic(r, 'heal') });
    }
    items.push({ label: r.muted ? '🔊 Nicht mehr stumm' : '🔇 Stummschalten / blockieren', run: () => { h.mp.mute(r, !r.muted); h.toast(r.muted ? `${r.name} stumm geschaltet` : `${r.name} wieder hörbar`); } });
    const ji = JOB_INFO[s.job];
    h.chat.menu(`${ji.icon} ${r.name}`, `${ji.label}${s.ko ? ' · bewusstlos' : ''}${s.pose === 'cuffed' ? ' · gefesselt' : ''}${this.job === 'police' && s.w ? ' · gesucht ' + '★'.repeat(s.w) : ''}`, items);
  }

  /** Menü für das Auto eines Spielers */
  openCarMenu(r: RemotePlayer): void {
    const h = this.h;
    const items: MenuItem[] = [
      { label: '🚪 Mitfahren', disabled: this.cuffed, run: () => h.board(r) },
    ];
    if (this.job === 'mech') items.push({ label: `🔧 Reparieren (${Math.round((r.state.car?.hp ?? 1) * 100)} %)`, disabled: (r.state.car?.hp ?? 1) > 0.99, run: () => this.repair(r) });
    h.chat.menu(`🚗 ${r.name}`, 'Auto eines Spielers', items);
  }

  private duel(r: RemotePlayer, bet: number): void {
    const h = this.h;
    if (h.state.cash < bet) return;
    this.duels.set(r.id, { bet, until: performance.now() + 45_000 });
    h.mp.act(r, 'duel', bet);
    this.command({ kind: 'chat', ch: 'me', tx: `fordert ${r.name} zu einem Würfelduell um ${bet} $ heraus.` });
  }

  /** Herausforderung annehmen: ich würfle für beide und melde das Ergebnis */
  private duelAsked(from: RemotePlayer, bet: number): void {
    const h = this.h;
    h.chat.ask('🎲 Würfelduell', `${from.name} fordert dich heraus: wer höher würfelt, gewinnt ${bet} $.`, 'Annehmen', 'Ablehnen', (ok) => {
      if (!ok || h.state.cash < bet) {
        if (ok) h.toast('Nicht genug Bargeld', 'bad');
        h.mp.act(from, 'duelRes', 0);
        return;
      }
      const d = () => 1 + Math.floor(Math.random() * 6);
      let a = 0, b = 0;
      do { a = d() + d(); b = d() + d(); } while (a === b);
      const theyWin = a > b;
      h.state.cash += theyWin ? -bet : bet;
      h.mp.act(from, 'duelRes', bet * 2 + (theyWin ? 1 : 0));
      const me = h.state.playerName;
      this.command({ kind: 'chat', ch: 'do', tx: `🎲 Würfelduell um ${bet} $: ${from.name} ${a} – ${me} ${b} → ${theyWin ? from.name : me} gewinnt!` });
      h.sound(theyWin ? 'bad' : 'cash');
      h.toast(theyWin ? `🎲 Verloren: −${bet} $` : `🎲 Gewonnen: +${bet} $`, theyWin ? 'bad' : 'good');
      h.save();
    }, 25);
  }

  private duelResult(from: RemotePlayer, n: number): void {
    const h = this.h;
    const d = this.duels.get(from.id);
    if (!d || performance.now() > d.until) return;
    this.duels.delete(from.id);
    if (n === 0) { h.chat.add('sys', `${from.name} hat das Würfelduell abgelehnt.`); return; }
    if (Math.floor(n / 2) !== d.bet) return;
    const win = n % 2 === 1;
    h.state.cash = Math.max(0, h.state.cash + (win ? d.bet : -d.bet));
    h.sound(win ? 'cash' : 'bad');
    h.toast(win ? `🎲 Gewonnen: +${d.bet} $` : `🎲 Verloren: −${d.bet} $`, win ? 'good' : 'bad');
    h.save();
  }

  // ---------------------------------------------------------------- Telefon

  /** anrufen (über jede Entfernung, solange beide online sind) */
  dial(r: RemotePlayer): string | null {
    const h = this.h;
    if (this.call) return 'Du telefonierst schon.';
    if (r.muted) return 'Du hast diesen Spieler blockiert.';
    this.call = { id: r.id, name: r.name, state: 'out', t: performance.now() };
    this.ringT = 0;
    h.mp.act(r, 'ring');
    this.pose = 'phone';
    return null;
  }

  private ringing(from: RemotePlayer): void {
    const h = this.h;
    if (this.call || this.downed) { h.mp.act(from, 'hangup', 1); return; }
    this.call = { id: from.id, name: from.name, state: 'in', t: performance.now() };
    this.ringT = 0;
    h.sound('ring');
    h.chat.ask('📞 Anruf', `${from.name} (${phoneNumber(from.id)}) ruft dich an.`, 'Annehmen', 'Ablehnen', (ok) => {
      if (this.call?.id !== from.id || this.call.state !== 'in') return;
      if (!ok) { this.hangUp(); return; }
      this.call = { ...this.call, state: 'on', t: performance.now() };
      h.mp.act(from, 'pickup');
      this.pose = 'phone';
      h.toast(`📞 Verbunden mit ${from.name} – sprich einfach im Chat`, 'good');
    }, 25);
  }

  /** selbst auflegen */
  hangUp(): void {
    const c = this.call;
    if (!c) return;
    const r = this.h.mp.byId(c.id);
    if (r) this.h.mp.act(r, 'hangup');
    this.endCall('Aufgelegt');
  }

  private endCall(text: string): void {
    this.call = null;
    if (this.pose === 'phone') this.pose = 'none';
    this.h.toast(`📞 ${text}`, 'info');
  }

  // ---------------------------------------------------------------- Überweisung & Gang

  /** Geld an einen Spieler überweisen (ohne Nähe). null = ok, sonst Hinweis */
  wire(r: RemotePlayer, n: number): string | null {
    const h = this.h;
    const amount = Math.floor(n);
    if (!(amount >= 1 && amount <= MAX_CASH)) return `Betrag zwischen 1 und ${MAX_CASH.toLocaleString('de-DE')} $`;
    if (h.state.cash < amount) return 'Nicht genug Geld auf dem Konto.';
    h.state.cash -= amount;
    h.mp.act(r, 'wire', amount);
    h.sound('cash');
    h.chat.add('sys', `Du hast ${r.name} ${amount} $ überwiesen.`);
    h.save();
    return null;
  }

  /** Gang gründen. null = ok, sonst Hinweis */
  foundGang(name: string, color: string): string | null {
    const h = this.h;
    const n = gangName(name);
    if (!n) return 'Name: 3–20 Zeichen (Buchstaben, Ziffern, Leerzeichen, - . & \')';
    if (h.state.cash < GANG_PRICE) return `Gründen kostet ${GANG_PRICE} $.`;
    for (const r of h.mp.remotes.values()) if (sameGang(r.state.g, n)) return `„${r.state.g}“ gibt es schon.`;
    h.state.cash -= GANG_PRICE;
    h.state.gang = { name: n, color, leader: true };
    h.save();
    h.toast(`🏴 „${n}“ gegründet – lade Leute über ihr Spielermenü ein`, 'good');
    return null;
  }

  leaveGang(): void {
    const h = this.h;
    const g = h.state.gang;
    if (!g) return;
    this.gangSay(g.leader ? 'hat die Gang aufgelöst (Chef weg).' : 'hat die Gang verlassen.');
    h.state.gang = null;
    h.save();
  }

  /** Mitglieder online (ohne mich) */
  gangMembers(): RemotePlayer[] {
    const g = this.h.state.gang;
    if (!g) return [];
    return [...this.h.mp.remotes.values()].filter((r) => sameGang(r.state.g, g.name));
  }

  // ---------------------------------------------------------------- Rechnungen

  private billMenu(r: RemotePlayer): void {
    const h = this.h;
    const first: Record<JobId, number> = { civ: 7, police: 4, medic: 1, mech: 0, taxi: 2 };
    const order = [first[this.job], ...BILL_REASONS.map((_, i) => i).filter((i) => i !== first[this.job])];
    h.chat.menu(`🧾 Rechnung an ${r.name}`, 'Wofür?', order.map((ri) => ({
      label: BILL_REASONS[ri],
      run: () => h.chat.menu(`🧾 ${BILL_REASONS[ri]} · ${r.name}`, 'Wie viel?', BILL_AMOUNTS.map((n) => ({
        label: `${n.toLocaleString('de-DE')} $`,
        run: () => {
          h.mp.act(r, 'bill', encodeBill(n, ri));
          const list = this.issued.get(r.id) ?? [];
          list.push(n);
          this.issued.set(r.id, list.slice(-MAX_OPEN_BILLS));
          h.chat.add('sys', `Rechnung über ${n} $ (${BILL_REASONS[ri]}) an ${r.name} gestellt.`);
        },
      }))),
    })));
  }

  /** offene Rechnung bezahlen. null = ok, sonst Hinweis */
  payBill(i: number): string | null {
    const h = this.h;
    const b = this.bills[i];
    if (!b) return 'Rechnung nicht gefunden.';
    const r = h.mp.byId(b.from);
    if (!r) return `${b.name} ist gerade nicht online.`;
    if (h.state.cash < b.amount) return 'Nicht genug Geld.';
    h.state.cash -= b.amount;
    h.mp.act(r, 'billPaid', b.amount);
    this.bills.splice(i, 1);
    h.sound('cash');
    h.chat.add('sys', `Rechnung von ${b.name} bezahlt: ${b.amount} $ (${b.reason}).`);
    h.save();
    return null;
  }

  declineBill(i: number): void {
    const b = this.bills[i];
    if (!b) return;
    const r = this.h.mp.byId(b.from);
    if (r) this.h.mp.act(r, 'billNo', b.amount);
    this.bills.splice(i, 1);
  }

  private takeIssued(from: RemotePlayer, n: number): boolean {
    const list = this.issued.get(from.id);
    const k = list ? list.indexOf(n) : -1;
    if (!list || k < 0) return false;
    list.splice(k, 1);
    return true;
  }

  private gangSay(tx: string): void {
    const h = this.h;
    if (!h.state.gang) return;
    h.chat.add('ooc', tx, `[${h.state.gang.name}] ${h.state.playerName}`);
    h.mp.chat('group', tx, h.player.position);
  }

  private giveCash(r: RemotePlayer, n: number): void {
    const h = this.h;
    if (h.state.cash < n) return;
    h.state.cash -= n;
    h.mp.act(r, 'cash', n);
    h.sound('cash');
    h.chat.add('sys', `Du hast ${r.name} ${n} $ gegeben.`);
    h.save();
  }

  private police(r: RemotePlayer, a: 'cuff' | 'uncuff' | 'escort' | 'arrest'): void {
    const h = this.h;
    h.mp.act(r, a);
    const me = h.state.playerName;
    const text = { cuff: `legt ${r.name} Handschellen an.`, uncuff: `nimmt ${r.name} die Handschellen ab.`, escort: `führt ${r.name} ab.`, arrest: `nimmt ${r.name} fest.` }[a];
    h.mp.chat('me', text, h.player.position);
    h.chat.add('me', `* ${me} ${text}`);
    if (a === 'arrest') h.reward(40, 150 + r.state.w * 100, r.position);
  }

  private medic(r: RemotePlayer, a: 'revive' | 'heal'): void {
    const h = this.h;
    h.mp.act(r, a);
    const text = a === 'revive' ? `belebt ${r.name} wieder.` : `verbindet die Wunden von ${r.name}.`;
    h.mp.chat('me', text, h.player.position);
    h.chat.add('me', `* ${h.state.playerName} ${text}`);
    h.reward(a === 'revive' ? 30 : 10, a === 'revive' ? 150 : 40, r.position);
  }

  private repair(r: RemotePlayer): void {
    const h = this.h;
    h.mp.act(r, 'repair');
    const text = `repariert das Auto von ${r.name}.`;
    h.mp.chat('me', text, h.player.position);
    h.chat.add('me', `* ${h.state.playerName} ${text}`);
    h.reward(15, 120, r.position);
  }

  /** Schlag auf einen anderen Spieler */
  punch(r: RemotePlayer, dmg: number): void {
    this.h.mp.act(r, 'hit', Math.min(MAX_HIT, dmg));
  }

  /** Eingehende Aktion – ich entscheide über mich selbst */
  private acted(from: RemotePlayer, a: ActKind, n: number): void {
    const h = this.h;
    const me = h.player.position;
    const d = from.position.distanceTo(me);
    const near = d < 6 && from.sameRoom;
    switch (a) {
      case 'knock': case 'invite': case 'letIn': case 'kick':
        h.homeAct(from, a, n);
        return;
      case 'breath': {
        if (from.state.job !== 'police' || !near) return;
        const pm = (this.drunk * 1.1).toFixed(1).replace('.', ',');
        this.command({ kind: 'chat', ch: 'do', tx: `Alkoholtest: ${pm} ‰${this.drunk >= 0.45 ? ' – über dem Limit!' : ''}` });
        return;
      }
      case 'ring':
        this.ringing(from);
        return;
      case 'pickup':
        if (this.call?.id !== from.id || this.call.state !== 'out') return;
        this.call = { ...this.call, state: 'on', t: performance.now() };
        this.pose = 'phone';
        h.toast(`📞 ${from.name} hat abgehoben – sprich einfach im Chat`, 'good');
        return;
      case 'hangup':
        if (this.call?.id !== from.id) return;
        this.endCall(n === 1 ? `${from.name} ist gerade besetzt` : this.call.state === 'out' ? `${from.name} hat abgelehnt` : `${from.name} hat aufgelegt`);
        return;
      case 'bill': {
        const b = decodeBill(n);
        if (!b || !near) return;
        const bill: Bill = { from: from.id, name: from.name, amount: b.amount, reason: b.reason, at: Date.now() };
        const job = JOB_DEFS[from.state.job];
        h.sound('sms');
        h.chat.ask('🧾 Rechnung', `${from.name}${from.state.job !== 'civ' ? ` (${job.label})` : ''}: ${b.reason} – ${b.amount.toLocaleString('de-DE')} $`, `Bezahlen`, 'Später', (ok) => {
          this.bills.push(bill);
          while (this.bills.length > MAX_OPEN_BILLS) this.bills.shift();
          if (ok) {
            const err = this.payBill(this.bills.length - 1);
            if (err) h.toast(`🧾 ${err} Die Rechnung liegt im Handy (Konto).`, 'bad');
          } else h.toast('🧾 Rechnung liegt im Handy unter Konto', 'info');
        });
        return;
      }
      case 'billPaid':
        if (n <= 0 || !this.takeIssued(from, n)) return;
        h.state.cash += n;
        h.sound('cash');
        h.toast(`🧾 ${from.name} hat deine Rechnung bezahlt: +${n.toLocaleString('de-DE')} $`, 'good');
        h.save();
        return;
      case 'billNo':
        if (!this.takeIssued(from, n)) return;
        h.chat.add('sys', `${from.name} hat deine Rechnung über ${n} $ abgelehnt.`);
        return;
      case 'frisk': {
        if (!near || from.state.job !== 'police' || !(this.cuffed || this.pose === 'handsup')) return;
        const bag = h.state.items;
        const found = ITEM_IDS.filter((id) => count(bag, id) > 0).map((id) => `${count(bag, id)}× ${ITEMS[id].name}`);
        const ars = h.state.arsenal;
        const guns = ars.owned.filter(isGun);
        for (const id of ars.owned) found.push(`${WEAPONS[id].icon} ${WEAPONS[id].name}${isGun(id) ? ` (${ars.ammo[id] ?? 0} Schuss)` : ''}`);
        const bad = Math.min(999, ILLEGAL.reduce((k, id) => k + count(bag, id), 0));
        this.command({ kind: 'chat', ch: 'do', tx: `Durchsuchung${guns.length ? ' – WAFFEN' : ''}${bad ? ' – VERBOTENES' : ''}: ${found.length ? found.join(', ') : 'nichts dabei'} · ${h.state.cash.toLocaleString('de-DE')} $` });
        h.mp.act(from, 'friskRes', bad + guns.length * 1000);
        return;
      }
      case 'friskRes': {
        if (this.job !== 'police' || !near) return;
        const bad = n % 1000, guns = Math.floor(n / 1000);
        if (n <= 0) { h.toast(`🔍 ${from.name}: nichts Verbotenes, keine Waffen`, 'info'); return; }
        const what = [bad ? `${bad} verbotene Sache${bad === 1 ? '' : 'n'} (Dietrich / Schmuggelware)` : '', guns ? `${guns} Schusswaffe${guns === 1 ? '' : 'n'}` : ''].filter(Boolean).join(' und ');
        h.chat.ask('🔍 Gefunden', `${from.name} hat ${what} dabei.`, 'Beschlagnahmen', 'Lassen', (ok) => {
          if (!ok || !h.mp.byId(from.id)) return;
          h.mp.act(from, 'seize');
          h.chat.add('me', `* ${h.state.playerName} beschlagnahmt ${guns ? 'die Waffen' : ''}${guns && bad ? ' und ' : ''}${bad ? 'die verbotenen Sachen' : ''} von ${from.name}.`);
          h.reward(15 * (bad + guns * 2), 40 * Math.min(bad, 10) + 120 * guns, from.position);
        });
        return;
      }
      case 'seize': {
        if (!near || from.state.job !== 'police' || !(this.cuffed || this.pose === 'handsup')) return;
        const bag = h.state.items;
        const gone = ILLEGAL.filter((id) => count(bag, id) > 0).map((id) => { const k = count(bag, id); delete bag[id]; return `${k}× ${ITEMS[id].name}`; });
        gone.push(...h.seizeWeapons());
        if (!gone.length) return;
        this.command({ kind: 'chat', ch: 'do', tx: `Beschlagnahmt: ${gone.join(', ')}` });
        h.toast('🔍 Die Polizei hat deine verbotenen Sachen und Schusswaffen beschlagnahmt', 'bad');
        h.save();
        return;
      }
      case 'wire':
        if (n <= 0) return;
        h.state.cash += n;
        h.sound('cash');
        h.toast(`📲 Überweisung von ${from.name}: ${n.toLocaleString('de-DE')} $`, 'good');
        h.chat.add('sys', `Überweisung von ${from.name}: ${n} $`);
        h.save();
        return;
      case 'ginvite':
        if (!from.state.g || !from.state.gl || !near) return;
        if (h.state.gang && sameGang(h.state.gang.name, from.state.g)) return;
        h.chat.ask('🏴 Gang', `${from.name} will dich in „${from.state.g}“ aufnehmen.${h.state.gang ? ` Du verlässt dafür „${h.state.gang.name}“.` : ''}`, 'Beitreten', 'Ablehnen', (ok) => {
          if (!ok) return;
          const name = gangName(from.state.g);
          if (!name) return;
          h.state.gang = { name, color: from.state.gc, leader: false };
          h.save();
          h.toast(`🏴 Willkommen bei „${name}“ – Gang-Chat mit /g`, 'good');
          this.gangSay('ist der Gang beigetreten.');
        });
        return;
      case 'gkick':
        if (!from.state.gl || !h.state.gang || !sameGang(h.state.gang.name, from.state.g)) return;
        h.toast(`🏴 ${from.name} hat dich aus „${h.state.gang.name}“ geworfen`, 'bad');
        h.state.gang = null;
        h.save();
        return;
      case 'duel':
        if (!near || n < DUEL_BETS[0] || n > DUEL_BETS[DUEL_BETS.length - 1]) return;
        this.duelAsked(from, n);
        return;
      case 'duelRes':
        this.duelResult(from, n);
        return;
      case 'offer': case 'buy': case 'sold':
        h.tradeAct(from, a, n, near);
        return;
      case 'cash':
        if (n <= 0) return;
        h.state.cash += n;
        h.sound('cash');
        h.toast(`💵 ${from.name} hat dir ${n} $ gegeben`, 'good');
        h.chat.add('sys', `${from.name} hat dir ${n} $ gegeben.`);
        h.save();
        return;
      case 'gift':
        if (!near || d > 5) return;
        h.gotGift(from, n);
        return;
      case 'free':
        if (from.state.job !== 'police' || !h.jailed) return;
        h.freed(from.name);
        return;
      case 'id':
        h.chat.add('do', `🪪 Ausweis: ${from.name} · ${JOB_INFO[from.state.job].label}`);
        return;
      case 'hit': {
        if (!near || d > 4 || !h.player.alive || h.indoors) return;
        const now = performance.now();
        if (now - (this.lastHit.get(from.id) ?? 0) < 300) return;
        this.lastHit.set(from.id, now);
        h.hitBy(Math.min(MAX_HIT, n), from.position);
        return;
      }
      case 'shot': {
        // Der Schütze meldet nur Treffer – Schaden, Reichweite, Sicht und Feuerrate prüfe ich selbst
        const wid = weaponByIndex(from.state.wp);
        const sh = from.state.sh;
        const used = this.shotUsed.get(from.id);
        if (!from.sameRoom || !isGun(wid) || !sh || !used || !h.player.alive) return;
        if (from.car && !canDriveBy(wid)) return;
        const fired = Math.min(60, (sh[0] - used.n + SHOT_WRAP) % SHOT_WRAP);
        const now = performance.now();
        const tokens = refillShots(wid, used.tokens, (now - used.t) / 1000);
        used.t = now;
        used.tokens = tokens;
        const { hits, heads } = decodeHits(n);
        const ok = Math.min(hits, allowedHits(wid, fired, tokens));
        if (ok <= 0) return;
        const fp = from.position, raw = from.state.p;
        if (h.lineBlocked(fp.x, fp.z, me.x, me.z) && h.lineBlocked(raw[0], raw[2], me.x, me.z)) return;
        used.n = sh[0];
        used.tokens = tokens - Math.min(fired, Math.ceil(ok / WEAPONS[wid].pellets));
        const dmg = shotDamage(wid, ok, Math.min(heads, ok), d);
        if (dmg > 0) h.hitBy(dmg, fp, true, heads > 0);
        return;
      }
      case 'cuff':
        if (!near || from.state.job !== 'police') return;
        this.cuffedBy = from.id;
        this.escortBy = null;
        this.cuffT = 0;
        this.pose = 'cuffed';
        h.sound('door');
        h.toast(`🔒 ${from.name} hat dir Handschellen angelegt`, 'bad');
        return;
      case 'uncuff':
        if (from.id !== this.cuffedBy) return;
        this.uncuff();
        h.toast(`🔓 ${from.name} hat die Handschellen abgenommen`, 'good');
        return;
      case 'escort':
        if (from.id !== this.cuffedBy) return;
        this.escortBy = this.escortBy === from.id ? null : from.id;
        h.toast(this.escortBy ? `${from.name} führt dich ab` : `${from.name} lässt dich los`, 'info');
        return;
      case 'arrest':
        if (from.id !== this.cuffedBy) return;
        this.uncuff();
        h.arrested(from.name);
        return;
      case 'fine':
        if (!near || from.state.job !== 'police' || n <= 0) return;
        h.chat.ask('🧾 Strafzettel', `${from.name} (Polizei) verlangt ${n} $.`, `Bezahlen (${n} $)`, 'Ablehnen', (ok) => {
          if (ok && h.state.cash >= n) {
            h.state.cash -= n;
            h.mp.act(from, 'finePaid', n);
            h.sound('cash');
            h.chat.add('sys', `Strafzettel über ${n} $ bezahlt.`);
            h.save();
          } else {
            h.mp.act(from, 'fineNo', n);
            h.chat.add('sys', ok ? 'Nicht genug Geld für den Strafzettel.' : 'Strafzettel abgelehnt.');
          }
        });
        return;
      case 'finePaid':
        h.chat.add('sys', `${from.name} hat den Strafzettel (${n} $) bezahlt. Provision: ${Math.round(n * 0.25)} $`);
        h.reward(10, Math.round(Math.min(n, 750) * 0.25), from.position);
        return;
      case 'fineNo':
        h.chat.add('sys', `${from.name} hat den Strafzettel abgelehnt.`);
        return;
      case 'revive':
        if (!near || from.state.job !== 'medic' || h.player.alive) return;
        this.downed = false;
        h.player.revive(0.6);
        document.getElementById('ko-screen')!.classList.add('hidden');
        h.toast(`💉 ${from.name} hat dich wiederbelebt`, 'good');
        return;
      case 'heal':
        if (!near || from.state.job !== 'medic') return;
        h.player.heal(60);
        h.toast(`🩹 ${from.name} hat dich behandelt`, 'good');
        return;
      case 'repair':
        if (!h.car || from.state.job !== 'mech' || from.position.distanceTo(h.car.position) > 8) return;
        h.car.health = 1;
        h.toast(`🔧 ${from.name} hat dein Auto repariert`, 'good');
        return;
      case 'release':
        return;
    }
  }

  uncuff(): void {
    this.cuffedBy = null;
    this.escortBy = null;
    if (this.pose === 'cuffed') this.pose = 'none';
  }

  /** Bewusstlos: warten, ob ein Sanitäter kommt? */
  shouldWaitForMedic(): boolean {
    return this.h.mp.online && this.onDuty('medic') > (this.job === 'medic' ? 1 : 0);
  }

  goDown(): void {
    this.downed = true;
    const h = this.h;
    h.mp.chat('call', 'Bewusstlose Person – Sanitäter benötigt!', h.player.position);
    h.chat.add('sys', 'Du bist bewusstlos. Die Sanitäter wurden automatisch gerufen.');
  }

  // ---------------------------------------------------------------- jede Frame

  /** Laufrichtung beim Abführen (oder null) */
  escortTarget(): THREE.Vector3 | null {
    const r = this.h.mp.byId(this.escortBy);
    if (!r) return null;
    return r.position;
  }

  update(dt: number): void {
    const h = this.h;
    // Schusszähler neuer Spieler merken (Treffermeldungen zählen erst ab hier)
    for (const r of h.mp.remotes.values()) if (!this.shotUsed.has(r.id)) this.shotUsed.set(r.id, { n: r.state.sh?.[0] ?? 0, t: performance.now(), tokens: SHOT_BURST });
    // kurze Gesten (Winken, Jubeln …) enden von selbst
    if (this.pose !== this.poseSeen) { this.poseSeen = this.pose; this.poseT = 0; }
    else this.poseT += dt;
    const lim = TIMED_POSE[this.pose];
    if (lim && this.poseT > lim) this.pose = 'none';
    if (this.call && this.call.state !== 'on') {
      this.ringT += dt;
      if (this.ringT > 3) { this.ringT = 0; h.sound(this.call.state === 'in' ? 'ring' : 'sms'); }
      if (performance.now() - this.call.t > 25_000) {
        if (this.call.state === 'out') { const r = h.mp.byId(this.call.id); if (r) h.mp.act(r, 'hangup'); this.endCall(`${this.call.name} geht nicht ran`); }
        else this.endCall(`Anruf von ${this.call.name} verpasst`);
      }
    }
    // Gehalt im Dienst
    if (this.job !== 'civ' && h.mp.online) {
      this.salaryT += dt;
      if (this.salaryT >= SALARY_EVERY) {
        this.salaryT = 0;
        const def = JOB_DEFS[this.job];
        h.reward(5, def.salary);
        h.chat.add('sys', `Gehalt als ${def.label}: ${def.salary} $`);
      }
    }
    // Handschellen: nach 5 Minuten von selbst lösen (Schutz gegen „vergessene“ Gefangene)
    if (this.cuffedBy) {
      this.cuffT += dt;
      const by = h.mp.byId(this.cuffedBy);
      if (this.cuffT > CUFF_MAX || !h.mp.online) {
        this.uncuff();
        h.toast('Die Handschellen sind ab', 'info');
      } else if (by && this.escortBy) {
        // Abführen: Polizist sitzt im Auto → einsteigen; steigt er aus → mit aussteigen
        if (by.car && !h.riding) h.board(by);
        else if (!by.car && h.riding === by) h.leaveRide();
      }
    }
    // Fahndungen für Polizisten
    if (this.job === 'police') {
      for (const r of h.mp.remotes.values()) {
        const w = r.state.w, before = this.wantedSeen.get(r.id) ?? 0;
        if (w > before) h.chat.add('radio', `: ${r.name} wird gesucht ${'★'.repeat(w)}`, '[Leitstelle]');
        this.wantedSeen.set(r.id, w);
      }
    }
  }

  /** Abstand halten beim Abführen */
  static readonly ESCORT_DIST = ESCORT_DIST;
}
