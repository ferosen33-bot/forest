import { useSyncExternalStore } from 'react';
import { currentWeapon, sanitizeSkins, sanitizeWear, WEAPON_BY_ID, type Wear } from '@strike/shared';
import type { AudioOutput } from './game/audio/spatial';
/** Lokal gespeicherte Einstellungen (localStorage). Keine Geheimnisse. */

export type GraphicsProfile = 'competitive' | 'balanced' | 'ultra';

export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'walk'
  | 'reload'
  | 'use'
  | 'inspect'
  | 'drop'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'lastWeapon'
  | 'buy'
  | 'scoreboard'
  | 'chat'
  | 'teamChat'
  | 'quickBuy'
  | 'voice'
  | 'radio'
  | 'voteYes'
  | 'voteNo'
  | 'light'
  | 'gadget'
  | 'nadeMenu'
  | 'nadeBack'
  | 'nadeLine'
  | 'nadeClear'
  | 'nadeSave'
  | 'map'
  | 'debug';

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Vorwärts',
  back: 'Rückwärts',
  left: 'Links',
  right: 'Rechts',
  jump: 'Springen',
  crouch: 'Ducken',
  walk: 'Gehen (leise)',
  reload: 'Nachladen',
  use: 'Benutzen / Bombe / Waffe aufheben / Station öffnen',
  inspect: 'Waffe ansehen',
  drop: 'Waffe abwerfen',
  slot1: 'Primärwaffe',
  slot2: 'Pistole',
  slot3: 'Messer',
  slot4: 'Granaten (wechseln)',
  lastWeapon: 'Letzte Waffe',
  buy: 'Kaufmenü',
  scoreboard: 'Punktetafel',
  chat: 'Chat (alle)',
  teamChat: 'Chat (Team)',
  quickBuy: 'Schnellkauf (Loadout)',
  voice: 'Sprechen (Team-Voice, gedrückt halten)',
  radio: 'Funkmenü (Ansagen ans Team), Basis: Gesten',
  voteYes: 'Abstimmung: Ja',
  voteNo: 'Abstimmung: Nein',
  light: 'Sperrstunde: Taschenlampe an/aus',
  gadget: 'Sperrstunde: Werkzeug, als Infizierter Schrei',
  nadeMenu: 'Granatenübung: Wurfstellen',
  nadeBack: 'Granatenübung: zurück zum letzten Wurf',
  nadeLine: 'Granatenübung: Flugbahn an/aus',
  nadeClear: 'Granatenübung: aufräumen',
  nadeSave: 'Granatenübung: letzten Wurf speichern',
  map: 'Basis: Inselkarte',
  debug: 'Debug-Overlay',
};

export const DEFAULT_KEYS: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  crouch: 'ControlLeft',
  walk: 'ShiftLeft',
  reload: 'KeyR',
  use: 'KeyE',
  inspect: 'KeyF',
  drop: 'KeyG',
  slot1: 'Digit1',
  slot2: 'Digit2',
  slot3: 'Digit3',
  slot4: 'Digit4',
  lastWeapon: 'KeyQ',
  buy: 'KeyB',
  scoreboard: 'Tab',
  chat: 'KeyY',
  teamChat: 'KeyU',
  quickBuy: 'F3',
  voice: 'KeyV',
  radio: 'KeyX',
  voteYes: 'KeyJ',
  voteNo: 'KeyN',
  light: 'KeyT',
  gadget: 'KeyC',
  nadeMenu: 'KeyT',
  nadeBack: 'KeyH',
  nadeLine: 'KeyL',
  nadeClear: 'KeyK',
  nadeSave: 'KeyC',
  map: 'KeyM',
  debug: 'F2',
};

export interface CrosshairSettings {
  style: 'cross' | 'dot' | 'cross_dot' | 'circle';
  color: string;
  size: number; // Länge der Striche in px
  gap: number;
  thickness: number;
  outline: boolean;
  dynamic: boolean; // Spreizung bei Bewegung/Schießen
  /** wandert beim Dauerfeuer dorthin, wo die Kugeln treffen */
  follow?: boolean;
  opacity: number;
}

