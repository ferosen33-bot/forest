import { GAME } from '@strike/shared';
import { noticeSeen } from './legal';
import { serverBase } from './net/api';
import { OFFLINE_ONLY } from './offline';
import { settings } from './settings';

/**
 * Meldet Abstürze an den Spielserver, damit sie jemand beheben kann. Geschickt werden Fehlertext, Stelle im Programm, Bildschirm bzw.
 * Modus und Map und die Fassung des Spiels – kein Name, kein Konto (die Anfrage trägt keine Anmeldung). Der Server bereinigt den
 * Text noch einmal (server/errors.ts). Abschaltbar in den Einstellungen; die Offline-Fassung schickt nie etwas.
 */
export type ErrorKind = 'fehler' | 'promise' | 'anzeige' | 'bild' | 'webgl';

/** Wo der Spieler gerade ist; gesetzt von App und Game */
export const errorPlace = { screen: 'menu', game: '' };

/** So viele verschiedene Fehler je Besuch; danach bringt ein weiterer nichts Neues */
const MAX = 5;
const sent = new Set<string>();
let ownNames: () => (string | undefined)[] = () => [];

/** Nicht unser Fehler oder erwartbar: Erweiterungen im Browser, Leitung weg, Erlaubnis verweigert, abgebrochene Anfragen */
export function isNoise(name: string, message: string, stack: string): boolean {
  if (/(?:chrome|moz|safari-web)-extension:/.test(stack)) return true;
  if (['AbortError', 'NotAllowedError', 'SecurityError', 'NetworkError'].includes(name)) return true;
  return /^(?:Script error\.?|ResizeObserver loop .*|Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/.test(message);
}

/** NVIDIA, AMD … aus der Bezeichnung der Grafikkarte; das genaue Modell bleibt auf dem Gerät */
export function gpuFamily(gpu: string): string | undefined {
  return (
    [
      ['NVIDIA', /nvidia|geforce/i],
      ['AMD', /\bamd\b|radeon/i],
      ['Intel', /intel/i],
      ['Apple', /apple/i],
      ['Qualcomm', /adreno/i],
      ['ARM', /\bmali\b/i],
    ] as const
  ).find(([, re]) => re.test(gpu))?.[0];
}

export function errorBody(kind: ErrorKind, e: unknown, names: (string | undefined)[], gpu?: string) {
  const err = e instanceof Error ? e : new Error(typeof e === 'string' ? e : 'Unbekannter Fehler');
  // Erst ersetzen, dann kürzen: Ein halber Name am Ende bliebe sonst stehen. Der Verlauf beginnt mit demselben Text wie die Meldung.
  const clean = (s: string, max: number) => names.reduce<string>((t, n) => (n && n.length > 2 ? t.split(n).join('[Name]') : t), s).slice(0, max);
  const message = clean(`${err.name}: ${err.message}`, 500);
  // Ohne die eigene Adresse vor jeder Zeile passt ein längerer Verlauf in die Meldung
  const stack = clean((err.stack ?? '').split(globalThis.location?.origin ?? '\0').join(''), 5000);
  return { kind, message, stack, place: errorPlace.game || errorPlace.screen, version: GAME.version, gpu };
}

/** Gibt zurück, ob gemeldet wurde (auch schon früher in diesem Besuch) */
export function reportError(kind: ErrorKind, e: unknown, gpu?: string): boolean {
  const { name = '', message = '', stack = '' } = (e ?? {}) as Partial<Error>;
  if (OFFLINE_ONLY || !settings.get().errorReports || !noticeSeen() || isNoise(name, message, stack)) return false;
  const body = errorBody(kind, e, ownNames(), gpu && gpuFamily(gpu));
  const key = `${kind} ${body.message}`;
  if (sent.has(key)) return true;
  if (sent.size >= MAX) return false;
  sent.add(key);
  // keepalive: geht auch noch hinaus, wenn die Seite gleich neu lädt
  void fetch(`${serverBase()}/api/errors`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true, credentials: 'omit' }).catch(() => {});
  return true;
}

export function watchErrors(names: typeof ownNames) {
  ownNames = names;
  addEventListener('error', (ev) => {
    // Fehlende Bilder o. Ä. melden sich hier ohne Fehlerobjekt
    if (ev.error) reportError('fehler', ev.error);
  });
  addEventListener('unhandledrejection', (ev) => reportError('promise', ev.reason));
}
