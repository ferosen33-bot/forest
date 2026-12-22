/**
 * Berechnet die Griffhaltungen der Ego-Arme (dev/grips.ts) im Browser und schreibt src/game/render/grips.gen.ts.
 *   1. cd apps/web && npx vite --port 5199      2. node tools/assets/write_grips.mjs
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const base = process.argv[2] ?? 'http://localhost:5199/dev/grips.html';
const ids = 'p9,vector45,magnum,wasp,mako,breacher,tempest,ak,m4,falcon,marksman,awm,scout,knife,frag,flash,smoke,fire'.split(',');
const JOBS = 4;
const parts = await Promise.all(
  Array.from({ length: JOBS }, async (_, k) => {
    const p = await b.newPage();
    p.on('console', (m) => /Abzug|Kontakt/.test(m.text()) && console.log(m.text()));
    await p.goto(`${base}?w=40&ids=${ids.filter((_, i) => i % JOBS === k)}`);
    await p.waitForFunction('window.ok', null, { timeout: 280000 });
    return p.evaluate(() => window.info);
  }),
);
const all = Object.assign({}, ...parts);
const g = Object.fromEntries(ids.map((id) => [id, all[id]]));
await b.close();
const arr = (a) => `[${a.join(', ')}]`;
const one = (h) => `{ p: ${arr(h.p)}, f: ${arr(h.f)}, t: ${arr(h.t)}, c: ${arr(h.c)} }`;
const body = Object.entries(g).map(([id, v]) => `  ${id}: {\n${Object.entries(v).map(([k, h]) => `    ${k}: ${one(h)},`).join('\n')}\n  },`);
fs.writeFileSync(
  new URL('../../apps/web/src/game/render/grips.gen.ts', import.meta.url),
  `import type { Grip } from './fparms';\n\n/** Erzeugt von tools/assets/write_grips.mjs (Löser: apps/web/dev/grips.ts) – nicht von Hand ändern.\n * r = rechte Hand am Griff, l = linke Hand am Vorderschaft bzw. stützend, m = linke Hand am Magazin\n * b = Hand am Durchladehebel (links; bei awm und scout rechts)\n * nur Revolver: e = Handballen am Ausstoßer, s = linke Hand mit Schnelllader */\nexport const GRIPS: Record<string, { r: Grip; l?: Grip; m?: Grip; b?: Grip; e?: Grip; s?: Grip }> = {\n${body.join('\n')}\n};\n`,
);
console.log(Object.keys(g).length, 'Waffen geschrieben');
