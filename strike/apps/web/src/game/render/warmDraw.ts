import * as THREE from 'three';

/**
 * Macht für ein einziges Bild alles in der Szene sichtbar, auch was hinter der Kamera liegt oder erst später
 * gebraucht wird. Unter Windows übersetzt der Browser Shader erst beim ersten echten Zeichnen endgültig und lädt
 * Texturen und Netze erst dann auf die Grafikkarte. Geschieht das hinter dem Ladebildschirm, stockt es nicht im Spiel.
 * Gibt eine Funktion zurück, die den alten Zustand wiederherstellt.
 */
export function showAll(root: THREE.Object3D): () => void {
  const undo: (() => void)[] = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) return;
    if (!o.visible) {
      o.visible = true;
      undo.push(() => (o.visible = false));
    }
    if (o.frustumCulled) {
      o.frustumCulled = false;
      undo.push(() => (o.frustumCulled = true));
    }
    const im = o as THREE.InstancedMesh;
    if (im.isInstancedMesh && im.count === 0 && im.instanceMatrix.count > 0) {
      im.count = 1;
      undo.push(() => (im.count = 0));
    }
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g?.isBufferGeometry && g.drawRange.count === 0) {
      g.drawRange.count = 3;
      undo.push(() => (g.drawRange.count = 0));
    }
  });
  return () => {
    for (let i = undo.length - 1; i >= 0; i--) undo[i]();
  };
}
