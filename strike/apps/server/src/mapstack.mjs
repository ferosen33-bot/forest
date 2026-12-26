/**
 * Übersetzt Stellen im verkleinerten Spielcode („index-abc.js:12:345“) in Datei und Zeile des Quellcodes. Eigener Thread, weil das
 * Einlesen der 12 MB großen Zuordnung gut eine halbe Sekunde dauert – so lange stünde sonst jedes laufende Match still.
 */
import { readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';

const { dir, frames } = workerData;
const maps = new Map();
const load = (file) => {
  if (!maps.has(file)) {
    let m = null;
    try {
      m = new SourceMap(JSON.parse(readFileSync(join(dir, `${file}.map`), 'utf8')));
    } catch {
      /* Datei einer älteren Fassung: bleibt unübersetzt */
    }
    maps.set(file, m);
  }
  return maps.get(file);
};
parentPort.postMessage(
  frames.map(({ file, line, col }) => {
    const e = load(file)?.findEntry(line - 1, col - 1);
    return e?.originalSource ? { file: e.originalSource, line: e.originalLine + 1, col: e.originalColumn + 1, fn: e.name ?? '' } : null;
  }),
);
