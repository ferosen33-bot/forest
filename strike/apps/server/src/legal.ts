import { GUEST_TTL, SESSION_TTL } from './auth';
import { backupState } from './backup';
import { ERROR_DAYS, replayLimits } from './store';
import { iceServers } from './voice';

/**
 * Angaben für Impressum und Datenschutzerklärung. Name und Anschrift des Betreibers kommen aus der Server-Umgebung
 * (OPERATOR_*, siehe DEPLOYMENT.md) und stehen bewusst nirgends im Quellcode. Die übrigen Werte sind die, mit denen dieser
 * Server wirklich läuft; so kann der Text nicht von der Einstellung abweichen.
 */
export interface LegalInfo {
  operator: { name: string; address: string[]; email: string; phone: string } | null;
  /** Firma, bei der der Server steht */
  hosting: string;
  replayDays: number;
  sessionDays: number;
  guestDays: number;
  /** So viele Tage bleiben Sicherungskopien der Datenbank liegen (0 = keine eingerichtet) */
  backupDays: number;
  /** So lange bleiben Fehlermeldungen nach dem letzten Auftreten gespeichert */
  errorDays: number;
  /** Rechner, über die der Sprachchat seine Verbindung aufbaut (nur Namen, ohne Zugangsdaten) */
  voiceHosts: string[];
}

const line = (v: string | undefined, max: number) => (v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

export function legalInfo(env: NodeJS.ProcessEnv = process.env): LegalInfo {
  const name = line(env.OPERATOR_NAME, 120);
  // Anschrift in einer Zeile, Teile durch Semikolon getrennt: „Straße 1; 12345 Ort“
  const address = line(env.OPERATOR_ADDRESS, 300)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  const email = line(env.OPERATOR_EMAIL, 120);
  const hosts = iceServers(env).flatMap((s) => s.urls).map((u) => u.replace(/^(stuns?|turns?):/, '').replace(/[:?].*$/, ''));
  const day = 60 * 60 * 24;
  return {
    // Ein halbes Impressum ist keins: Erst mit Name, Anschrift und E-Mail gilt es als ausgefüllt
    operator: name && address.length && /^\S+@\S+\.\S+$/.test(email) ? { name, address, email, phone: line(env.OPERATOR_PHONE, 60) } : null,
    hosting: line(env.OPERATOR_HOSTING, 200),
    replayDays: replayLimits().days,
    sessionDays: SESSION_TTL / day,
    guestDays: GUEST_TTL / day,
    backupDays: backupState(env)?.days ?? 0,
    errorDays: ERROR_DAYS,
    voiceHosts: [...new Set(hosts)],
  };
}
