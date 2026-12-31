/**
 * Shop- und Bibliotheksbilder für Steam aus Bildern des Spiels (tools/store/quellen: Hintergründe und freigestellte Figuren,
 * beides mit der Spielgrafik gerechnet). Größen nach https://partner.steamgames.com/doc/store/assets
 * NODE_PATH=$(npm root -g) npx tsx tools/store/bilder.mts [name…]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.join(import.meta.dirname, '../..');
const out = path.join(root, 'desktop/steam/bilder');
const data = (f: string, type: string) => `data:${type};base64,${readFileSync(f).toString('base64')}`;
const src = (n: string) => {
  const f = path.join(import.meta.dirname, 'quellen', n);
  if (!existsSync(f)) throw new Error(`Quelle fehlt: ${f}`);
  return data(f, 'image/webp');
};
const font = data(path.join(root, 'node_modules/@fontsource/chakra-petch/files/chakra-petch-latin-700-normal.woff2'), 'font/woff2');

const mark = (h: number) => `<svg style="height:${h}px;width:${h}px;flex:none" viewBox="0 0 64 64"><path d="M14 4H50L60 14V50L50 60H14L4 50V14Z" fill="rgba(8,12,18,.88)" stroke="#fff" stroke-width="2.6"/><path d="M18 46L32 16H41L27 46Z" fill="#ff6a1a"/><path d="M30 50L44 20H52L38 50Z" fill="#19d3ff"/></svg>`;
/** Schriftzug; h = Höhe der großen Zeile */
const logo = (h: number, stacked = true) => `<div class="logo" style="font-size:${h}px;${stacked ? '' : 'flex-direction:row'}">
  ${stacked ? '' : mark(h * 1.25)}
  <div class="words">${stacked ? `<div class="pre">${mark(h * 0.52)}<span>PROJECT</span></div>` : '<div class="pre"><span>PROJECT</span></div>'}<div class="main">STRIKE</div></div></div>`;

interface Fig {
  f: string;
  /** Höhe in % des Bildes, Mitte in % der Breite, Unterkante in % */
  h: number;
  x: number;
  y: number;
  flip?: boolean;
  z?: number;
}
interface Pic {
  w: number;
  h: number;
  bg?: { f: string; pos?: string; size?: string; dim?: number; blur?: number };
  figs?: Fig[];
  logo?: { h: number; css: string; row?: boolean };
  /** Abdunklung hinter dem Logo (CSS-Hintergrund) */
  shade?: string;
  png?: boolean;
  quality?: number;
}

/** KRAWALL und DEAD AIR Rücken an Rücken; h und y in % der Bildhöhe, cx = Berührungspunkt, gap = halber Abstand in % der Breite */
const DUO = (h: number, y: number, cx = 50, gap = 13): Fig[] => [
  { f: 'raven.webp', h, x: cx - gap, y, z: 1 },
  { f: 'aegis.webp', h: h * 0.98, x: cx + gap, y, z: 2 },
];
const DOWN = 'linear-gradient(180deg,transparent 40%,rgba(5,8,14,.55) 66%,rgba(5,8,14,.94) 100%)';
const LEFT = 'linear-gradient(90deg,rgba(5,8,14,.9) 0%,rgba(5,8,14,.72) 34%,transparent 66%)';

const PICS: Record<string, Pic> = {
  header: { w: 920, h: 430, bg: { f: 'insel.webp', pos: '50% 40%', blur: 2 }, figs: DUO(172, -80, 77, 11.5), shade: LEFT, logo: { h: 104, css: 'left:40px;top:50%;transform:translateY(-50%)' } },
  klein: { w: 462, h: 174, bg: { f: 'insel.webp', pos: '50% 40%', dim: 0.62, blur: 2 }, logo: { h: 104, css: 'left:50%;top:50%;transform:translate(-50%,-50%)' } },
  haupt: { w: 1232, h: 706, bg: { f: 'insel.webp', pos: '50% 40%', blur: 2.5 }, figs: DUO(150, -62, 50, 14), shade: DOWN, logo: { h: 150, css: 'left:50%;bottom:34px;transform:translateX(-50%)' } },
  hoch: { w: 748, h: 896, bg: { f: 'insel.webp', pos: '52% 40%', size: 'auto 100%', blur: 2.5 }, figs: DUO(112, -26, 50, 20), shade: DOWN, logo: { h: 150, css: 'left:50%;bottom:44px;transform:translateX(-50%)' } },
  bibliothek: { w: 600, h: 900, bg: { f: 'insel.webp', pos: '52% 40%', size: 'auto 100%', blur: 2.5 }, figs: DUO(96, -10, 50, 21), shade: DOWN, logo: { h: 122, css: 'left:50%;bottom:44px;transform:translateX(-50%)' } },
  held: { w: 3840, h: 1240, bg: { f: 'insel.webp', pos: '8% 58%', size: '146%', blur: 9 }, figs: DUO(170, -84, 50, 9), shade: 'linear-gradient(90deg,rgba(5,8,14,.5),transparent 60%)' },
  hintergrund: { w: 1438, h: 810, bg: { f: 'insel.webp', dim: 0.42, blur: 3 }, shade: 'radial-gradient(ellipse at 50% 30%,transparent 30%,rgba(5,8,14,.85) 100%)' },
  logo: { w: 1280, h: 560, png: true, logo: { h: 330, css: 'left:50%;top:50%;transform:translate(-50%,-50%)' } },
};

