import { readFileSync } from 'node:fs';

/** Stand der Sicherungskopien, geschrieben von deploy/sicherung.sh */
export interface BackupState {
  /** Letzte geprüfte Sicherung (ms), null = noch keine */
  at: number | null;
  bytes: number;
  count: number;
  /** So viele Tage werden Sicherungen aufgehoben */
  days: number;
  /** Freier Platz am Ablageort (Bytes) */
  free: number;
  /** Was zu tun ist; null = alles in Ordnung */
  problem: string | null;
}

/** Bei nächtlicher Sicherung ist nach so vielen Stunden etwas faul */
const MAX_AGE_H = 26;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** null = dieser Server hat keine eingerichtete Sicherung (kein BACKUP_STATUS) */
export function backupState(env: NodeJS.ProcessEnv = process.env, now = Date.now()): BackupState | null {
  if (!env.BACKUP_STATUS) return null;
  const out: BackupState = { at: null, bytes: 0, count: 0, days: num(Number(env.BACKUP_DAYS)) || 14, free: 0, problem: null };
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(env.BACKUP_STATUS, 'utf8')) as Record<string, unknown>;
  } catch {
    return { ...out, problem: 'Es gibt noch keine Sicherung. Läuft der Dienst „backup“?' };
  }
  const at = num(raw.zeit) * 1000 || null;
  Object.assign(out, { at, bytes: num(raw.bytes), count: num(raw.anzahl), days: num(raw.tage) || out.days, free: num(raw.frei) });
  const h = at ? Math.floor((now - at) / 3600_000) : 0;
  if (typeof raw.fehler === 'string' && raw.fehler) out.problem = `Die letzte Sicherung ist fehlgeschlagen: ${raw.fehler.slice(0, 200)}`;
  else if (!at) out.problem = 'Es gibt noch keine Sicherung.';
  else if (h >= MAX_AGE_H) out.problem = `Die letzte Sicherung ist ${h} Stunden alt. Läuft der Dienst „backup“?`;
  else if (out.free < Math.max(out.bytes * 3, 500e6)) out.problem = 'Der Speicherplatz für Sicherungen wird knapp.';
  return out;
}
