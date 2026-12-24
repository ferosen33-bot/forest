// Bettet die JPEG-Texturen von Props in deren .gltf.json ein und löscht die Einzeldateien (weniger Dateien, gleiche Bilder).
//   node tools/assets/embed_textures.mjs --max <kB je Prop> [--dry]     alle Props, deren Texturen zusammen kleiner sind
//   node tools/assets/embed_textures.mjs <id> …                         nur diese
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';

const DIR = new URL('../../apps/web/public/assets/props/', import.meta.url).pathname;
const args = process.argv.slice(2);
const dry = args.includes('--dry');
const max = args.includes('--max') ? Number(args[args.indexOf('--max') + 1]) * 1024 : Infinity;
const only = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--max');
const files = readdirSync(DIR).filter((f) => f.endsWith('.gltf.json'));
const load = (f) => JSON.parse(readFileSync(DIR + f, 'utf8'));
// Texturen, die mehrere Props gemeinsam nutzen, bleiben Einzeldateien
const users = new Map();
const uris = (j) => (j.images ?? []).map((i) => i.uri).filter((u) => u && !u.startsWith('data:'));
for (const f of files) for (const u of new Set(uris(load(f)))) users.set(u, (users.get(u) ?? 0) + 1);

let freed = 0,
  bytes = 0;
for (const f of files) {
  const id = f.replace('.gltf.json', '');
  if (only.length && !only.includes(id)) continue;
  const j = load(f);
  const mine = [...new Set(uris(j))].filter((u) => users.get(u) === 1 && existsSync(DIR + u));
  const size = mine.reduce((s, u) => s + statSync(DIR + u).size, 0);
  const uri = j.buffers?.[0]?.uri ?? '';
  if (!mine.length || size > max || j.buffers.length !== 1 || !uri.startsWith('data:')) continue;
  const head = uri.slice(0, uri.indexOf(',') + 1);
  const chunks = [Buffer.from(uri.slice(head.length), 'base64')];
  let at = chunks[0].length;
  const view = new Map();
  for (const u of mine) {
    const pad = (4 - (at % 4)) % 4;
    if (pad) chunks.push(Buffer.alloc(pad));
    at += pad;
    const b = readFileSync(DIR + u);
    view.set(u, j.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }) - 1);
    chunks.push(b);
    at += b.length;
  }
  j.images = j.images.map((i) => {
    if (!view.has(i.uri)) return i;
    const { uri: u, ...rest } = i;
    return { ...rest, mimeType: /\.png$/i.test(u) ? 'image/png' : 'image/jpeg', bufferView: view.get(u) };
  });
  j.buffers[0].uri = head + Buffer.concat(chunks).toString('base64');
  j.buffers[0].byteLength = at;
  freed += mine.length;
  bytes += size;
  console.log(id.padEnd(16), mine.length, 'Dateien', (size / 1024).toFixed(0), 'kB');
  if (dry) continue;
  writeFileSync(DIR + f, JSON.stringify(j));
  for (const u of mine) rmSync(DIR + u);
}
console.log(dry ? 'würde einbetten:' : 'eingebettet:', freed, 'Dateien,', (bytes / 1048576).toFixed(1), 'MB');
