// Mehrspieler-Protokoll: Was jeder Spieler laufend über sich teilt (ein Zustandsobjekt pro Spieler).
// Alles, was von anderen kommt, ist ungeprüfte Eingabe → hier streng prüfen, kürzen und begrenzen.
// Ereignisse (Chat, Aktionen) stecken als kurze „Postausgangs“-Liste mit fortlaufender Nummer im
// Zustand: so kommen sie bei allen an, die gerade da sind – egal, welche Rechte sie im Raum haben.
import type { EyeColor, HairStyle, Headwear, Jewelry, Outfit } from '../entities/CharacterModel';
import type { Finish, VehicleKind } from '../entities/Vehicle';
import { MAX_BILL } from '../game/Bills';
import { cleanClaims, type TurfClaim } from '../game/GangTurf';
import { WEAPON_IDS } from '../game/Weapons';

const WEAPON_COUNT = WEAPON_IDS.length;

export const PROTO = 2; // 2: Schuss-Meldungen tragen Treffer statt Schaden

export type JobId = 'civ' | 'police' | 'medic' | 'mech' | 'taxi';
export const JOB_IDS: readonly JobId[] = ['civ', 'police', 'medic', 'mech', 'taxi'];

/** Körperhaltung / Emote */
export type Pose = 'none' | 'dance' | 'sit' | 'fold' | 'phone' | 'crouch' | 'talk' | 'handsup' | 'cuffed' | 'no'
  | 'wave' | 'point' | 'salute' | 'cheer' | 'facepalm' | 'yes';
export const POSES: readonly Pose[] = ['none', 'dance', 'sit', 'fold', 'phone', 'crouch', 'talk', 'handsup', 'cuffed', 'no', 'wave', 'point', 'salute', 'cheer', 'facepalm', 'yes'];

export type ChatChannel = 'say' | 'me' | 'do' | 'ooc' | 'shout' | 'radio' | 'roll' | 'call' | 'whisper' | 'post' | 'dark' | 'group';
/** post = Birdy (öffentlich, alle), dark = anonymer Birdy-Kanal */
export const CHANNELS: readonly ChatChannel[] = ['say', 'me', 'do', 'ooc', 'shout', 'radio', 'roll', 'call', 'whisper', 'post', 'dark', 'group'];

/** Gezielte Handlungen an einem anderen Spieler */
export type ActKind =
  | 'cash' // Geld geben (n = Betrag)
  | 'cuff' | 'uncuff' | 'escort' | 'release' // Polizei: Handschellen, abführen, loslassen
  | 'fine' | 'finePaid' | 'fineNo' // Strafzettel (n = Betrag) und Antwort
  | 'arrest' // Festnahme (ins Revier)
  | 'revive' | 'heal' // Sanitäter
  | 'repair' // Mechaniker: Auto des Ziels reparieren
  | 'hit' // Schlag (n = Schaden)
  | 'id' // Ausweis zeigen
  | 'gift' // Gegenstand schenken (n = Nummer aus ITEM_IDS)
  | 'free' // Polizei: aus der Haft entlassen
  | 'ring' | 'pickup' | 'hangup' // Telefon: anrufen, abheben, auflegen (hangup n = 1: besetzt)
  | 'wire' // Überweisung (n = Betrag, ohne Nähe)
  | 'ginvite' | 'gkick' // Gang: einladen, rauswerfen (nur der Chef)
  | 'duel' | 'duelRes' // Würfelduell: Herausforderung (n = Einsatz), Ergebnis (n = Einsatz × 2 + 1 wenn der Herausforderer gewinnt, 0 = abgelehnt)
  | 'breath' // Polizei: Alkoholtest (Ziel antwortet selbst mit /do)
  | 'bill' | 'billPaid' | 'billNo' // Rechnung (n = Betrag × 16 + Grund, siehe Bills.ts), bezahlt (n = Betrag), abgelehnt
  | 'frisk' | 'friskRes' | 'seize' // Polizei: durchsuchen, Antwort (n = Anzahl verbotener Sachen), beschlagnahmen
  | 'shot' // Schusstreffer (n = Treffer + 64 × Kopftreffer; den Schaden rechnet der Getroffene)
  | 'offer' | 'buy' | 'sold' // Handel (n = Angebot, siehe encodeOffer): anbieten, bezahlt, Ware übergeben
  | 'knock' | 'invite' | 'letIn' | 'kick'; // Wohnung (n = Nummer der Wohnung): klingeln, einladen, Tür öffnen, hinausbitten
