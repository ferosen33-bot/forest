#!/usr/bin/env node
/**
 * Porträts der zwölf Personen (packages/shared/src/cast.ts): fotografiert die echten Spielfiguren mit eigenem Licht.
 *
 *   npx vite --port 5199 --config apps/web/vite.config.ts apps/web   (in einem zweiten Fenster)
 *   node tools/cast/portraits.cjs <zielordner> [http://localhost:5199] [nur diese Figuren, mit Komma]
 *
 * Ergebnis: je Figur ein PNG mit durchsichtigem Grund; danach tools/cast/pack.py.
 */
const { chromium } = require('playwright');
const { writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const [, , OUT, url = 'http://localhost:5199', only] = process.argv;
const W = 720, H = 900;
/** Figur → Haltung: Drehung, Blick, Kamerahöhe, Abstand, Farbe des Kantenlichts links/rechts */
const SHOTS = {
  raven: [0.55, 0, 1.52, 1], raven2: [-0.5, 0, 1.52, 1], raven3: [0.45, 0, 1.52, 1], raven4: [-0.45, 0, 1.52, 1],
  aegis: [-0.55, 0, 1.52, 1], aegis2: [0.5, 0, 1.52, 1], aegis3: [-0.45, 0, 1.52, 1], aegis4: [0.45, 0, 1.52, 1],
  survivor: [0.5, 0, 1.52, 1], survivor2: [-0.5, 0, 1.52, 1], survivor3: [0.45, 0, 1.52, 1], survivor4: [-0.45, 0, 1.52, 1],
};
(async () => {
  mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', (e) => console.error(e.message));
  await p.route('**/src/main.tsx*', (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await p.goto(url + '/?hd');
  for (const [fig, shot] of Object.entries(SHOTS)) {
    if (only && !only.split(',').includes(fig)) continue;
    const png = await p.evaluate(async ({ fig, shot, W, H }) => {
      const THREE = await import('/@id/three');
      const { RoomEnvironment } = await import('/@id/three/examples/jsm/environments/RoomEnvironment.js');
      const { CharacterModel } = await import('/src/game/render/characters.ts');
      const { preloadCharacters } = await import('/src/game/render/rig.ts');
      const canvas = document.createElement('canvas');
      const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      r.setPixelRatio(1);
      r.setSize(W * 2, H * 2, false);
      r.toneMapping = THREE.AgXToneMapping;
      r.toneMappingExposure = 1.35;
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(r);
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.24;
      const light = (c, i, x, y, z) => { const l = new THREE.DirectionalLight(c, i); l.position.set(x, y, z); scene.add(l); return l; };
      const side = shot[0] > 0 ? 1 : -1;
      const key = light(0xfff0e0, 3.4, 1.9 * side, 2.9, 2.6);
      key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0005; key.shadow.normalBias = 0.012;
      Object.assign(key.shadow.camera, { left: -0.9, right: 0.9, top: 2.1, bottom: 0, near: 0.5, far: 8 });
      light(0xffffff, 7, -2.4 * side, 1.9, -1.8);
      light(0xffffff, 4, 2.8 * side, 1.4, -2);
      const kind = fig.replace(/\d$/, ''), look = Number(/\d$/.exec(fig)?.[0] ?? 1) - 1;
      await preloadCharacters([fig]);
      const m = new CharacterModel(kind, 1, 3, look);
      m.setWear({}, true);
      scene.add(m.root);
      const cam = new THREE.PerspectiveCamera(20, W / H, 0.1, 20);
      cam.position.set(0, shot[2] + 0.02, 2.55 * shot[3]);
      cam.lookAt(0, shot[2], 0);
      const s = { x: 0, y: 0, z: 0, yaw: Math.PI + shot[0], pitch: shot[1], duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: null };
      for (let i = 0; i < 40; i++) m.update(s, 0.05, i * 0.05);
      for (let i = 0; i < 6; i++) { r.render(scene, cam); await new Promise((q) => setTimeout(q, 350)); }
      r.render(scene, cam);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, W, H);
      r.dispose(); r.forceContextLoss();
      return c.toDataURL('image/png').slice(22);
    }, { fig, shot, W, H });
    writeFileSync(join(OUT, fig + '.png'), Buffer.from(png, 'base64'));
    console.log(fig);
  }
  await b.close();
})();
