import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HELI_PARTS } from '@strike/shared';
import { assetUrl, track } from './assets';
import { loadGltfJson } from './weaponModels';
import { packModel } from './texPack';

/**
 * Rettungshubschrauber (Deko 'vehicle', ZE Outbreak): Modell „Rescue Helicopter (low poly)“ von blueskinrulez,
 * CC BY 4.0 (siehe CREDITS.md), konvertiert von tools/assets/convert_vehicle.mjs. Knoten „body“ und „rotor“
 * (Ursprung auf der Rotorachse). Kollision: HELI_PARTS in packages/shared (aus denselben Maßen).
 */
let template: Promise<THREE.Object3D | null> | null = null;

function loadHeli(): Promise<THREE.Object3D | null> {
  return (template ??= track(loadGltfJson(new GLTFLoader(), assetUrl('props/heli.gltf.json')), 'props/heli.gltf.json')
    .then((gltf) => {
      packModel(gltf.scene);
      return gltf.scene as THREE.Object3D;
    })
    .catch(() => null));
}

/** Rotordrehung (rad/s) – emitters.ts leitet daraus die Blattfrequenz des Rotorgeräuschs ab. */
export const HELI_ROTOR_SPEED = 2.5;

/**
 * Baut den Hubschrauber: sofort eine Ersatzform aus den Kollisionskörpern (nie unsichtbare Hindernisse), die durch
 * das Modell ersetzt wird, sobald es geladen ist. Liefert die Gruppe und eine Animationsfunktion für den Rotor.
 */
export function buildHeli(std: (color: number, rough?: number, metal?: number) => THREE.Material, isDisposed: () => boolean) {
  const g = new THREE.Group();
  g.name = 'vehicle:heli';
  // nicht in die statische Zusammenfassung (mapRenderer.batchStatic): das Modell ersetzt die Ersatzform später
  g.userData.dynamic = true;
  const fallback = new THREE.Group();
  const bodyMat = std(0xc9b21c, 0.45, 0.2);
  for (const p of HELI_PARTS) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.hx * 2, p.y1 - p.y0, p.z1 - p.z0), bodyMat);
    m.position.set(0, (p.y0 + p.y1) / 2, (p.z0 + p.z1) / 2);
    fallback.add(m);
  }
  g.add(fallback);
  let rotor: THREE.Object3D | null = null;
  void loadHeli().then((tpl) => {
    if (!tpl || isDisposed()) return;
    const model = tpl.clone(true);
    model.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        c.userData.sharedGeo = true;
      }
    });
    rotor = model.getObjectByName('rotor') ?? null;
    if (rotor) rotor.userData.dynamic = true;
    for (const c of fallback.children) (c as THREE.Mesh).geometry.dispose();
    g.remove(fallback);
    g.add(model);
    model.updateMatrixWorld(true);
  });
  const animate = (_t: number, dt: number) => {
    if (rotor) rotor.rotation.y += dt * HELI_ROTOR_SPEED;
  };
  return { group: g, animate };
}
