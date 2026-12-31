/** Himmel der Insel zu mehreren Uhrzeiten: sky.html?h=6,8,13&yaw=250&pitch=12&fov=70&w=640&cols=3&q=medium&day=0 (yaw in Grad ab Norden im Uhrzeigersinn; `sun`/`moon` = dorthin) */
import * as THREE from 'three';
import { EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, BloomEffect } from 'postprocessing';
import { dayState } from '../src/game/render/island/dayCycle';
import { IslandSky, SKY_QUALITY, skyBloom } from '../src/game/render/island/islandSky';

const q = new URLSearchParams(location.search),
  num = (k: string, d: number) => Number(q.get(k) ?? d);
const hs = (q.get('h') ?? '6,8,13,18,19.8,20.6,22').split(',').map(Number),
  w = num('w', 640),
  h = Math.round((w * 9) / 16),
  cols = num('cols', 3);
document.body.style.cssText = `margin:0;background:#000;display:grid;grid-template-columns:repeat(${cols},${w}px)`;
const r = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
r.setSize(w, h, false);
const cam = new THREE.PerspectiveCamera(num('fov', 70), w / h, 0.1, 2000);
const run = async () => {
  const sky = await IslandSky.load(r, SKY_QUALITY[(q.get('q') ?? 'medium') as 'medium']);
  const scene = new THREE.Scene();
  scene.add(sky.group);
  const c = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType });
  c.setSize(w, h, false);
  c.addPass(new RenderPass(scene, cam));
  const bloom = new BloomEffect({ intensity: 0.9, luminanceThreshold: 0.82, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.7 });
  c.addPass(new EffectPass(cam, bloom, new ToneMappingEffect({ mode: ToneMappingMode.AGX })));
  for (const t of hs) {
    const s = dayState(t, num('day', 0));
    const t0 = performance.now();
    sky.update(s, 1000 + t * 120, 0.016);
    sky.update(s, 1000 + t * 120, 0.016);
    const y = q.get('yaw') ?? '250',
      yaw = y === 'sun' ? Math.atan2(s.sun[0], -s.sun[2]) + 0.25 : y === 'moon' ? Math.atan2(s.moon[0], -s.moon[2]) + 0.25 : (Number(y) * Math.PI) / 180;
    const p = (num('pitch', 12) * Math.PI) / 180;
    cam.lookAt(Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p));
    // Belichtung ungefähr wie im Spiel
    r.toneMappingExposure = num('exp', 1) * Math.min(3, Math.pow((s.sky.sun + s.sky.moon + 0.25 * s.light.power) / 1.9, -0.3));
    const b = skyBloom(s);
    bloom.luminanceMaterial.threshold = b.threshold;
    bloom.luminanceMaterial.smoothing = b.smoothing;
    c.render(0.016);
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;color:#fff;font:14px sans-serif';
    const img = new Image();
    img.src = r.domElement.toDataURL('image/jpeg', 0.92);
    img.style.display = 'block';
    box.append(img, Object.assign(document.createElement('span'), { textContent: `${t} h  Sonne ${s.sunEl.toFixed(1)}°  ${(performance.now() - t0).toFixed(0)} ms` }));
    (box.lastChild as HTMLElement).style.cssText = 'position:absolute;left:8px;top:6px;text-shadow:0 1px 3px #000';
    document.body.append(box);
  }
  document.title = 'fertig';
};
run().catch((e) => ((document.title = 'fertig'), document.body.append(String(e.stack ?? e))));