export const ACTS: readonly ActKind[] = ['cash', 'cuff', 'uncuff', 'escort', 'release', 'fine', 'finePaid', 'fineNo', 'arrest', 'revive', 'heal', 'repair', 'hit', 'id', 'gift', 'free', 'knock', 'invite', 'letIn', 'kick', 'offer', 'buy', 'sold', 'breath', 'duel', 'duelRes', 'ring', 'pickup', 'hangup', 'wire', 'ginvite', 'gkick', 'bill', 'billPaid', 'billNo', 'frisk', 'friskRes', 'seize', 'shot'];

/** Ereignisse in der Welt, die alle angehen (Überfall-Alarm, Straßenrennen) */
export type WorldKind =
  | 'rob' // Überfall beginnt (s = Laden-ID)
  | 'robEnd' // Überfall vorbei (s = Laden-ID, n = Beute pro Kopf, 0 = abgebrochen)
  | 'robJoin' // hilft beim Bankraub von Spieler s
  | 'race' // Rennen ausgeschrieben (s = Saat der Strecke, x/z = Start)
  | 'raceJoin' // macht beim Rennen von Spieler s mit
  | 'raceLeave' // steigt aus dem Rennen von s aus
  | 'raceGo' // Start! (s = eigene Rennen-ID, n = Teilnehmerzahl)
  | 'raceCp' // Kontrollpunkt n erreicht (s = Veranstalter)
  | 'raceFin' // im Ziel (s = Veranstalter, n = Zeit in ms)
  | 'turf'; // Gang-Revier übernommen (n = Revier-Nummer, Gang steht im Zustand des Senders)
export const WORLD_KINDS: readonly WorldKind[] = ['rob', 'robEnd', 'robJoin', 'race', 'raceJoin', 'raceLeave', 'raceGo', 'raceCp', 'raceFin', 'turf'];

export type NetEvent =
  | { i: number; k: 'chat'; ch: ChatChannel; tx: string; x: number; z: number }
  | { i: number; k: 'act'; to: string; a: ActKind; n: number }
  | { i: number; k: 'w'; w: WorldKind; s: string; n: number; x: number; z: number }
  /** private Handy-Nachricht an einen Spieler */
  | { i: number; k: 'pm'; to: string; tx: string; c?: 1 };

export interface NetCar {
  k: VehicleKind;
  c: string;
  f: Finish;
  ne: string | null;
  ri: string | null;
  sp: boolean;
  ti: number;
  /** Lenkeinschlag */
  st: number;
  si: boolean;
  /** bremst (Rücklichter) */
  br: boolean;
  /** Zustand 0..1 */
  hp: number;
}

