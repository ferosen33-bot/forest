/**
 * Erfolge für das Partnerportal von Steam: Symbole (256 × 256) und die beiden CSV-Dateien für „Bulk Import“.
 * NODE_PATH=$(npm root -g) npx tsx tools/store/erfolge.mts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ACHIEVEMENTS } from '../../packages/shared/src/achievements';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.join(import.meta.dirname, '../..');
const out = path.join(root, 'desktop/steam/erfolge');
mkdirSync(out, { recursive: true });

const ENGLISH: Record<string, [string, string]> = {
  MATCH_1: ['Arrived', 'Finish your first match'],
  MATCH_50: ['Regular', 'Finish 50 matches'],
  WIN_1: ['First Win', 'Win a match'],
  WIN_40: ['Laurels', 'Win 40 matches'],
  KILL_100: ['Warmed Up', 'Take out 100 opponents'],
  KILL_1000: ['Feared', 'Take out 1000 opponents'],
  HEADSHOT_25: ['Steady Hand', '25 headshots'],
  HEADSHOT_150: ['Between the Eyes', '150 headshots'],
  MVP_10: ['Round Hero', 'Be the most valuable player of a round 10 times'],
  ESCAPE_1: ['Escaped', 'Win a match of Zombie Escape'],
  ESCAPE_10: ['Immune', 'Win 10 matches of Zombie Escape'],
  RANK_PLACED: ['Placed', 'Finish your Ranked placement matches'],
  RANK_VANGUARD: ['Vanguard', 'Reach the rank Vanguard'],
  RANK_APEX: ['Signal to All', 'Reach the rank Apex'],
  CASE_1: ['Unboxed', 'Get your first item from a case'],
  CASE_12: ['Collection', 'Own 12 items from cases'],
  CASE_RARE: ['Lucky Strike', 'Own an item of the Icon tier'],
  DRESSED: ['Tailored', 'Own gloves and an outfit from cases'],
};
for (const a of ACHIEVEMENTS) if (!ENGLISH[a.id]) throw new Error(`Englischer Text fehlt: ${a.id}`);

const q = (s: string) => `"${s.replaceAll('"', '""')}"`;
writeFileSync(path.join(out, 'definitions.csv'), ['api_name,setid,permission,spoiler,archived,progress_stat_name,progress_stat_min,progress_stat_max', ...ACHIEVEMENTS.map((a) => `${a.id},,Client,false,false,,,`)].join('\n') + '\n');
writeFileSync(
  path.join(out, 'localization.csv'),
  ['api_name,field,english,german', ...ACHIEVEMENTS.flatMap((a) => [`${a.id},name,${q(ENGLISH[a.id][0])},${q(a.name)}`, `${a.id},description,${q(ENGLISH[a.id][1])},${q(a.text)}`])].join('\n') + '\n',
);

/** Zeichen in einem Feld von 100 × 100 */
const G = {
  gate: '<path d="M22 82V38a28 28 0 0 1 56 0v44H64V40a14 14 0 0 0-28 0v42Z"/><path d="M50 50l14 16H56v16H44V66H36Z"/>',
  cup: '<path d="M30 18h40v6h12v10a16 16 0 0 1-15 16 20 20 0 0 1-12 10v10h9v10H36V70h9V60a20 20 0 0 1-12-10A16 16 0 0 1 18 34V24h12Zm0 12h-6v4a10 10 0 0 0 6 9Zm40 0v13a10 10 0 0 0 6-9v-4Z" fill-rule="evenodd"/>',
  laurel: '<ellipse cx="39.8" cy="81.4" rx="10.5" ry="4.6" transform="rotate(-10 39.8 81.4)"/><ellipse cx="27.5" cy="74.1" rx="10.5" ry="4.6" transform="rotate(15 27.5 74.1)"/><ellipse cx="19.4" cy="62.4" rx="10.5" ry="4.6" transform="rotate(40 19.4 62.4)"/><ellipse cx="17.0" cy="48.3" rx="10.5" ry="4.6" transform="rotate(65 17.0 48.3)"/><ellipse cx="20.9" cy="34.5" rx="10.5" ry="4.6" transform="rotate(90 20.9 34.5)"/><ellipse cx="30.1" cy="23.6" rx="10.5" ry="4.6" transform="rotate(115 30.1 23.6)"/><ellipse cx="60.2" cy="81.4" rx="10.5" ry="4.6" transform="rotate(10 60.2 81.4)"/><ellipse cx="72.5" cy="74.1" rx="10.5" ry="4.6" transform="rotate(-15 72.5 74.1)"/><ellipse cx="80.6" cy="62.4" rx="10.5" ry="4.6" transform="rotate(-40 80.6 62.4)"/><ellipse cx="83.0" cy="48.3" rx="10.5" ry="4.6" transform="rotate(-65 83.0 48.3)"/><ellipse cx="79.1" cy="34.5" rx="10.5" ry="4.6" transform="rotate(-90 79.1 34.5)"/><ellipse cx="69.9" cy="23.6" rx="10.5" ry="4.6" transform="rotate(-115 69.9 23.6)"/><path d="M50 28l6.5 13.5 15 2-11 10.400 2.700 14.800L50 61.500l-13.200 7.200 2.700-14.800-11-10.400 15-2Z"/>',
  aim: '<path d="M46 12h8v14a25 25 0 0 1 20 20h14v8H74a25 25 0 0 1-20 20v14h-8V74a25 25 0 0 1-20-20H12v-8h14a25 25 0 0 1 20-20Zm4 22a16 16 0 1 0 0 32 16 16 0 0 0 0-32Z" fill-rule="evenodd"/><circle cx="50" cy="50" r="6"/>',
  skull: '<path d="M50 14c-21 0-34 14-34 32 0 11 5 19 13 24v14h10v-8h6v8h10v-8h6v8h10V70c8-5 13-13 13-24 0-18-13-32-34-32ZM36 42a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm28 0a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM50 58l5 9H45Z" fill-rule="evenodd"/>',
  head: '<path d="M50 20c-13 0-22 9-22 22 0 9 4 16 10 20v6c-12 3-20 9-23 20h70c-3-11-11-17-23-20v-6c6-4 10-11 10-20 0-13-9-22-22-22Z"/><path d="M47 6h6v14h-6ZM47 60h6v14h-6ZM16 37h14v6H16ZM70 37h14v6H70Z"/><path d="M50 16a24 24 0 1 1 0 48 24 24 0 0 1 0-48Zm0 5a19 19 0 1 0 0 38 19 19 0 0 0 0-38Z" fill-rule="evenodd" fill="#0a0e14"/><circle cx="50" cy="40" r="5" fill="#0a0e14"/>',
  star: '<path d="M50 10l12 26 28 4-20 20 5 29-25-14-25 14 5-29-20-20 28-4Z"/>',
  run: '<circle cx="60" cy="19" r="9"/><path d="M52 31l-20 6-7 16 8 4 6-12 8-2-8 20-20 9 4 9 24-10 5-9 11 10-3 18 10 1 4-22-13-14 5-12 7 9 14 2 1-9-11-1-11-14Z"/>',
  spores: '<path d="M50 14a18 18 0 0 1 16 26l3 2a18 18 0 1 1-11 28v-4a18 18 0 0 0 5-20 18 18 0 0 0-26 0 18 18 0 0 0 5 20v4a18 18 0 1 1-11-28l3-2a18 18 0 0 1 16-26Zm0 9a9 9 0 0 0-8 14 24 24 0 0 1 16 0 9 9 0 0 0-8-14Zm0 27a7 7 0 1 1 0 14 7 7 0 0 1 0-14Z" fill-rule="evenodd"/>',
  chev1: '<path d="M50 30l34 26v18L50 50 16 74V56Z"/>',
  chev2: '<path d="M50 16l34 24v16L50 34 16 56V40Z"/><path d="M50 44l34 24v16L50 62 16 84V68Z"/>',
  apex: '<path d="M50 8l10 24 24-10-10 24 14 12-30 34H42L12 58l14-12L16 22l24 10Zm0 34L36 58l14 16 14-16Z" fill-rule="evenodd"/>',
  crate: '<path d="M50 12l36 16v42L50 88 14 70V28Zm0 10L27 32l23 10 23-10ZM22 40v25l24 12V51Zm56 0L54 51v26l24-12Z" fill-rule="evenodd"/>',
  crates: '<path d="M50 8l22 10v22L50 50 28 40V18Zm0 8l-12 5 12 5 12-5Z" fill-rule="evenodd"/><path d="M27 48l21 9v22L27 90 6 79V57Zm0 8l-12 5 12 5 12-5Zm46-8l21 9v22L73 90 52 79V57Zm0 8l-12 5 12 5 12-5Z" fill-rule="evenodd"/>',
  gem: '<path d="M28 18h44l18 22-40 46L10 40Zm4 8L22 38h16l8-12Zm22 0l8 12h16L68 26Zm-4 4l-6 8h12ZM24 46l18 22-7-22Zm18 0l8 28 8-28Zm23 0l-7 22 18-22Z" fill-rule="evenodd"/>',
  wear: '<path d="M36 14l14 8 14-8 24 14-8 20-10-4v42H30V44l-10 4-8-20Z"/>',
};
const LOOK: Record<string, [keyof typeof G, string, string]> = {
  MATCH_1: ['gate', '#ff6a1a', ''],
  MATCH_50: ['gate', '#ff6a1a', '50'],
  WIN_1: ['cup', '#ffb02e', ''],
  WIN_40: ['laurel', '#ffb02e', '40'],
  KILL_100: ['aim', '#19d3ff', '100'],
  KILL_1000: ['skull', '#19d3ff', '1000'],
  HEADSHOT_25: ['head', '#ff3d6e', '25'],
  HEADSHOT_150: ['head', '#ff3d6e', '150'],
  MVP_10: ['star', '#ffb02e', '10'],
  ESCAPE_1: ['run', '#7ddc4a', ''],
  ESCAPE_10: ['spores', '#7ddc4a', '10'],
  RANK_PLACED: ['chev1', '#3fd8a2', ''],
  RANK_VANGUARD: ['chev2', '#19d3ff', ''],
  RANK_APEX: ['apex', '#ff6a1a', ''],
  CASE_1: ['crate', '#8d6bff', ''],
  CASE_12: ['crates', '#8d6bff', '12'],
  CASE_RARE: ['gem', '#ff3d6e', ''],
  DRESSED: ['wear', '#8d6bff', ''],
};
const font = readFileSync(path.join(root, 'node_modules/@fontsource/chakra-petch/files/chakra-petch-latin-700-normal.woff2')).toString('base64');
const icon = (id: string) => {
  const [g, c, n] = LOOK[id];
  const s = n ? 1.35 : 1.6;
  const y = n ? 108 : 128;
  return `<svg id="${id}" xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <radialGradient id="b${id}" cx="50%" cy="34%" r="80%"><stop offset="0" stop-color="${c}" stop-opacity=".62"/><stop offset=".55" stop-color="${c}" stop-opacity=".16"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
    <linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="${c}"/></linearGradient>
    <filter id="s${id}" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000" flood-opacity=".65"/></filter>
  </defs>
  <rect width="256" height="256" fill="#0a0e14"/><rect width="256" height="256" fill="url(#b${id})"/>
  <path d="M-20 214L150 -20h34L14 214ZM70 276L270 -4v44L104 276Z" fill="#fff" opacity=".05"/>
  <path d="M34 10H222L246 34V222L222 246H34L10 222V34Z" fill="none" stroke="${c}" stroke-width="5"/>
  <path d="M10 60V34L34 10H60M196 246h26l24-24v-26" fill="none" stroke="#fff" stroke-width="5"/>
  <g transform="translate(128 ${y}) scale(${s}) translate(-50 -50)" fill="url(#g${id})" filter="url(#s${id})">${G[g]}</g>
  ${n ? `<text x="128" y="222" text-anchor="middle" font-family="CP" font-weight="700" font-size="46" letter-spacing="2" fill="#fff" stroke="#0a0e14" stroke-width="7" paint-order="stroke">${n}</text>` : ''}
</svg>`;
};
const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.setContent(`<style>@font-face{font-family:CP;font-weight:700;src:url(data:font/woff2;base64,${font})}body{margin:0;font:700 10px CP}svg{float:left}</style>${ACHIEVEMENTS.map((a) => icon(a.id)).join('')}`);
await p.evaluate(() => document.fonts.ready);
for (const a of ACHIEVEMENTS) await p.locator(`#${a.id}`).screenshot({ path: path.join(out, `${a.id}_ACHIEVED.png`) });
if (process.env.BOGEN) await p.screenshot({ path: process.env.BOGEN, fullPage: true });
await b.close();
console.log(`${ACHIEVEMENTS.length} Erfolge → ${out}`);
