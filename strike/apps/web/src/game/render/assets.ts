import * as THREE from 'three';
import { packLater } from './texPack';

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
 * Steht die Seite still (Modelle aufbauen, Shader übersetzen), zählt das nicht: Fertige Dateien warten dann nur darauf,
 * verarbeitet zu werden.
 */
export async function whenLoaded(quietMs = 20000, maxMs = 120000): Promise<string[]> {
  const STEP = 250;
  let quiet = 0,
    total = 0,
    now = performance.now(),
    seen = settledCount;
  while (pending.size && quiet < quietMs && total < maxMs) {
    await Promise.race([Promise.all([...pending.keys()]), new Promise((r) => setTimeout(r, STEP))]);
    const d = Math.min(performance.now() - now, STEP * 2);
    now = performance.now();
    total += d;
    quiet = seen === settledCount ? quiet + d : 0;
    seen = settledCount;
  }
  // nach Ablauf der Wartezeit noch offene Ladevorgänge melden (Ladebildschirm geht trotzdem weg)
  for (const what of pending.values()) failures.push(`${what}: Zeitüberschreitung`);
  const f = failures;
  failures = [];
  return f;
}

const texLoader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();

/** Kantenlänge der Flächentexturen im Profil „Wettkampf“ und auf Grafikkarten ohne gepackte Texturen (sonst 2048) */
const COARSE = 1024;
let fine = true;
/** Volle oder halbierte Auflösung der Flächentexturen; wirkt auch auf bereits geladene */
export function setTextureDetail(full: boolean) {
  if (full === fine) return;
  fine = full;
  for (const t of [...texCache.values(), ...others]) {
    const from = t.userData.full as HTMLImageElement | undefined;
    if (!from) continue;
    // Neue Größe braucht einen neuen Speicherplatz auf der Grafikkarte
    t.dispose();
    fit(t, from);
  }
}
const others = new Set<THREE.Texture>();
/** Anderswo geladene Textur an die Auflösung des Profils binden: höchstens `limit` breit, wenn gespart werden soll */
export function fitDetail(t: THREE.Texture, limit: number) {
  t.userData.limit = limit;
  others.add(t);
  fit(t, t.image as HTMLImageElement);
}
function fit(t: THREE.Texture, img: HTMLImageElement) {
  if (!img) return;
  const limit = (t.userData.limit as number | undefined) ?? COARSE;
  t.userData.full = img.width > limit ? img : undefined;
  if (fine || img.width <= limit) t.image = img;
  else {
    const c = document.createElement('canvas');
    c.width = limit;
    c.height = Math.round((limit * img.height) / img.width);
    const x = c.getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    t.image = c;
  }
  t.needsUpdate = true;
}

/** Kachelbare Textur (wird sofort zurückgegeben und füllt sich, sobald das Bild geladen ist). Dateien auf `_nrm` sind Normalen. */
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
  const t = texLoader.load(assetUrl(path), (x) => (fit(x, x.image as HTMLImageElement), resolve()), undefined, (e) => reject(e));
  packLater(t, path.endsWith('_nrm.jpg') ? 'normal' : 'color');
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  texCache.set(key, t);
  return t;
}