const html = (p: Pic) => `<!doctype html><style>
@font-face{font-family:CP;font-weight:700;src:url(${font})}
*{box-sizing:border-box;margin:0}body{width:${p.w}px;height:${p.h}px;overflow:hidden;position:relative;font-family:CP;font-weight:700;background:transparent}
.fill{position:absolute;inset:0}.fig{position:absolute;transform:translateX(-50%);filter:drop-shadow(0 0 ${p.h * 0.05}px rgba(255,170,110,.28)) drop-shadow(0 ${p.h * 0.01}px ${p.h * 0.02}px rgba(0,0,0,.55))}
.logo{position:absolute;display:flex;flex-direction:column;align-items:center;gap:.2em;color:#fff;line-height:.8;white-space:nowrap}
.words{display:flex;flex-direction:column;align-items:stretch}.pre{display:flex;align-items:center;gap:.16em;margin-bottom:.12em}.pre span{font-size:.41em;letter-spacing:.36em;color:#e8eef6;text-shadow:0 .03em .12em rgba(0,0,0,.85)}
.main{font-size:1em;letter-spacing:.035em;background:linear-gradient(90deg,#ff6a1a 4%,#ff8a45 34%,#e9dccb 50%,#5fdcff 66%,#19d3ff 96%);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 .03em .06em rgba(0,0,0,.8))}
</style><body>
${p.bg ? `<div class="fill" style="inset:${p.bg.blur ? -p.bg.blur * 4 : 0}px;background:url(${src(p.bg.f)}) ${p.bg.pos ?? '50% 50%'}/${p.bg.size ?? 'cover'} no-repeat;filter:contrast(1.14) brightness(${p.bg.dim ?? 0.92}) saturate(1.38)${p.bg.blur ? ` blur(${p.bg.blur}px)` : ''}"></div>` : ''}
${p.figs ? `<div class="fill" style="mix-blend-mode:screen;background:radial-gradient(ellipse 48% 80% at 12% 62%,rgba(255,106,26,.42),transparent),radial-gradient(ellipse 46% 80% at 92% 55%,rgba(25,160,255,.36),transparent)"></div><div class="fill" style="background:linear-gradient(180deg,rgba(8,12,26,.5),transparent 34%)"></div>` : ''}
${(p.figs ?? []).map((g) => `<img class="fig" src="${src(g.f)}" style="height:${g.h}%;left:${g.x}%;bottom:${g.y}%;z-index:${g.z ?? 1}">`).join('')}
${p.shade ? `<div class="fill" style="background:${p.shade};z-index:3"></div>` : ''}
${p.logo ? `<div style="position:absolute;z-index:4;${p.logo.css}"><div style="position:relative">${logo(p.logo.h, !p.logo.row).replace('class="logo"', 'class="logo" data-l').replace('position:absolute', '')}</div></div>` : ''}
</body>`.replace('class="logo" data-l style="', 'class="logo" style="position:static;');

const want = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROMIUM });
await Promise.all(
  Object.entries(PICS)
    .filter(([n]) => !want.length || want.includes(n))
    .map(async ([n, p]) => {
      const page = await b.newPage({ viewport: { width: p.w, height: p.h } });
      await page.setContent(html(p));
      await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
      await page.screenshot({ path: path.join(out, `${n}.${p.png ? 'png' : 'jpg'}`), ...(p.png ? { omitBackground: true } : { type: 'jpeg', quality: p.quality ?? 92 }) });
      await page.close();
    }),
);
await b.close();
console.log('fertig');