export interface NetState {
  v: number;
  /** RP-Name der Figur */
  n: string;
  o: Outfit;
  job: JobId;
  /** Uhr des Senders (ms) für die Glättung */
  t: number;
  /** x, y, z, Blickrichtung, Tempo */
  p: [number, number, number, number, number];
  /** Leben 0..1 */
  hp: number;
  ko: boolean;
  pose: Pose;
  /** Fahndungssterne */
  w: number;
  car: NetCar | null;
  /** Mitfahrer bei: Peer-ID des Fahrers */
  ride: string | null;
  /** Raum: '' = draußen, sonst Schlüssel der Wohnung (nur wer im selben Raum ist, sieht und hört sich) */
  in: string;
  /** sitzt in der Zelle */
  j: boolean;
  /** aufgestellte Boombox (x, y, z) oder null */
  bx: [number, number, number] | null;
  /** Gang: Name ('' = keine), Farbe, Chef */
  g: string;
  gc: string;
  gl: boolean;
  /** Register der Gang-Reviere (siehe GangTurf.ts) */
  tf: TurfClaim[];
  /** Konto-Kennung (für Rollen/Admin; wird gegengeprüft, siehe Staff.ts) */
  u: string;
  /** ausgerüstete Waffe (Nummer aus WEAPON_IDS, 0 = Fäuste) */
  wp: number;
  /** Schüsse: fortlaufender Zähler (mod SHOT_WRAP) und letzter Zielpunkt x, z – null = noch nie geschossen */
  sh: [number, number, number] | null;
  ev: NetEvent[];
}

export const KINDS: readonly VehicleKind[] = ['sedan', 'sport', 'suv', 'taxi', 'police', 'van', 'muscle'];
const FINISHES: readonly Finish[] = ['gloss', 'metallic', 'matte', 'chrome', 'pearl'];
const HEADWEAR: readonly Headwear[] = ['cap', 'beanie', 'bandana', 'police', 'none'];
const JEWELRY: readonly Jewelry[] = ['none', 'chain', 'earrings', 'both'];
const EYES: readonly EyeColor[] = ['dark', 'brown', 'hazel', 'green', 'blue', 'grey'];
const HAIR: readonly HairStyle[] = ['short', 'long', 'bun', 'buzz', 'curly', 'bob'];
const TOPS = ['tee', 'longsleeve', 'hoodie', 'jacket', 'uniform'] as const;

export const MAX_TEXT = 140;
export const MAX_NAME = 20;
export const MAX_EVENTS = 6;
export const MAX_CASH = 10000;
export const MAX_HIT = 30;
/** größte Treffermeldung: 63 Treffer, davon 63 am Kopf (siehe encodeHits) */
export const MAX_SHOT = 4095;
export const SHOT_WRAP = 10000;
/** Koordinatengrenze – Innenräume liegen bei z ≈ -2600 (INTERIOR_ORIGIN) */
const WORLD = 3000;

/** Steuer-, Format- und unsichtbare Zeichen entfernen, Leerraum zusammenfassen, kürzen. */
export function cleanText(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f­​-‏‪-‮⁠-⁯﻿￹-￻]/g, '')
    .replace(/\s+/g, ' ').trim();
  return [...t].slice(0, max).join('');
}

const num = (v: unknown, lo: number, hi: number, d = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const HEX = /^#[0-9a-f]{6}$/i;
const color = (v: unknown, d: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : d);
const colorOrNull = (v: unknown): string | null => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : null);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const bool = (v: unknown): boolean => v === true;
/** Wohnungs-Raum eines Spielers: Wohnung + Besitzer (gleich bei allen Clients) */
export function roomKey(owner: string, propId: string): string {
  return `${propId}:${owner}`.slice(0, 64);
}

function boomOf(v: unknown): [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return [num(v[0], -WORLD, WORLD), num(v[1], -50, 300), num(v[2], -WORLD, WORLD)];
}

function shotOf(v: unknown): [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return null;
  return [Math.round(num(v[0], 0, SHOT_WRAP - 1)), num(v[1], -WORLD, WORLD), num(v[2], -WORLD, WORLD)];
}

/** fremder Raum-Wert: alte Clients schicken true (= irgendwo drinnen, für niemanden sichtbar) */
function roomOf(v: unknown): string {
  if (v === true) return '?';
  if (typeof v !== 'string' || v === '') return '';
  return cleanId(v) ?? '?';
}

/** Peer-Kennungen: kurz, nur harmlose Zeichen */
export const cleanId = (v: unknown): string | null => (typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(v) ? v : null);

