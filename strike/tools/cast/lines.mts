/** Alle gesprochenen Zeilen als JSON (für voices.py): [Kennung, Stimme, Text] */
import { CAST } from '../../packages/shared/src/cast';
import { RAUSCHEN } from '../../apps/web/src/game/audio/rauschen';

const out = [
  ...Object.entries(RAUSCHEN).flatMap(([cue, l]) => l.map((t, i) => [`r_${cue}_${i}`, 'rauschen', t])),
  ...CAST.flatMap((p) => p.hello.map((t, i) => [`${p.id}_${i}`, p.id, t])),
];
console.log(JSON.stringify(out));
