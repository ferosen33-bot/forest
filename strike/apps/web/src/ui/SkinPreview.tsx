import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WEAPON_BY_ID } from '@strike/shared';
import { buildWeaponModel, preloadWeaponModels } from '../game/render/weaponModels';

/** Drehende 3D-Vorschau einer Waffe mit Skin (eigener kleiner Renderer, wird beim Schließen freigegeben). */
export function SkinPreview({ weaponId, skin }: { weaponId: string; skin: string | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; holder: THREE.Group; fit: number } | null>(null);

  useEffect(() => {
    const canvas = ref.current!;
    let r: THREE.WebGLRenderer;
    try {
      r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    } catch {
      return; // ohne WebGL keine Vorschau – die Auswahl funktioniert trotzdem
    }
    r.setPixelRatio(Math.min(2, window.devicePixelRatio));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2, 3, 2);
    scene.add(key);
    const cam = new THREE.PerspectiveCamera(30, 2, 0.05, 20);
    const holder = new THREE.Group();
    scene.add(holder);
    state.current = { r, scene, cam, holder, fit: 1 };
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * r.getPixelRatio())) {
        r.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      holder.rotation.y = Math.PI / 2 + Math.sin((performance.now() - t0) / 2400) * 0.45;
      // Abstand so, dass die Waffe (Länge fit) die Breite zu ~72 % füllt (Drehung eingerechnet)
      const d = state.current!.fit / (2 * Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) / 0.72;
      cam.position.set(0, d * 0.12, d);
      cam.lookAt(0, 0, 0);
      r.render(scene, cam);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      scene.environment?.dispose();
      r.dispose();
      state.current = null;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const show = () => {
      const s = state.current;
      const def = WEAPON_BY_ID[weaponId];
      if (!s || !def || !alive) return;
      s.holder.clear();
      const g = buildWeaponModel(def, true, skin);
      // Modell um den Mittelpunkt drehen und passend in den Bildausschnitt setzen
      const box = new THREE.Box3().setFromObject(g);
      const c = box.getCenter(new THREE.Vector3());
      g.position.sub(c);
      s.holder.add(g);
      const size = box.getSize(new THREE.Vector3());
      s.fit = Math.max(0.2, size.z, size.x);
    };
    show();
    void preloadWeaponModels().then(show);
    return () => {
      alive = false;
    };
  }, [weaponId, skin]);

  return <canvas ref={ref} className="skin-preview" data-testid="skin-preview" />;
}
