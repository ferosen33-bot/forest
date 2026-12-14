// Einschusslöcher und Sprünge in Autoscheiben: kleine Bild-Flächen an Wand, Boden oder Auto.
// Feste Anzahl wiederverwendeter Meshes – die ältesten verschwinden zuerst.
import * as THREE from 'three';

export type DecalKind = 'hole' | 'metal' | 'crack';

const POOL = 90;
/** so lange bleiben Löcher sichtbar (Sekunden), dann blassen sie aus */
const LIFE = 90;

interface Decal { mesh: THREE.Mesh; t: number; own: Partial<Record<DecalKind, THREE.MeshBasicMaterial>> }

const _z = new THREE.Vector3(0, 0, 1);
const _n = new THREE.Vector3();

function canvasTex(draw: (x: CanvasRenderingContext2D, s: number) => void, size = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Loch in Putz/Asphalt: dunkler Kern, ausgefranster heller Rand */
function holeTex(): THREE.CanvasTexture {
  return canvasTex((x, s) => {
    const m = s / 2;
    const g = x.createRadialGradient(m, m, 0, m, m, m);
    g.addColorStop(0, 'rgba(8,6,5,1)');
    g.addColorStop(0.22, 'rgba(20,16,14,0.95)');
    g.addColorStop(0.36, 'rgba(70,62,55,0.7)');
    g.addColorStop(0.55, 'rgba(150,140,128,0.35)');
    g.addColorStop(1, 'rgba(150,140,128,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, s, s);
    x.strokeStyle = 'rgba(30,26,22,0.55)';
    x.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
      x.beginPath();
      x.moveTo(m + Math.cos(a) * s * 0.12, m + Math.sin(a) * s * 0.12);
      x.lineTo(m + Math.cos(a) * s * (0.28 + Math.random() * 0.14), m + Math.sin(a) * s * (0.28 + Math.random() * 0.14));
      x.stroke();
    }
  });
}

/** Loch im Blech: dunkel mit blankem Metallrand */
function metalTex(): THREE.CanvasTexture {
  return canvasTex((x, s) => {
    const m = s / 2;
    const g = x.createRadialGradient(m, m, 0, m, m, m);
    g.addColorStop(0, 'rgba(5,5,6,1)');
    g.addColorStop(0.25, 'rgba(12,12,14,1)');
    g.addColorStop(0.34, 'rgba(210,214,220,0.95)');
    g.addColorStop(0.46, 'rgba(120,124,130,0.6)');
    g.addColorStop(1, 'rgba(60,60,64,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, s, s);
  });
}

/** Sprung im Glas: Stern aus Rissen mit Ringen */
function crackTex(): THREE.CanvasTexture {
  return canvasTex((x, s) => {
    const m = s / 2;
    x.strokeStyle = 'rgba(235,242,250,0.85)';
    x.lineCap = 'round';
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + Math.random() * 0.4;
      const len = s * (0.25 + Math.random() * 0.24);
      x.lineWidth = 1.6 - i * 0.08;
      x.beginPath();
      x.moveTo(m, m);
      let px = m, py = m;
      for (let k = 1; k <= 4; k++) {
        const r = (len * k) / 4;
        const aa = a + (Math.random() - 0.5) * 0.25;
        px = m + Math.cos(aa) * r;
        py = m + Math.sin(aa) * r;
        x.lineTo(px, py);
      }
      x.stroke();
    }
    x.lineWidth = 1;
    x.strokeStyle = 'rgba(235,242,250,0.5)';
    for (const r of [0.08, 0.16, 0.27]) {
      x.beginPath();
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const rr = s * r * (0.85 + Math.random() * 0.3);
        if (i === 0) x.moveTo(m + Math.cos(a) * rr, m + Math.sin(a) * rr);
        else x.lineTo(m + Math.cos(a) * rr, m + Math.sin(a) * rr);
      }
      x.stroke();
    }
    const g = x.createRadialGradient(m, m, 0, m, m, s * 0.06);
    g.addColorStop(0, 'rgba(20,24,30,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0.6)');
    x.fillStyle = g;
    x.beginPath();
    x.arc(m, m, s * 0.05, 0, Math.PI * 2);
    x.fill();
  }, 128);
}

export class Decals {
  private list: Decal[] = [];
  private next = 0;
  private mats: Record<DecalKind, THREE.MeshBasicMaterial>;
  private geo = new THREE.PlaneGeometry(1, 1);

  constructor() {
    const mk = (map: THREE.Texture) => new THREE.MeshBasicMaterial({
      map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mats = { hole: mk(holeTex()), metal: mk(metalTex()), crack: mk(crackTex()) };
  }

  /**
   * Loch oder Sprung setzen.
   * @param parent Szene (Wand/Boden) oder das Auto (Loch fährt mit)
   * @param pos, normal in Koordinaten von `parent`
   */
  add(parent: THREE.Object3D, pos: THREE.Vector3, normal: THREE.Vector3, kind: DecalKind): void {
    let d = this.list[this.next];
    if (!d) {
      d = { mesh: new THREE.Mesh(this.geo, this.mats.hole), t: 0, own: {} };
      d.mesh.renderOrder = 2;
      d.mesh.matrixAutoUpdate = true;
      this.list.push(d);
    }
    this.next = (this.next + 1) % POOL;
    const m = d.mesh;
    // eigenes Material je Loch (zum Ausblenden), Textur geteilt
    const mat = (d.own[kind] ??= this.mats[kind].clone());
    mat.opacity = 1;
    m.material = mat;
    m.removeFromParent();
    _n.copy(normal).normalize();
    m.position.copy(pos).addScaledVector(_n, kind === 'crack' ? 0.012 : 0.008);
    m.quaternion.setFromUnitVectors(_z, _n);
    m.rotateZ(Math.random() * Math.PI * 2);
    const sc = kind === 'crack' ? 0.32 + Math.random() * 0.14 : kind === 'metal' ? 0.07 : 0.11 + Math.random() * 0.04;
    m.scale.set(sc, sc, 1);
    m.visible = true;
    parent.add(m);
    d.t = 0;
  }

  update(dt: number): void {
    for (const d of this.list) {
      if (!d.mesh.visible) continue;
      d.t += dt;
      if (d.t > LIFE) {
        const mat = d.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 1 - (d.t - LIFE) / 10);
        if (mat.opacity <= 0) { d.mesh.visible = false; d.mesh.removeFromParent(); }
      }
    }
  }

  get count(): number {
    return this.list.filter((d) => d.mesh.visible).length;
  }
}
