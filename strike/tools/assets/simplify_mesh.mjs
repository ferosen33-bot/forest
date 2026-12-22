// Vereinfacht ein Dreiecksnetz (meshoptimizer) auf mehrere Zielgrößen; Aufruf durch prepare_figures.py.
// Eingabe: <ordner>/{pos,attr,idx}.bin + Zielzahlen; Ausgabe: <ordner>/lod<i>.bin (Uint32-Indizes in die Eingabe-Ecken)
import fs from 'node:fs';
import { MeshoptSimplifier as S } from 'meshoptimizer';
await S.ready;
const [dir, attrs, ...targets] = process.argv.slice(2);
const f32 = (n) => new Float32Array(new Uint8Array(fs.readFileSync(`${dir}/${n}.bin`)).buffer);
const pos = f32('pos'), attr = f32('attr'), n = +attrs;
let idx = new Uint32Array(new Uint8Array(fs.readFileSync(`${dir}/idx.bin`)).buffer);
const w = [0.25, 0.25, 0.25, 1.2, 1.2].slice(0, n);
targets.forEach((t, i) => {
  const [out, err] = S.simplifyWithAttributes(idx, pos, 3, attr, n, w, null, Math.min(idx.length, +t * 3), 0.2, i ? ['Prune'] : []);
  idx = new Uint32Array(out);
  fs.writeFileSync(`${dir}/lod${i}.bin`, idx);
  console.log(`  lod${i}: ${idx.length / 3} Dreiecke, Fehler ${err.toFixed(4)}`);
});