const XH_STYLES: CrosshairSettings['style'][] = ['cross', 'dot', 'cross_dot', 'circle'];
const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Fadenkreuz-Code zum Teilen, z. B. „XH1_0_4dff88_6_4_2_100_1_1“ (Trenner „_“, weil der Abstand negativ sein kann)
 * (Stil, Farbe, Länge, Abstand, Dicke, Deckkraft in %, Umrandung, dynamisch, optional: folgt dem Rückstoß).
 */
export function crosshairToCode(c: CrosshairSettings): string {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  return ['XH1', XH_STYLES.indexOf(c.style), c.color.replace('#', '').toLowerCase(), n(c.size), n(c.gap), n(c.thickness), Math.round(c.opacity * 100), c.outline ? 1 : 0, c.dynamic ? 1 : 0, ...(c.follow ? [1] : [])].join('_');
}

/** Liest einen Fadenkreuz-Code; ungültige Codes ergeben null (Werte werden auf die Reglerbereiche begrenzt). */
export function codeToCrosshair(code: string): CrosshairSettings | null {
  const p = code.trim().split('_');
  if (p.length < 9 || p.length > 10 || p[0].toUpperCase() !== 'XH1') return null;
  const style = XH_STYLES[Number(p[1])];
  if (!style || !/^[0-9a-fA-F]{6}$/.test(p[2])) return null;
  const nums = [p[3], p[4], p[5], p[6]].map(Number);
  if (nums.some((v) => !Number.isFinite(v)) || !/^[01]$/.test(p[7]) || !/^[01]$/.test(p[8]) || !/^[01]$/.test(p[9] ?? '0')) return null;
  return {
    style,
    color: `#${p[2].toLowerCase()}`,
    size: clampNum(nums[0], 1, 20),
    gap: clampNum(nums[1], -2, 12),
    thickness: clampNum(nums[2], 0.5, 5),
    opacity: clampNum(nums[3] / 100, 0.2, 1),
    outline: p[7] === '1',
    dynamic: p[8] === '1',
    ...(p[9] === '1' ? { follow: true } : {}),
  };
}

export interface Loadout {
  /** Bevorzugte Primärwaffe je Team (Schnellkauf) */
  primary: { 1: string; 2: string };
  pistol: { 1: string; 2: string };
  grenades: string[];
  armor: 'none' | 'kevlar' | 'helmet';
  defuser: boolean;
}

