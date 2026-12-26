#!/usr/bin/env node
/**
 * Vorschaubilder aller Skins, Handschuhe, Kleidungsstücke und Kisten: fotografiert die echten 3D-Modelle auf der Bühne
 * des Spiels (itemStage.ts) und legt sie in ein Bild. Neu ausführen, wenn Gegenstände dazukommen oder sich Lacke ändern.
 *
 *   npx vite --port 5199 --config apps/web/vite.config.ts apps/web   (in einem zweiten Fenster)
 *   node tools/skins/shots.cjs [http://localhost:5199]
 *
 * CHROMIUM=/pfad/zum/browser, falls Playwright keinen eigenen Browser hat.
 * Ergebnis: apps/web/public/assets/paint/items.webp und apps/web/src/ui/itemSheet.ts (Reihenfolge der Bilder).
 */
const { chromium } = require('playwright');
const { writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const ROOT = resolve(__dirname, '../..');
const W = 384, H = 240, COLS = 8;

(async () => {
  const url = process.argv[2] ?? 'http://localhost:5199';
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W * 2, height: H * 2 } });
  p.on('pageerror', (e) => console.error(e.message));
  await p.route('**/src/main.tsx*', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await p.goto(url + '/?hd');
  await p.addStyleTag({ content: '*{margin:0} canvas{position:fixed;inset:0;width:100vw;height:100vh}' });
  const out = await p.evaluate(async ({ root, W, H, COLS }) => {
    const shared = await import(`/@fs${root}/packages/shared/src/index.ts`);
    const { ItemStage, showItem } = await import('/src/game/render/itemStage.ts');
    const canvas = document.createElement('canvas');
    document.body.replaceChildren(canvas);
    const st = new ItemStage(canvas);
    st.spin = false;
    cancelAnimationFrame(st.raf);
    st.floor.visible = false;
    const list = [
      ...shared.ITEMS.map((i) => [i.id, showItem(i)]),
      ...shared.SKINS.filter((k) => !k.paint).map((k) => [k.id, { kind: 'weapon', weapon: 'm4', skin: k.id }]),
      ...shared.CASES.map((c) => [`case_${c.id}`, { kind: 'case', id: c.id }]),
    ];
    const sheet = document.createElement('canvas');
    sheet.width = W * COLS;
    sheet.height = H * Math.ceil(list.length / COLS);
    const g = sheet.getContext('2d');
    g.imageSmoothingQuality = 'high';
    let n = 0;
    for (const [, show] of list) {
      await st.show(show);
      cancelAnimationFrame(st.raf);
      const c = st.content;
      st.margins(0, 0, 0, 0);
      st.r.toneMappingExposure = 1.05;
      if (show.kind === 'weapon') {
        // Schräg im Bild und hell: So bleibt der Lack auch klein gut zu erkennen
        const a = 0.3, w = c.w, h = c.h;
        st.turn.parent.rotation.z = a;
        Object.assign(c, { yaw: c.yaw - 0.16, w: w * Math.cos(a) + h * Math.sin(a), h: w * 0.93 * Math.sin(a) + h * Math.cos(a) });
        st.margins(-W * 0.12, -H * 0.12, -W * 0.12, -H * 0.12);
        st.r.toneMappingExposure = 1.7;
      } else st.turn.parent.rotation.z = 0;
      if (show.kind === 'case') Object.assign(c, { w: 1.36 });
      if (show.kind === 'figure') {
        // Brustbild: Kopf bis Knie
        c.h = 1.3;
        st.turn.position.y = -0.22;
      }
      st.pitch = st.want.pitch = show.kind === 'weapon' ? 0.1 : show.kind === 'case' ? 0.1 : 0;
      for (let i = 0; i < 3; i++) {
        st.draw(0.05);
        await new Promise((r) => setTimeout(r, 120));
      }
      st.draw(0.05);
      g.drawImage(canvas, (n % COLS) * W, Math.floor(n / COLS) * H, W, H);
      n++;
    }
    const blob = await new Promise((r) => sheet.toBlob(r, 'image/webp', 0.88));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { ids: list.map((x) => x[0]), webp: btoa(s) };
  }, { root: ROOT, W, H, COLS });
  writeFileSync(join(ROOT, 'apps/web/public/assets/paint/items.webp'), Buffer.from(out.webp, 'base64'));
  const rows = Math.ceil(out.ids.length / COLS);
  writeFileSync(
    join(ROOT, 'apps/web/src/ui/itemSheet.ts'),
    `/** Erzeugt von tools/skins/shots.cjs: Lage der Vorschaubilder in assets/paint/items.webp */\nexport const SHEET_COLS = ${COLS};\nexport const SHEET_ROWS = ${rows};\nexport const SHEET = [\n${out.ids.reduce((s, id, i) => s + (i % 8 ? ' ' : '  ') + `'${id}',` + (i % 8 === 7 ? '\n' : ''), '').trimEnd()}\n];\n`,
  );
  console.log(`${out.ids.length} Bilder, ${(out.webp.length * 0.75 / 1e6).toFixed(2)} MB`);
  await b.close();
})();
