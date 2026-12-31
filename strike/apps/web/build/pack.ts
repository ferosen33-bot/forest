import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getMap, MAPS } from '@strike/shared';
import { propsFor } from '../src/game/render/props';
import { fromText, toDense } from '../src/game/render/bytes';
import { PIECES } from '../src/game/audio/musicManifest.gen';
import { compactOf, encodeCompact } from '../src/game/render/gi/compact';
import { decodePlanes } from '../src/game/render/gi/format';
import type { Pack } from '../src/game/render/packCodec';
import { BIG, imageType, packBytes, packModel, type Gltf } from './packModel';

/**
 * Letzter Schritt des Builds: fasst die Modelle unter `assets/` zu Paketen zusammen (Format siehe `packCodec.ts`),
 * löscht die Einzeldateien aus dem Build-Ordner und trägt das Verzeichnis in `index.html` ein. `public/` bleibt unberührt.
 *
 *   npx tsx build/pack.ts <Build-Ordner> [--artefakt]
 *
 * Aufteilung: Was zusammen gebraucht wird, liegt zusammen (Waffen; Objekte, die auf denselben Maps stehen). Teamfiguren
 * bleiben einzeln, damit das Menü die gezeigte zuerst lädt.
 */

const out = resolve(process.argv[2] ?? 'dist'), assets = join(out, 'assets');

const files = new Map<string, number>(); // neu geschriebene Dateien
const drop = new Set<string>(); // aus dem Build zu löschende Dateien
const write = (path: string, data: Uint8Array | string) => {
  writeFileSync(join(assets, path), data);
  files.set(path, statSync(join(assets, path)).size);
};

/** Wie viele Modelle eine Bilddatei benutzen (geteilte bleiben eigene Dateien) */
function usage(models: Map<string, Gltf>) {
  const n = new Map<string, number>();
  for (const [path, j] of models) for (const im of j.images ?? []) if (im.uri) n.set(dirOf(path) + im.uri, (n.get(dirOf(path) + im.uri) ?? 0) + 1);
  return n;
}
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/') + 1);

/** Paket je Modell */
function groups(): (path: string) => string {
  const maps = MAPS.map((m) => getMap(m.id)), use = new Map<string, string[]>();
  for (const m of maps) for (const id of propsFor(m)) use.set(id, [...(use.get(id) ?? []), m.id]);
  return (path) => {
    const [dir, file] = path.split('/'), id = file.replace('.gltf.json', '');
    if (dir === 'weapons') return 'waffen';
    if (dir === 'characters') return /^(anims|motion|body_male|fphands)$/.test(id) ? 'figuren' : /^(fig_z|fig_hazmat|fig_mutant|zombiearms)/.test(id) ? 'zombies' : /^fig_survivor/.test(id) ? 'ueberlebende' : id;
    const on = use.get(id);
    if (!on) return id;
    // Name aus den Maps: bleibt gleich, solange sich die Verteilung nicht ändert
    return on.length === maps.length ? 'grundstock' : on.join('-');
  };
}

const models = new Map<string, Gltf>();
let before = 0;
for (const dir of ['characters', 'props', 'weapons'])
  for (const f of readdirSync(join(assets, dir)).filter((f) => f.endsWith('.gltf.json')).sort()) {
    const text = readFileSync(join(assets, dir, f), 'utf8');
    before += text.length;
    models.set(`${dir}/${f}`, JSON.parse(text) as Gltf);
  }
