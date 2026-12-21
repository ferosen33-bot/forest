import { sanitizeSkins } from '@strike/shared';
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
  use: 'Benutzen / Bombe legen / entschärfen',
  inspect: 'Waffe ansehen',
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
  opacity: number;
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
  sensitivity: number; // in „CS-Einheiten“: Grad pro Count = sens · 0.022
  invertY: boolean;
  zoomSensitivity: number;
  fov: number; // horizontales FOV bei 16:9 (Grad)
  profile: GraphicsProfile;
  renderScale: number; // 0.5 .. 1.5
  dynamicResolution: boolean;
  shadows: 'off' | 'low' | 'high';
  effects: 'low' | 'medium' | 'high';
  ssao: boolean;
  bloom: boolean;
  fpsCap: number; // 0 = unbegrenzt (vsync)
  fullscreen: boolean;
  masterVolume: number;
  sfxVolume: number;
  uiVolume: number;
  /** Umgebungsatmo (Wind, Stadt, Möwen …) */
  ambienceVolume: number;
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
  perfOverlay: boolean;
  netOverlay: boolean;
  viewmodelFov: number;
  viewmodelBob: boolean;
  showHitboxes: boolean;
  loadout: Loadout;
  /** Waffen-Skins (Waffen-ID → Skin-ID), rein kosmetisch */
  skins: Record<string, string>;
}

export const PROFILE_PRESETS: Record<GraphicsProfile, Partial<Settings>> = {
  competitive: { renderScale: 1, shadows: 'low', effects: 'low', ssao: false, bloom: false, dynamicResolution: false },
  balanced: { renderScale: 1, shadows: 'high', effects: 'medium', ssao: true, bloom: true, dynamicResolution: true },
  ultra: { renderScale: 1.25, shadows: 'high', effects: 'high', ssao: true, bloom: true, dynamicResolution: true },
};

export const DEFAULT_SETTINGS: Settings = {
  playerName: '',
  sensitivity: 1.6,
  invertY: false,
  zoomSensitivity: 1,
  fov: 90,
  profile: 'balanced',
  renderScale: 1,
  dynamicResolution: true,
  shadows: 'high',
  effects: 'medium',
  ssao: true,
  bloom: true,
  fpsCap: 0,
  fullscreen: false,
  masterVolume: 0.8,
  sfxVolume: 0.9,
  uiVolume: 0.6,
  ambienceVolume: 0.7,
  voiceMode: 'ptt',
  voiceVolume: 0.9,
  micGain: 1,
  voiceThreshold: 0.03,
  micDevice: '',
  crosshair: { style: 'cross', color: '#4dff88', size: 6, gap: 4, thickness: 2, outline: true, dynamic: true, opacity: 1 },
  keys: { ...DEFAULT_KEYS },
  perfOverlay: true,
  netOverlay: false,
  viewmodelFov: 68,
  viewmodelBob: true,
  showHitboxes: false,
  loadout: { primary: { 1: 'ak', 2: 'm4' }, pistol: { 1: 'p9', 2: 'p9' }, grenades: ['smoke', 'flash'], armor: 'helmet', defuser: true },
  skins: {},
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
    // freie Schlüssel (merge übernimmt nur bekannte): Skins einzeln prüfen
    s.skins = sanitizeSkins(parsed?.skins);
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
