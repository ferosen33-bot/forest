import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PATIENT, assetUrl, getJson, retry } from './download';
import { fromText } from './bytes';
import { unpackModel, type Pack, type PackedModel } from './packCodec';

/**
 * Modelle laden: im fertigen Build aus Paketen (`build/pack.ts` trägt in `index.html` ein, welche Datei wo steckt), sonst
 * aus den einzelnen glTF-Dateien in `public/`.
 */
interface PackIndex {
  /** Paketdatei → Modelle darin */
  [file: string]: string[];
}
const index = (globalThis as { __strikePacks?: PackIndex }).__strikePacks;
const where = new Map<string, string>();
for (const [file, models] of Object.entries(index ?? {})) for (const m of models) where.set(m, file);

/** Geladene Pakete, solange noch Modelle daraus fehlen (danach gibt sie der Speicher frei) */
const packs = new Map<string, { data: Promise<Pack>; left: number }>();

/** Bilder eines Modells, die in eigenen Dateien liegen: Ein Fehlversuch darf das Modell nicht für immer ohne Bild lassen */
const steady = new WeakSet<GLTFLoader>();
type Load = (url: string, ok: (x: unknown) => void, progress: undefined, no: (e: unknown) => void) => unknown;
function steadyImages(loader: GLTFLoader) {
  if (steady.has(loader)) return;
  steady.add(loader);
  // als Letztes angemeldet: gilt auch für einen Bildlader, den ein anderer Zusatz eingesetzt hat
  loader.register((parser) => {
    const own = (parser as unknown as { textureLoader: { load: Load } }).textureLoader,
      load = own.load.bind(own);
    own.load = (url, ok, _p, no) => {
      if (/^(blob|data):/.test(url)) return load(url, ok, undefined, no);
      void retry(() => new Promise((a, b) => load(url, a, undefined, b)), { pauses: PATIENT }).then(ok, no);
      return undefined;
    };
    return { name: 'strike-steady-images' };
  });
}

async function fromPack(path: string, file: string): Promise<PackedModel> {
  let p = packs.get(file);
  if (!p) packs.set(file, (p = { data: getJson<Pack>(file), left: index![file].length }));
  try {
    const m = (await p.data)[path];
    if (!m) throw new Error(`fehlt in ${file}`);
    if (--p.left === 0) packs.delete(file);
    return m;
  } catch (e) {
    packs.delete(file); // ein späterer Versuch lädt neu
    throw e;
  }
}

/**
 * Lädt ein Modell (Pfad unter `assets/`) und setzt es im Speicher zu einem GLB-Container zusammen – so wird keine
 * data:-URL nachgeladen (CSP-sicher).
 */
export async function loadModel(loader: GLTFLoader, path: string) {
  const file = where.get(path);
  let gltf: { buffers?: { uri?: string; byteLength: number }[] }, bin: Uint8Array;
  if (file) {
    const m = await fromPack(path, file);
    gltf = m.gltf as typeof gltf;
    bin = await unpackModel(m);
  } else {
    gltf = await getJson(path);
    const b0 = gltf.buffers?.[0], uri = /^data:[^;]*;base64,/.exec(b0?.uri ?? '');
    if (!b0?.uri || !uri) throw new Error('glTF ohne eingebetteten Puffer');
    bin = fromText(b0.uri.slice(uri[0].length));
    delete b0.uri;
  }
  steadyImages(loader);
  // Basis-Pfad für Texturen in eigenen Dateien
  return loader.parseAsync(glb(gltf, bin), assetUrl(path.slice(0, path.lastIndexOf('/') + 1)));
}

function glb(gltf: unknown, bin: Uint8Array): ArrayBuffer {
  const pad = (n: number) => (4 - (n % 4)) % 4;
  const js = new TextEncoder().encode(JSON.stringify(gltf)), jl = js.length + pad(js.length), bl = bin.length + pad(bin.length);
  const out = new ArrayBuffer(28 + jl + bl), dv = new DataView(out), u8 = new Uint8Array(out);
  const words = [0x46546c67 /* glTF */, 2, out.byteLength, jl, 0x4e4f534a /* JSON */];
  words.forEach((w, i) => dv.setUint32(i * 4, w, true));
  u8.set(js, 20);
  u8.fill(32, 20 + js.length, 20 + jl);
  dv.setUint32(20 + jl, bl, true);
  dv.setUint32(24 + jl, 0x004e4942 /* BIN */, true);
  u8.set(bin, 28 + jl);
  return out;
}
