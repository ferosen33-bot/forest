import * as THREE from 'three';
import { PHOTO_TEXTURES } from './assetManifest.gen';
import { keepImage } from './download';
import { packLater, packStack, packWanted } from './texPack';

/**
 * Laden externer Assets (CC0, siehe CREDITS.md) aus `public/assets/`.
 * Alle Ladevorgänge werden mitgezählt, damit der Ladebildschirm erst verschwindet, wenn Texturen,
 * Himmel und Modelle da sind (statt sichtbar „nachzuploppen“).
 */
export { assetUrl } from './download';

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
export async function whenLoaded(quietMs = 45000, maxMs = 300000, share?: (done: number) => void): Promise<string[]> {
  const STEP = 250;
  const start = settledCount;
  let best = 0;
  waitingFor++;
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
    // Anteil fertiger Dateien; neu hinzugekommene lassen die Anzeige nicht zurückspringen
    const all = settledCount - start + pending.size;
    if (share && all) share((best = Math.max(best, (settledCount - start) / all)));
  }
  waitingFor--;
  // nach Ablauf der Wartezeit noch offene Ladevorgänge melden (Ladebildschirm geht trotzdem weg)
  for (const what of pending.values()) failures.push(`${what}: Zeitüberschreitung`);
  const f = failures;
  failures = [];
  return f;
}

/** Laufende Ladebildschirme: Was danach noch ankommt, ist ein Nachzügler */
let waitingFor = 0;
let late: (() => void) | null = null,
  lateTimer: ReturnType<typeof setTimeout> | undefined;
/** Meldet sich, wenn Bilder erst nach dem Ladebildschirm ankommen (gesammelt, höchstens alle 2 s) */
export function onLateImages(cb: (() => void) | null) {
  late = cb;
  clearTimeout(lateTimer);
  lateTimer = undefined;
}
function arrived() {
  if (waitingFor || !late || lateTimer !== undefined) return;
  lateTimer = setTimeout(() => ((lateTimer = undefined), late?.()), 2000);
}

const FLAT: Tone = [128, 128, 255],
  DULL: Tone = [255, 205, 0];
type Tone = readonly [number, number, number];
const tones = new Map<string, HTMLCanvasElement>();
/** Ein Bildpunkt in der mittleren Farbe: steht da, bis das Bild kommt. Ohne Bild wäre die Fläche schwarz. */
function toneImage(c: Tone): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = c.join();
  let i = tones.get(key);
  if (!i) {
    i = document.createElement('canvas');
    i.width = i.height = 1;
    const g = i.getContext('2d');
    if (!g) return null;
    g.fillStyle = `rgb(${key})`;
    g.fillRect(0, 0, 1, 1);
    tones.set(key, i);
  }
  return i;
}

export interface TexOpts {
  srgb: boolean;
  /** so auf der Grafikkarte packen; `null` = nicht packen (Bilder mit Transparenz, Masken) */
  pack: 'color' | 'normal' | null;
  anisotropy?: number;
  flipY?: boolean;
  repeat?: boolean;
  /** Farbe, bis das Bild da ist */
  tone: Tone;
  /** gehört zu einer Map (siehe `packLater`) */
  ofMap?: boolean;
  /** größte Breite, wenn das Profil spart (siehe `fitDetail`) */
  limit?: number;
}
export const TONES = { flat: FLAT, dull: DULL, white: [255, 255, 255] as Tone };

/**
 * Textur aus einer Bilddatei: sofort benutzbar (mittlere Farbe) und mit Bild, sobald es geladen ist. Kommt es auch nach
 * mehreren Versuchen nicht, läuft das Spiel mit der Farbe weiter und probiert es im Hintergrund immer wieder.
 */
export function assetTexture(path: string, o: TexOpts): THREE.Texture {
  const t = new THREE.Texture();
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = o.anisotropy ?? 8;
  t.flipY = o.flipY ?? true;
  if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const first = toneImage(o.tone);
  if (first) {
    t.image = first;
    t.needsUpdate = true;
  }
  void track(
    new Promise<void>((yes, no) => {
      void keepImage(path, no).then((img) => {
        if (!img) return;
        // Neue Größe braucht einen neuen Speicherplatz auf der Grafikkarte
        t.dispose();
        if (o.limit) (t.userData.limit = o.limit), others.add(t);
        fit(t, img);
        if (o.pack) packLater(t, o.pack, o.ofMap);
        yes();
        arrived();
      });
    }),
    path,
  ).catch(() => undefined);
  return t;
}

/**
 * Mehrere gleich große Bilder als Schichten einer Textur (Böden des Geländes): sofort benutzbar in den mittleren Farben,
 * scharf nach dem Packen (`TexPacker.run`, hinter dem Ladebildschirm).
 */
export function assetStack(paths: string[], o: { srgb: boolean; pack: 'color' | 'normal'; tones: Tone[] }): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(new Uint8Array(o.tones.flatMap((c) => [...c, 255])), 1, 1, paths.length);
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  void Promise.all(paths.map((p) => track(new Promise<HTMLImageElement>((yes, no) => void keepImage(p, no).then((i) => i && yes(i))), p).catch(() => null))).then((all) => {
    const images = all.filter((i) => i !== null);
    if (images.length !== paths.length) return;
    packStack(t, images, o.pack);
    arrived();
  });
  return t;
}

const texCache = new Map<string, THREE.Texture>();

/** Kantenlänge der Flächentexturen im Profil „Wettkampf“ und auf Grafikkarten ohne gepackte Texturen (sonst 2048) */
const COARSE = 1024;
let fine = true;
/** Volle oder halbierte Auflösung der Flächentexturen; wirkt auch auf bereits geladene */
export function setTextureDetail(full: boolean) {
  if (full === fine) return;
  fine = full;
  for (const t of new Set([...texCache.values(), ...others])) {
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
    packWanted(hit);
    hit.anisotropy = Math.max(hit.anisotropy, anisotropy);
    return hit;
  }
  const what = /([^/]+)_(col|nrm|nr|arm)\.(?:jpg|webp)$/.exec(path);
  const t = assetTexture(path, {
    srgb,
    anisotropy,
    ofMap: true,
    pack: path.endsWith('_nrm.jpg') ? 'normal' : 'color',
    tone: what?.[2] === 'col' ? (PHOTO_TEXTURES[what[1]]?.avg ?? [128, 124, 118]) : what?.[2] === 'arm' ? DULL : FLAT,
  });
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  texCache.set(key, t);
  packWanted(t);
  return t;
}
