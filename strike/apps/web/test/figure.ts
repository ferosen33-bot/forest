import fs from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import * as THREE from 'three';
import { WEAPON_BY_ID, type ActionInfo } from '@strike/shared';
import { preloadCharacters, type RigCharacter } from '../src/game/render/rig';
import { CharacterModel, type CharKind, type CharState } from '../src/game/render/characters';

/** Echte Figuren mit echtem Skelett und echten Animationen (nur Texturen fehlen) */
export async function loadFigures() {
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_u, done) => {
    const t = new THREE.Texture() as THREE.Texture<HTMLImageElement>;
    queueMicrotask(() => done?.(t));
    return t;
  });
  vi.stubGlobal('fetch', async (url: string) => new Response(fs.readFileSync(path.resolve(__dirname, '../public/assets', String(url).replace(/^.*assets\//, '')))));
  // Texturen in der Figurendatei: der glTF-Lader legt dafür Blob-Adressen an, die Node nicht braucht
  vi.stubGlobal('self', { URL: { createObjectURL: () => 'blob:', revokeObjectURL: () => undefined } });
  await preloadCharacters();
}

export const NONE: ActionInfo = { pin: 0, thrown: 0, melee: 0 };

/** `aegis2`, `raven3` … = Aussehen 2, 3 der Seite */
export type TestKind = CharKind | `${'aegis' | 'raven' | 'survivor'}${2 | 3 | 4}`;
export function figure(weapon: string, over: Partial<CharState> = {}, kind: TestKind = 'aegis', scale = 1) {
  const c = new CharacterModel(kind.replace(/\d$/, '') as CharKind, scale, 0, +(/\d$/.exec(kind)?.[0] ?? 1) - 1);
  const s: CharState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: WEAPON_BY_ID[weapon], action: NONE, ...over };
  const bone = (n: string) => c.root.getObjectByName(n)!;
  const at = (n: string) => bone(n).getWorldPosition(new THREE.Vector3());
  /** Drehung des Knochens zum Blick des Spielers */
  const yaw = (n: string) => {
    const e = bone(n).matrixWorld.elements;
    return Math.atan2(e[8], e[10]);
  };
  const run = (sec: number, each?: () => void) => {
    for (let i = 0; i < Math.round(sec * 60); i++) {
      c.update(s, 1 / 60, 0);
      c.root.updateMatrixWorld(true);
      each?.();
    }
  };
  run(1);
  return { c, s, run, bone, yaw, at, rig: (c as unknown as { rig: RigCharacter }).rig };
}
