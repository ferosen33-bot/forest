import * as THREE from 'three';

/**
 * Laden externer Assets (CC0, siehe CREDITS.md) aus `public/assets/`.
 * Alle Ladevorgänge werden mitgezählt, damit der Ladebildschirm erst verschwindet, wenn Texturen,
 * Himmel und Modelle da sind (statt sichtbar „nachzuploppen“).
 */

/** Basis-URL: funktioniert im Dev-Server, im Produktions-Build und im Offline-Build (relativer Pfad). */
export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}assets/${path}`;
}

const pending = new Map<Promise<unknown>, string>();
let failures: string[] = [];
let settledCount = 0;

export function track<T>(p: Promise<T>, what: string): Promise<T> {
  const q = p.catch((e: unknown) => {
    failures.push(`${what}: ${(e as Error)?.message ?? e}`);
    throw e;
  });
  const settled = q.then(
    () => undefined,
    () => undefined,
  );
  pending.set(settled, what);
  void settled.finally(() => {
    pending.delete(settled);
    settledCount++;
  });
  return q;
}

/**
 * Wartet, bis alle bisher gestarteten (und währenddessen nachgereichten) Ladevorgänge fertig sind. Bei langsamer
 * Leitung wird weiter gewartet, solange noch etwas ankommt; aufgegeben wird erst nach `quietMs` ohne Fortschritt.
 */
export async function whenLoaded(quietMs = 20000, maxMs = 120000): Promise<string[]> {
  const start = performance.now();
  let last = start,
    seen = settledCount;
  while (pending.size && performance.now() - last < quietMs && performance.now() - start < maxMs) {
    if (seen !== settledCount) {
      seen = settledCount;
      last = performance.now();
    }
    await Promise.race([Promise.all([...pending.keys()]), new Promise((r) => setTimeout(r, 250))]);
  }
  // nach Ablauf der Wartezeit noch offene Ladevorgänge melden (Ladebildschirm geht trotzdem weg)
  for (const what of pending.values()) failures.push(`${what}: Zeitüberschreitung`);
  const f = failures;
  failures = [];
  return f;
}

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();

/** Kachelbare Textur (wird sofort zurückgegeben und füllt sich, sobald das Bild geladen ist). */
export function loadTexture(path: string, srgb: boolean, anisotropy = 8): THREE.Texture {
  const key = `${path}:${srgb}`;
  const hit = texCache.get(key);
  if (hit) {
    hit.anisotropy = Math.max(hit.anisotropy, anisotropy);
    return hit;
  }
  let resolve!: () => void, reject!: (e: unknown) => void;
  void track(
    new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    }),
    path,
  ).catch(() => undefined);
  const t = texLoader.load(assetUrl(path), () => resolve(), undefined, (e) => reject(e));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  texCache.set(key, t);
  return t;
}
