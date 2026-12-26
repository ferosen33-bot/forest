import { api, type LegalInfo } from './net/api';
import { OFFLINE_ONLY } from './offline';

const line = (v: string | undefined) => (v ?? '').trim();

/** Offline-Fassung: Betreiberangaben kommen beim Bauen aus der Umgebung (VITE_OPERATOR_*), nie aus dem Quellcode. */
function offlineInfo(): LegalInfo {
  const e = import.meta.env;
  const name = line(e.VITE_OPERATOR_NAME);
  const address = line(e.VITE_OPERATOR_ADDRESS).split(';').map((s) => s.trim()).filter(Boolean);
  const email = line(e.VITE_OPERATOR_EMAIL);
  return {
    operator: name && address.length && email ? { name, address, email, phone: line(e.VITE_OPERATOR_PHONE) } : null,
    hosting: line(e.VITE_OPERATOR_HOSTING),
    replayDays: 0,
    sessionDays: 0,
    guestDays: 0,
    backupDays: 0,
    errorDays: 0,
    voiceHosts: [],
  };
}
export const legalInfo = (): Promise<LegalInfo> => (OFFLINE_ONLY ? Promise.resolve(offlineInfo()) : api.legal());

// ------------------------------------------------------------------ Hinweis beim ersten Start

const NOTICE = 'strike.hinweis.v1';
let seen = false;
/** Hinweis auf Alter, Gewalt und Lichtblitze schon bestätigt? Ohne Speicher (privater Modus) gilt es bis zum Neuladen. */
export function noticeSeen(): boolean {
  try {
    return seen || localStorage.getItem(NOTICE) === '1';
  } catch {
    return seen;
  }
}
export function confirmNotice() {
  seen = true;
  try {
    localStorage.setItem(NOTICE, '1');
  } catch {
    /* bleibt bis zum Neuladen im Speicher */
  }
}

/** Alles löschen, was das Spiel in diesem Browser abgelegt hat, und neu starten */
export async function wipeDevice() {
  for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (k.startsWith('strike.')) s.removeItem(k);
  await new Promise<void>((done) => {
    try {
      const r = indexedDB.deleteDatabase('strike-replays');
      r.onsuccess = r.onerror = r.onblocked = () => done(); // „blocked“: wird gelöscht, sobald die Seite neu lädt
    } catch {
      done();
    }
  });
  location.reload();
}