export function sanitizeOutfit(raw: unknown): Outfit {
  const o = obj(raw) ?? {};
  const out: Outfit = {
    skin: color(o.skin, '#c68e5f'),
    hair: color(o.hair, '#2a1d14'),
    hairStyle: pick(o.hairStyle, HAIR, 'short'),
    jacket: color(o.jacket, '#2b2d42'),
    pants: color(o.pants, '#1d3557'),
    shoes: color(o.shoes, '#111111'),
    accent: color(o.accent, '#ff3d8b'),
    headwear: pick(o.headwear, HEADWEAR, 'none'),
    jacketLeather: bool(o.jacketLeather),
    shortSleeves: bool(o.shortSleeves),
    shorts: bool(o.shorts),
    glasses: bool(o.glasses),
    beard: bool(o.beard),
    jeans: bool(o.jeans),
    build: num(o.build, 0.85, 1.2, 1),
    height: num(o.height, 0.9, 1.1, 1),
    body: o.body === 'f' ? 'f' : 'm',
  };
  if (o.top !== undefined) out.top = pick(o.top, TOPS, 'tee');
  if (o.watch !== undefined) out.watch = bool(o.watch);
  if (o.print !== undefined) out.print = Math.round(num(o.print, 0, 4, 0));
  if (o.jewelry !== undefined) out.jewelry = pick(o.jewelry, JEWELRY, 'none');
  if (o.eyes !== undefined) out.eyes = pick(o.eyes, EYES, 'brown');
  if (o.shirt !== undefined) out.shirt = color(o.shirt, '#e9e5dd');
  return out;
}

function sanitizeCar(raw: unknown): NetCar | null {
  const c = obj(raw);
  if (!c || !KINDS.includes(c.k as VehicleKind)) return null;
  return {
    k: c.k as VehicleKind,
    c: color(c.c, '#cccccc'),
    f: pick(c.f, FINISHES, 'gloss'),
    ne: colorOrNull(c.ne),
    ri: colorOrNull(c.ri),
    sp: bool(c.sp),
    ti: Math.round(num(c.ti, 0, 2)),
    st: num(c.st, -1, 1),
    si: bool(c.si),
    br: bool(c.br),
    hp: num(c.hp, 0, 1, 1),
  };
}

function sanitizeEvent(raw: unknown): NetEvent | null {
  const e = obj(raw);
  if (!e || typeof e.i !== 'number' || !Number.isSafeInteger(e.i) || e.i < 0) return null;
  if (e.k === 'chat') {
    const tx = cleanText(e.tx, MAX_TEXT);
    if (!tx || !CHANNELS.includes(e.ch as ChatChannel)) return null;
    return { i: e.i, k: 'chat', ch: e.ch as ChatChannel, tx, x: num(e.x, -WORLD, WORLD), z: num(e.z, -WORLD, WORLD) };
  }
  if (e.k === 'w') {
    if (!WORLD_KINDS.includes(e.w as WorldKind)) return null;
    const id = e.s === '' ? '' : cleanId(e.s);
    if (id === null) return null;
    return { i: e.i, k: 'w', w: e.w as WorldKind, s: id, n: Math.round(num(e.n, 0, 1e7)), x: num(e.x, -WORLD, WORLD), z: num(e.z, -WORLD, WORLD) };
  }
  if (e.k === 'pm') {
    const to = cleanId(e.to);
    const tx = cleanText(e.tx, MAX_TEXT);
    if (!to || !tx) return null;
    return e.c === 1 ? { i: e.i, k: 'pm', to, tx, c: 1 } : { i: e.i, k: 'pm', to, tx };
  }
  if (e.k === 'act') {
    const to = cleanId(e.to);
    if (!to || !ACTS.includes(e.a as ActKind)) return null;
    const cap = e.a === 'hit' ? MAX_HIT : e.a === 'shot' ? MAX_SHOT : e.a === 'bill' ? MAX_BILL * 16 + 15 : MAX_CASH;
    return { i: e.i, k: 'act', to, a: e.a as ActKind, n: Math.round(num(e.n, 0, cap)) };
  }
  return null;
}