export interface Settings {
  playerName: string;
  /** Nach der Anmeldung: begehbare Basis oder das einfache Menü (schwache Rechner) */
  home: 'hub' | 'menu';
  sensitivity: number; // in „CS-Einheiten“: Grad pro Count = sens · 0.022
  invertY: boolean;
  zoomSensitivity: number;
  fov: number; // horizontales FOV bei 16:9 (Grad)
  profile: GraphicsProfile;
  renderScale: number; // 0.5 .. 1.5
  dynamicResolution: boolean;
  shadows: 'off' | 'low' | 'high';
  /** Kantenglättung: nur das einzelne Bild (smaa) oder über mehrere Bilder (taa, ruhiger und glatter) */
  aa: 'smaa' | 'taa';
  effects: 'low' | 'medium' | 'high';
  ssao: boolean;
  bloom: boolean;
  fpsCap: number; // 0 = unbegrenzt (vsync)
  fullscreen: boolean;
  masterVolume: number;
  sfxVolume: number;
  uiVolume: number;
  /** womit man hört: bestimmt, wie Richtungen entstehen (audio/spatial.ts) */
  audioOutput: AudioOutput;
  /** 7.1: manche Treiber vertauschen Seiten- und Rücklautsprecher */
  audioSwapRear: boolean;
  /** Klangbild: ausgewogen, Schritte betont, Kino, leise Umgebung */
  audioStyle: 'natural' | 'tactical' | 'cinema' | 'night';
  /** Umgebungsatmo (Wind, Stadt, Möwen …) */
  ambienceVolume: number;
  /** Funksprüche der Mitspieler (0 = aus) */
  radioVolume: number;
  /** Radiostimme RAUSCHEN: kommentiert Laden, Ergebnisse und den Alltag auf der Insel */
  radioHost: boolean;
  /** Erfahrung für Abschüsse kurz am Fadenkreuz einblenden */
  xpPops: boolean;
  /** Funksprüche als Text einblenden */
  radioText: boolean;
  /** Musik im Menü und am Rundenende (0 = aus) */
  musicVolume: number;
  /** Textchat: alles, nur das eigene Team oder gar nichts anzeigen */
  textChat: 'all' | 'team' | 'off';
  /** Abstürze ohne Namen an den Spielserver melden (errors.ts) */
  errorReports: boolean;
  /** Team-Sprachchat: Push-to-Talk, Sprachaktivierung oder aus */
  voiceMode: 'ptt' | 'open' | 'off';
  /** Lautstärke der Mitspieler 0..1 */
  voiceVolume: number;
  /** Mikrofonverstärkung 0..2 */
  micGain: number;
  /** Schwelle der Sprachaktivierung (RMS) */
  voiceThreshold: number;
  /** gewähltes Mikrofon ('' = Standard) */
  micDevice: string;
  crosshair: CrosshairSettings;
  keys: Record<Action, string>;
  /** Minimap: Ausschnitt um den Spieler (1 = ganze Map) */
  radarZoom: number;
  /** Minimap dreht mit der Blickrichtung */
  radarRotate: boolean;
  perfOverlay: boolean;
  netOverlay: boolean;
  viewmodelFov: number;
  /** Lage der Waffe im Bild (cm): weiter rechts, höher, weiter weg */
  viewmodelX: number;
  viewmodelY: number;
  viewmodelZ: number;
  viewmodelBob: boolean;
  /** Waffe beim Rennen gesenkt tragen, die Arme schwingen mit */
  viewmodelCarry: boolean;
  /** Hintergrund beim Ansehen der Waffe weich zeichnen */
  inspectBlur: boolean;
  /** Einschüsse und Blut an Figuren, Spritzer und Lachen */
  gore: boolean;
  /** Killcam nach dem eigenen Tod (nur Unranked/offline) */
  killcam: boolean;
  showHitboxes: boolean;
  loadout: Loadout;
  /** Waffen-Skins (Waffen-ID → Skin-ID), rein kosmetisch */
  skins: Record<string, string>;
  /** gewählter Emblem-Rahmen ('' = keiner) */
  emblemFrame: string;
  /** Handschuhe und Kleidung aus Kisten */
  wear: Wear;
  /** gewähltes Aussehen je Team (−1 = automatisch) */
  looks: { 1: number; 2: number; 3: number };
}

export const PROFILE_PRESETS: Record<GraphicsProfile, Partial<Settings>> = {
  competitive: { renderScale: 1, shadows: 'low', effects: 'low', ssao: false, bloom: false, dynamicResolution: false, aa: 'smaa' },
  balanced: { renderScale: 1, shadows: 'high', effects: 'medium', ssao: true, bloom: true, dynamicResolution: true, aa: 'taa' },
  ultra: { renderScale: 1.25, shadows: 'high', effects: 'high', ssao: true, bloom: true, dynamicResolution: true, aa: 'taa' },
};

