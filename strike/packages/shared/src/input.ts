import type { Vec3 } from './math';

/** Tasten-Bitmaske eines UserCmds. */
export const BTN = {
  FORWARD: 1 << 0,
  BACK: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  JUMP: 1 << 4,
  CROUCH: 1 << 5,
  WALK: 1 << 6,
  ATTACK: 1 << 7,
  ATTACK2: 1 << 8,
  RELOAD: 1 << 9,
  USE: 1 << 10,
  INSPECT: 1 << 11,
  /** Waffe in der Hand abwerfen */
  DROP: 1 << 12,
  /** Taschenlampe an/aus (SPERRSTUNDE) */
  LIGHT: 1 << 13,
  /** Werkzeug benutzen, als Infizierter schreien (SPERRSTUNDE) */
  GADGET: 1 << 14,
} as const;

/**
 * Ein Eingabe-Kommando entspricht genau einem Simulationstick des Spielers.
 * Der Client sendet sie mit fortlaufender Sequenznummer; der Server bestätigt die zuletzt verarbeitete.
 */
export interface UserCmd {
  seq: number;
  buttons: number;
  /** Blickwinkel in Radiant */
  yaw: number;
  pitch: number;
  /** Server-Tick (mit Bruchteil), den der Client beim Erzeugen dargestellt hat – für Lag Compensation. */
  viewTick: number;
  /** Einmaliger Waffenwechsel-Wunsch (Slot 1–4), 0 = keiner. */
  sw: number;
  /**
   * Klick zwischen zwei Ticks: [Rückstand, yaw, pitch] im Augenblick des Klicks. Der Rückstand (0…2 Ticks) sagt, wie weit
   * das Bild auf dem Schirm hinter der Position nach diesem Kommando lag; viewTick gilt dann ebenfalls für dieses Bild.
   * So trifft der Schuss genau das, was beim Klick zu sehen war.
   */
  click?: [number, number, number];
}

export const emptyCmd = (seq = 0): UserCmd => ({ seq, buttons: 0, yaw: 0, pitch: 0, viewTick: 0, sw: 0 });

export const cmdAxes = (buttons: number) => ({
  forward: (buttons & BTN.FORWARD ? 1 : 0) - (buttons & BTN.BACK ? 1 : 0),
  side: (buttons & BTN.RIGHT ? 1 : 0) - (buttons & BTN.LEFT ? 1 : 0),
});

const PITCH_LIMIT = (89 * Math.PI) / 180;

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
/** Abstand zweier Blickrichtungen (Radiant, für kleine Winkel) */
const angleGap = (ay: number, ap: number, by: number, bp: number) => {
  const d = wrap(ay - by);
  return Math.hypot(Math.min(d, TAU - d) * Math.cos((ap + bp) / 2), ap - bp);
};
/** Erlaubter Umweg der Maus zwischen zwei Kommandos (Radiant) */
const CLICK_DETOUR = (1.5 * Math.PI) / 180;

/**
 * Zielrichtung eines Klicks prüfen: Sie muss auf dem Weg zwischen den Blickrichtungen des vorigen und dieses Kommandos liegen.
 * Sonst könnte ein manipulierter Client unsichtbar in eine andere Richtung schießen („Silent Aim“).
 */
export function clickAim(cmd: UserCmd, prevYaw: number, prevPitch: number): { yaw: number; pitch: number } {
  const c = cmd.click;
  if (c && angleGap(prevYaw, prevPitch, c[1], c[2]) + angleGap(c[1], c[2], cmd.yaw, cmd.pitch) <= angleGap(prevYaw, prevPitch, cmd.yaw, cmd.pitch) + CLICK_DETOUR) return { yaw: c[1], pitch: c[2] };
  return { yaw: cmd.yaw, pitch: cmd.pitch };
}

/** Punkt auf der Spur der letzten drei Positionen (neueste zuerst), `back` Ticks zurück; Sprünge (Einstieg) werden nicht überbrückt. */
export function trailPoint(now: Vec3, prev: Vec3, prev2: Vec3, back: number): Vec3 {
  const far = (a: Vec3, b: Vec3) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) > 1.2;
  if (back <= 0 || far(now, prev)) return { ...now };
  const [a, b, f] = back <= 1 ? [now, prev, back] : [prev, far(prev, prev2) ? prev : prev2, Math.min(1, back - 1)];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

/** Validiert/normalisiert ein vom Client empfangenes Kommando (Server). Gibt null bei Müll zurück. */
export function sanitizeCmd(raw: unknown): UserCmd | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const seq = num(c.seq),
    buttons = num(c.buttons),
    yaw = num(c.yaw),
    pitch = num(c.pitch),
    viewTick = num(c.viewTick),
    sw = num(c.sw ?? 0);
  if ([seq, buttons, yaw, pitch, viewTick, sw].some(Number.isNaN)) return null;
  if (!Number.isInteger(seq) || seq < 0) return null;
  const k = c.click;
  const click = Array.isArray(k) && k.length === 3 && k.every((v) => typeof v === 'number' && Number.isFinite(v)) ? (k as [number, number, number]) : null;
  return {
    seq,
    buttons: buttons & 0x7fff,
    yaw: wrap(yaw),
    pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch)),
    viewTick,
    sw: sw >= 1 && sw <= 4 ? Math.floor(sw) : 0,
    ...(click && { click: [Math.max(0, Math.min(2, click[0])), wrap(click[1]), Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, click[2]))] as [number, number, number] }),
  };
}