/** Fremden Zustand prüfen. null = unbrauchbar (falsche Version, keine Position …). */
/** Konto-Kennungen: nur harmlose Zeichen (werden in db-Pfaden benutzt) */
export const UID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export function sanitizeState(raw: unknown): NetState | null {
  const s = obj(raw);
  if (!s || s.v !== PROTO) return null;
  const p = Array.isArray(s.p) ? s.p : null;
  if (!p || p.length < 5) return null;
  const ev: NetEvent[] = [];
  if (Array.isArray(s.ev)) {
    for (const r of s.ev.slice(-MAX_EVENTS * 2)) {
      const e = sanitizeEvent(r);
      if (e) ev.push(e);
    }
  }
  return {
    v: PROTO,
    n: cleanText(s.n, MAX_NAME) || 'Unbekannt',
    o: sanitizeOutfit(s.o),
    job: pick(s.job, JOB_IDS, 'civ'),
    t: num(s.t, 0, Number.MAX_SAFE_INTEGER),
    p: [num(p[0], -WORLD, WORLD), num(p[1], -50, 300), num(p[2], -WORLD, WORLD), num(p[3], -100, 100), num(p[4], -80, 80)],
    hp: num(s.hp, 0, 1, 1),
    ko: bool(s.ko),
    pose: pick(s.pose, POSES, 'none'),
    w: Math.round(num(s.w, 0, 5)),
    car: sanitizeCar(s.car),
    ride: cleanId(s.ride),
    in: roomOf(s.in),
    j: bool(s.j),
    bx: boomOf(s.bx),
    g: cleanText(s.g, 20),
    gc: color(s.gc, '#ffffff'),
    gl: bool(s.gl),
    tf: cleanClaims(s.tf),
    u: typeof s.u === 'string' && UID_RE.test(s.u) ? s.u : '',
    wp: Math.round(num(s.wp, 0, WEAPON_COUNT - 1)),
    sh: shotOf(s.sh),
    ev,
  };
}

/** Zahlen für die Übertragung kürzen (spart Bytes, 1 cm / 0,01 rad reicht) */
export const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Größe eines Zustands in Bytes (JSON, UTF-8) – Presence ist auf 4 KiB begrenzt */
export function byteSize(v: unknown): number {
  return new TextEncoder().encode(JSON.stringify(v)).length;
}

// ---------------------------------------------------------------- Chat-Befehle

export type ChatCommand =
  | { kind: 'chat'; ch: ChatChannel; tx: string }
  | { kind: 'emote'; pose: Pose }
  | { kind: 'help' }
  | { kind: 'race'; start: boolean }
  | { kind: 'error'; text: string };

const EMOTES: Record<string, Pose> = {
  tanzen: 'dance', dance: 'dance', sitzen: 'sit', sit: 'sit', arme: 'fold', fold: 'fold',
  telefon: 'phone', phone: 'phone', hocken: 'crouch', crouch: 'crouch', reden: 'talk', talk: 'talk',
  hände: 'handsup', haende: 'handsup', handsup: 'handsup', nein: 'no', no: 'no', stop: 'none', stopp: 'none', aus: 'none',
  winken: 'wave', wave: 'wave', zeigen: 'point', point: 'point', salutieren: 'salute', salute: 'salute', jubeln: 'cheer', cheer: 'cheer',
  facepalm: 'facepalm', nicken: 'yes', ja: 'yes', yes: 'yes',
};
export const EMOTE_LIST = ['winken', 'jubeln', 'tanzen', 'zeigen', 'salutieren', 'facepalm', 'nicken', 'nein', 'sitzen', 'arme', 'telefon', 'hocken', 'reden', 'hände', 'stopp'];