export const DEFAULT_SETTINGS: Settings = {
  playerName: '',
  home: 'hub',
  sensitivity: 1.6,
  invertY: false,
  zoomSensitivity: 1,
  fov: 90,
  profile: 'balanced',
  renderScale: 1,
  dynamicResolution: true,
  shadows: 'high',
  aa: 'taa',
  effects: 'medium',
  ssao: true,
  bloom: true,
  fpsCap: 0,
  fullscreen: false,
  masterVolume: 0.8,
  sfxVolume: 0.9,
  uiVolume: 0.6,
  audioOutput: 'auto',
  audioSwapRear: false,
  audioStyle: 'natural',
  ambienceVolume: 0.7,
  radioVolume: 0.7,
  radioHost: true,
  xpPops: true,
  radioText: true,
  musicVolume: 0.45,
  textChat: 'all',
  errorReports: true,
  voiceMode: 'ptt',
  voiceVolume: 0.9,
  micGain: 1,
  voiceThreshold: 0.03,
  micDevice: '',
  crosshair: { style: 'cross', color: '#4dff88', size: 6, gap: 4, thickness: 2, outline: true, dynamic: true, opacity: 1 },
  keys: { ...DEFAULT_KEYS },
  radarZoom: 1.9,
  radarRotate: true,
  perfOverlay: false,
  netOverlay: false,
  viewmodelFov: 68,
  viewmodelX: 0,
  viewmodelY: 0,
  viewmodelZ: 0,
  viewmodelBob: true,
  viewmodelCarry: true,
  inspectBlur: true,
  gore: true,
  killcam: true,
  showHitboxes: false,
  loadout: { primary: { 1: 'ak', 2: 'm4' }, pistol: { 1: 'p9', 2: 'p9' }, grenades: ['smoke', 'flash'], armor: 'helmet', defuser: true },
  skins: {},
  emblemFrame: '',
  wear: {},
  looks: { 1: -1, 2: -1, 3: -1 },
};

const KEY = 'strike.settings.v1';

function merge<T extends object>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object') return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(base)) {
    const o = (over as Record<string, unknown>)[k];
    if (o === undefined) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = merge(v as object, o);
    else if (typeof o === typeof v || (Array.isArray(v) && Array.isArray(o))) out[k] = o;
  }
  return out as T;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const s = merge(structuredClone(DEFAULT_SETTINGS), parsed);
    // ältere Einstellungen kennen die Kantenglättung noch nicht: nach dem gewählten Profil
    if (parsed && parsed.aa === undefined) s.aa = PROFILE_PRESETS[s.profile]?.aa ?? s.aa;
    // freie Schlüssel (merge übernimmt nur bekannte): Skins einzeln prüfen
    s.skins = sanitizeSkins(parsed?.skins);
    s.wear = sanitizeWear(parsed?.wear);
    // Ausrüstung mit einer Waffe, die es nicht mehr gibt
    for (const [kind, slot] of [['primary', 1], ['pistol', 2]] as const)
      for (const t of [1, 2] as const) {
        const w = currentWeapon(s.loadout[kind][t]);
        s.loadout[kind][t] = WEAPON_BY_ID[w]?.slot === slot ? w : DEFAULT_SETTINGS.loadout[kind][t];
      }
    return s;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();
let current: Settings = loadSettings();

export const settings = {
  get: () => current,
  set(patch: Partial<Settings>) {
    current = { ...current, ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
      /* Speicher voll/gesperrt – Einstellungen gelten nur für diese Sitzung */
    }
    for (const l of listeners) l(current);
  },
  reset() {
    this.set(structuredClone(DEFAULT_SETTINGS));
  },
  subscribe(l: Listener) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

/** Einstellungen in der Oberfläche; zeichnet bei jeder Änderung neu */
export const useSettings = () =>
  useSyncExternalStore(
    (l) => settings.subscribe(l),
    () => settings.get(),
  );

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    Space: 'Leertaste',
    ControlLeft: 'Strg L',
    ControlRight: 'Strg R',
    ShiftLeft: 'Umschalt L',
    ShiftRight: 'Umschalt R',
    AltLeft: 'Alt',
    Tab: 'Tab',
    Mouse0: 'Maus 1',
    Mouse1: 'Maus 3',
    Mouse2: 'Maus 2',
    Mouse3: 'Maus 4',
    Mouse4: 'Maus 5',
    WheelUp: 'Rad hoch',
    WheelDown: 'Rad runter',
    Escape: 'Esc',
    CapsLock: 'Feststell',
  };
  return map[code] ?? code;
}
