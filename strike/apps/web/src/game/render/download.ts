/**
 * Dateien laden, die sicher ankommen müssen: höchstens `SLOTS` gleichzeitig, und ein Fehlversuch (Verbindung abgerissen,
 * Server gerade überlastet) wird wiederholt. Ohne das blieb eine Fläche bis zum Neuladen der Seite schwarz, sobald ihr
 * Bild ein einziges Mal nicht durchkam.
 */

/** Basis-URL: funktioniert im Dev-Server, im Produktions-Build und im Offline-Build (relativer Pfad). */
export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}assets/${path}`;
}

const SLOTS = 16;
/** Pausen zwischen den Versuchen; danach gilt die Datei als nicht geladen */
const PAUSES = [300, 900, 2500, 6000, 12000];
/** Bilder an Modellen: Fehlt eines, bliebe das Modell für immer ohne Bild – hier länger probieren */
export const PATIENT = [...PAUSES, 20000, 30000, 60000, 60000];
/** So lange darf ein einzelner Versuch dauern, bevor ein neuer beginnt */
const HUNG = 90000;

let busy = 0;
/** Wartende: erst Bilder und Modelle, dann Klänge */
const queue: [(() => void)[], (() => void)[]] = [[], []];
async function slot<T>(job: () => Promise<T>, later: boolean): Promise<T> {
  if (busy < SLOTS) busy++;
  else await new Promise<void>((go) => queue[later ? 1 : 0].push(go)); // übernimmt den Platz eines Fertigen
  try {
    return await job();
  } finally {
    const next = queue[0].shift() ?? queue[1].shift();
    if (next) next();
    else busy--;
  }
}

/** Antwort des Servers, bei der ein neuer Versuch nichts ändert */
class Final extends Error {}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface RetryOpts {
  pauses?: readonly number[];
  /** hinter Bildern und Modellen anstellen */
  later?: boolean;
  /** Obergrenze je Versuch (ms) */
  hung?: number;
}

/** Führt `job` aus, bis er gelingt oder die Pausen aufgebraucht sind */
export async function retry<T>(job: () => Promise<T>, { pauses = PAUSES, later = false, hung = HUNG }: RetryOpts = {}): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await slot(() => limited(job(), hung), later);
    } catch (e) {
      if (e instanceof Final || i >= pauses.length) throw e;
      await sleep(pauses[i] * (0.8 + Math.random() * 0.4));
    }
  }
}
function limited<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error('Zeitüberschreitung')), ms)))]).finally(() => clearTimeout(t));
}

/** Lädt eine Datei unter `assets/`; auch ein Abriss mitten in der Übertragung wird wiederholt */
export function getAsset<T>(path: string, read: (r: Response) => Promise<T>, opts?: RetryOpts): Promise<T> {
  return retry(async () => {
    const r = await fetch(assetUrl(path));
    // 408/425/429 und Serverfehler gehen vorbei, „gibt es nicht“ bleibt
    if (!r.ok) throw new (r.status >= 500 || [408, 425, 429].includes(r.status) ? Error : Final)(`HTTP ${r.status}`);
    return read(r);
  }, opts);
}
export const getJson = <T>(path: string, opts?: RetryOpts) => getAsset(path, (r) => r.json() as Promise<T>, opts);
export const getBuffer = (path: string, opts?: RetryOpts) => getAsset(path, (r) => r.arrayBuffer(), opts);
export const getBlob = (path: string, opts?: RetryOpts) => getAsset(path, (r) => r.blob(), opts);

/** Ein Versuch, ein Bild zu laden */
function image(url: string): Promise<HTMLImageElement> {
  return new Promise((yes, no) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => yes(i);
    i.onerror = () => no(new Error('Bild nicht geladen'));
    i.src = url;
  });
}
export const getImage = (path: string, opts?: RetryOpts) => retry(() => image(assetUrl(path)), opts);
/** Hört nicht auf, bis das Bild da ist: nach den schnellen Versuchen alle 20 s einer. `missed` meldet das erste Aufgeben */
export async function keepImage(path: string, missed: (e: unknown) => void, wanted: () => boolean = () => true): Promise<HTMLImageElement | null> {
  try {
    return await getImage(path);
  } catch (e) {
    missed(e);
  }
  while (wanted()) {
    await sleep(20000);
    const i = await getImage(path, { pauses: [], later: true }).catch(() => null);
    if (i) return i;
  }
  return null;
}