/** Eingabe aus dem Chatfeld in einen Befehl übersetzen. */
export function parseChat(input: string): ChatCommand | null {
  const raw = cleanText(input, MAX_TEXT + 12);
  if (!raw) return null;
  if (!raw.startsWith('/')) return { kind: 'chat', ch: 'say', tx: raw.slice(0, MAX_TEXT) };
  const sp = raw.indexOf(' ');
  const cmd = (sp < 0 ? raw.slice(1) : raw.slice(1, sp)).toLowerCase();
  const rest = sp < 0 ? '' : raw.slice(sp + 1).trim().slice(0, MAX_TEXT);
  const need = (ch: ChatChannel): ChatCommand => (rest ? { kind: 'chat', ch, tx: rest } : { kind: 'error', text: `/${cmd} braucht einen Text` });
  switch (cmd) {
    case 'me': return need('me');
    case 'do': return need('do');
    case 'ooc': case 'o': case '': return need('ooc');
    case 's': case 'schrei': case 'shout': return need('shout');
    case 'f': case 'funk': case 'r': case 'radio': return need('radio');
    case 'w': case 'flüster': case 'flüstern': case 'whisper': return need('whisper');
    case 'notruf': case '911': case '112': return need('call');
    case 'birdy': case 'post': case 'tweet': return need('post');
    case 'dark': case 'anon': return need('dark');
    case 'g': case 'gang': case 'gruppe': return need('group');
    case 'rennen': case 'race': return { kind: 'race', start: /^(start|los|go)$/i.test(rest) };
    case 'würfel': case 'wuerfel': case 'roll': case 'dice': {
      const sides = Math.max(2, Math.min(100, parseInt(rest, 10) || 6));
      return { kind: 'chat', ch: 'roll', tx: `${1 + Math.floor(Math.random() * sides)}/${sides}` };
    }
    case 'e': case 'emote': {
      const pose = EMOTES[rest.toLowerCase()];
      return pose ? { kind: 'emote', pose } : { kind: 'error', text: `Emotes: ${EMOTE_LIST.join(', ')}` };
    }
    case 'hilfe': case 'help': case '?': return { kind: 'help' };
    default: {
      const pose = EMOTES[cmd];
      if (pose) return { kind: 'emote', pose };
      return { kind: 'error', text: `Unbekannter Befehl /${cmd} – /hilfe zeigt alle` };
    }
  }
}

/** Hörweite je Kanal in Metern (Infinity = überall) */
export function chatRange(ch: ChatChannel): number {
  switch (ch) {
    case 'whisper': return 3;
    case 'say': case 'me': case 'do': case 'roll': return 20;
    case 'shout': return 50;
    default: return Infinity;
  }
}

/** Wer einen Kanal empfängt: Funk nur gleicher Dienst, Notruf nur Polizei/Sanitäter */
export function hears(ch: ChatChannel, myJob: JobId, senderJob: JobId, dist: number): boolean {
  if (ch === 'radio') return myJob !== 'civ' && myJob === senderJob;
  if (ch === 'call') return myJob === 'police' || myJob === 'medic';
  return dist <= chatRange(ch);
}

export const HELP_LINES = [
  'Text = sprechen (20 m) · /s schreien (50 m) · /w flüstern (3 m)',
  '/me Handlung · /do Beschreibung · /würfel [Seiten]',
  '/ooc außerhalb der Rolle (alle) · /funk Dienstfunk',
  '/notruf Text → Polizei & Sanitäter bekommen deinen Standort',
  '/rennen im Auto → Straßenrennen ausschreiben · /rennen start → sofort los',
  '/birdy Text → Post für alle (Handy-App Birdy) · /dark Text → anonym',
  '/g Text → Gang-Chat (nur deine Gang, überall)',
  `/e Emote: ${EMOTE_LIST.join(', ')}`,
];

/** feste RP-Telefonnummer eines Spielers (aus seiner ID, für alle gleich) */
export function phoneNumber(id: string): string {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  const n = (h >>> 0) % 10000;
  return `555-${String(n).padStart(4, '0')}`;
}
