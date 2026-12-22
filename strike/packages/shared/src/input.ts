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
}

export const emptyCmd = (seq = 0): UserCmd => ({ seq, buttons: 0, yaw: 0, pitch: 0, viewTick: 0, sw: 0 });

export const cmdAxes = (buttons: number) => ({
  forward: (buttons & BTN.FORWARD ? 1 : 0) - (buttons & BTN.BACK ? 1 : 0),
  side: (buttons & BTN.RIGHT ? 1 : 0) - (buttons & BTN.LEFT ? 1 : 0),
});

const PITCH_LIMIT = (89 * Math.PI) / 180;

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
  return {
    seq,
    buttons: buttons & 0x1fff,
    yaw: ((yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
    pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch)),
    viewTick,
    sw: sw >= 1 && sw <= 4 ? Math.floor(sw) : 0,
  };
}