if (!models.size) throw new Error(`Keine Modelle in ${assets} – schon gepackt?`);
mkdirSync(join(assets, 'packs'), { recursive: true });
const shared = usage(models), groupOf = groups(), packs = new Map<string, Pack>();
for (const [path, j] of models) {
  const g = groupOf(path);
  if (!packs.has(g)) packs.set(g, {});
  const dir = dirOf(path), id = path.slice(dir.length).replace('.gltf.json', '');
  packs.get(g)![path] = packModel(j, {
    take: (uri) => {
      const file = dir + uri, full = join(assets, file);
      // Waffenbilder lädt weaponModels.ts auch einzeln, geteilte Bilder sollen nicht doppelt in Pakete
      if (dir === 'weapons/' || shared.get(file)! > 1 || statSync(full).size >= BIG) return null;
      drop.add(file);
      return new Uint8Array(readFileSync(full));
    },
    put: (n, image) => {
      const name = `${id}_t${n}.${imageType(image) === 'image/webp' ? 'webp' : 'jpg'}`;
      write(dir + name, image);
      return name;
    },
  });
  drop.add(path);
}
// Winzige Pakete in eine gemeinsame Datei: Sie laden ohnehin sofort, und jede Datei zählt gegen die Grenze der Artefakt-Seite
const tiny = [...packs].filter(([, p]) => JSON.stringify(p).length < 100 * 1024 && Object.keys(p).every((k) => k.startsWith('props/')));
if (tiny.length > 1) {
  packs.set('kleinzeug', Object.assign({}, ...tiny.map(([, p]) => p)) as Pack);
  for (const [name] of tiny) packs.delete(name);
}
const index: Record<string, string[]> = {};
for (const [name, pack] of packs) {
  write(`packs/${name}.json`, JSON.stringify(pack));
  index[`packs/${name}.json`] = Object.keys(pack);
}
for (const f of drop) {
  if (!f.endsWith('.json')) before += statSync(join(assets, f)).size;
  rmSync(join(assets, f));
}
// Licht, Himmel und Bergketten: dieselben Bytes in der dichteren Schreibweise. Himmelslicht (RGBE) und Höhen (16 Bit)
// schrumpfen dazu mit Differenz und Deflate auf gut die Hälfte, die Lichtdateien sind schon gepackt
for (const dir of ['gi', 'sky', 'backdrop'])
  for (const f of readdirSync(join(assets, dir)).filter((f) => f.endsWith('.json'))) {
    const j = JSON.parse(readFileSync(join(assets, dir, f), 'utf8')) as Record<string, unknown>;
    for (const [k, cs, per] of [['data', 1, 4], ['heights', 2, 1]] as const) {
      if (dir === 'gi' || typeof j[k] !== 'string') continue;
      const { text, cut } = packBytes(fromText(j[k] as string), cs, per);
      j[k] = text;
      j.cut = cut;
    }
    const whole = j.parts ? (j.data as string) : null;
    for (const k of ['data', 'tiles', 'light']) if (typeof j[k] === 'string' && (j[k] as string)[0] !== '~') j[k] = toDense(fromText(j[k] as string));
    const parts = j.parts as Record<string, string> | undefined;
    // Tageslicht der Insel: überall in voller Größe, nur der Tester bekommt die kleine Fassung
    const small = (id: string, text: string) => toDense(process.argv.includes('--artefakt') ? encodeCompact(decodePlanes(fromText(text)), compactOf(id)) : fromText(text));
    if (parts) {
      for (const k of Object.keys(parts)) if (parts[k][0] !== '~') parts[k] = small(k, parts[k]);
      j.data = small('sky', whole!);
    }
    writeFileSync(join(assets, dir, f), JSON.stringify(j));
  }

// Der Tester auf der Artefakt-Seite hat nur begrenzt Platz: dort nur die Stücke, die music.ts ihm zuteilt
if (process.argv.includes('--artefakt')) for (const [id, p] of Object.entries(PIECES)) if (!('tester' in p)) rmSync(join(assets, 'music', `${id}.mp3`));

const html = join(out, 'index.html'), page = readFileSync(html, 'utf8'), mark = '<script type="module"';
if (!page.includes(mark)) throw new Error('index.html ohne Einstiegsskript');
writeFileSync(html, page.replace(mark, `<script>globalThis.__strikePacks = ${JSON.stringify(index)}</script>\n    ${mark}`));

const walk = (d: string): number[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [statSync(join(d, e.name)).size]));
const sizes = walk(out), total = sizes.reduce((a, b) => a + b, 0);
const after = [...files.values()].reduce((a, b) => a + b, 0), mb = (n: number) => (n / 1e6).toFixed(1).replace('.', ',');
console.log(`${models.size} Modelle in ${packs.size} Paketen, ${files.size - packs.size} Bilder ausgelagert: ${mb(before)} → ${mb(after)} MB, jetzt ${sizes.length} Dateien mit ${mb(total)} MB`);
// Grenzen der Artefakt-Seite je Fassung: 512 Dateien, 256 MiB. Nur die Offline-Fassung kommt dorthin
if (process.argv.includes('--artefakt') && (sizes.length > 512 || total > 256 * 2 ** 20)) throw new Error(`Zu groß für die Artefakt-Seite: ${sizes.length} von 512 Dateien, ${mb(total)} von ${mb(256 * 2 ** 20)} MB`);
if (process.argv.includes('--liste')) for (const [f, n] of [...files].filter(([f]) => f.startsWith('packs/')).sort((a, b) => b[1] - a[1])) console.log(`  ${mb(n)} MB  ${f}  ${index[f].length}`);
