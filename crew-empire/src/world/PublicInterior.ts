// Begehbare öffentliche Gebäude: Polizeirevier und Krankenhaus.
// Wie die Wohnungen liegen die Räume weit außerhalb der Stadt (INTERIOR_ORIGIN); wer drin ist,
// sieht nur andere Spieler im selben Gebäude (Raum-Schlüssel 'pd' bzw. 'er').
// Am Empfang („Anlaufstelle“) steht eine Mitarbeiterin/ein Mitarbeiter: Hilfe, Anzeige/Notruf,
// Bewerbung. Am Spind tritt man (mit vergebener Rolle) den Dienst an, im Krankenhaus gibt es
// Behandlungsbetten.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Character, type Ground } from '../entities/Character';
import type { Outfit } from '../entities/CharacterModel';
import { civilianOutfit, policeOutfit } from '../game/Factions';
import { photoPbrRepeat } from './Assets';
import { CollisionWorld } from './Collision';
import { INTERIOR_ORIGIN, type InteriorPoint } from './Interior';
import { propObject } from './Props';
import { neonSign } from './Textures';
import type { TimeOfDay } from './TimeOfDay';

export type BuildingKind = 'police' | 'hospital';

/** Raum-Schlüssel im Netz (wer im selben Gebäude ist, sieht sich) */
export const BUILDING_ROOM: Record<BuildingKind, string> = { police: 'pd', hospital: 'er' };
export const BUILDING_NAME: Record<BuildingKind, string> = { police: 'Polizeirevier Solara Bay', hospital: 'St. Solara Klinik' };

interface Def {
  w: number; d: number; h: number;
  wall: string; lower: string; accent: string; neon: string; neonColor: string;
}
const DEFS: Record<BuildingKind, Def> = {
  police: { w: 18, d: 14, h: 3.6, wall: '#dfe4ea', lower: '#1d3557', accent: '#2f6fd6', neon: 'POLIZEI', neonColor: '#4aa3ff' },
  hospital: { w: 18, d: 14, h: 3.6, wall: '#f2f5f4', lower: '#3aa39a', accent: '#d7263d', neon: 'NOTAUFNAHME', neonColor: '#ff4a5a' },
};

/** Empfangskraft: Polizistin/Polizist bzw. Pflegekraft in Kasack */
function staffOutfit(kind: BuildingKind): Outfit {
  if (kind === 'police') return policeOutfit(7);
  const o = civilianOutfit(31);
  return { ...o, jacket: '#e9f4f2', top: 'uniform', jacketLeather: false, shortSleeves: true, pants: '#2f8f8a', jeans: false, shorts: false, shoes: '#f2f2f2', accent: '#2f8f8a', headwear: 'none', glasses: true };
}

/** gemalte Tafel (Aushänge) */
function boardTexture(kind: BuildingKind): THREE.CanvasTexture {
  const W = 512, H = 320;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b08a5a';
  x.fillRect(0, 0, W, H);
  // Korkstruktur
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = `rgba(${60 + Math.random() * 60},${40 + Math.random() * 30},20,${0.15 + Math.random() * 0.2})`;
    x.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  const notes = kind === 'police'
    ? [['GESUCHT', '#fff6d8', '#b3121f'], ['NOTRUF 110', '#e9f1ff', '#1d3557'], ['FUNDSACHEN', '#ffffff', '#333'], ['WIR SUCHEN DICH!', '#fff6d8', '#1d3557'], ['DIENSTPLAN', '#ffffff', '#333']]
    : [['BLUT SPENDEN', '#ffecec', '#b3121f'], ['NOTRUF 112', '#ffffff', '#b3121f'], ['BESUCHSZEITEN', '#eafaf7', '#245d58'], ['SANITÄTER GESUCHT', '#fff6d8', '#245d58'], ['HÄNDE WASCHEN', '#ffffff', '#333']];
  const spots = [[20, 22, 150, 130], [186, 18, 140, 100], [346, 26, 146, 120], [40, 172, 200, 128], [270, 160, 210, 136]];
  notes.forEach(([t, bg, fg], i) => {
    const [px, py, pw, ph] = spots[i];
    x.save();
    x.translate(px + pw / 2, py + ph / 2);
    x.rotate((i % 2 ? 1 : -1) * 0.035 * (i + 1));
    x.fillStyle = 'rgba(0,0,0,0.25)';
    x.fillRect(-pw / 2 + 4, -ph / 2 + 5, pw, ph);
    x.fillStyle = bg;
    x.fillRect(-pw / 2, -ph / 2, pw, ph);
    x.fillStyle = fg;
    x.font = `900 ${Math.min(26, (pw * 1.6) / t.length)}px Arial, sans-serif`;
    x.textAlign = 'center';
    x.fillText(t, 0, -ph / 2 + 32);
    // „Text“-Zeilen
    x.fillStyle = 'rgba(0,0,0,0.35)';
    for (let l = 0; l < 4; l++) x.fillRect(-pw / 2 + 14, -ph / 2 + 50 + l * 16, pw - 28 - ((l * 37) % 40), 5);
    if (i === 0) { x.fillStyle = '#8a8f99'; x.fillRect(-28, -ph / 2 + 44, 56, 52); }
    x.fillStyle = '#d33';
    x.beginPath(); x.arc(0, -ph / 2 + 6, 5, 0, Math.PI * 2); x.fill(); // Pinnnadel
    x.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Linoleum mit feinen Sprenkeln und Fugen (Krankenhaus) */
function linoTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = '#dfe6e3';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 3000; i++) {
    const v = Math.random();
    x.fillStyle = v < 0.5 ? 'rgba(120,140,135,0.35)' : v < 0.8 ? 'rgba(255,255,255,0.6)' : 'rgba(60,150,140,0.35)';
    x.fillRect(Math.random() * S, Math.random() * S, 1.5, 1.5);
  }
  x.strokeStyle = 'rgba(0,0,0,0.12)';
  x.strokeRect(0.5, 0.5, S - 1, S - 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Schriftzug (Empfangstheke, Türen) */
function labelTexture(text: string, fg: string, bg: string | null, w = 512, h = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.fillStyle = fg;
  x.font = `800 ${Math.min(h * 0.62, (w * 1.5) / Math.max(4, text.length))}px Arial, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export class PublicInterior implements Ground {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  readonly boxes: THREE.Box3[] = [];
  readonly points: InteriorPoint[] = [];
  readonly spawn = new THREE.Vector3();
  readonly spawnHeading = Math.PI;
  readonly lights: { pos: THREE.Vector3; color: THREE.Color; intensity: number; distance: number }[] = [];
  /** Empfangskraft */
  readonly clerk: Character;
  private disposables: { dispose(): void }[] = [];
  private screenMats: THREE.MeshBasicMaterial[] = [];
  private time = 0;

  constructor(readonly kind: BuildingKind) {
    const D = DEFS[kind];
    const O = INTERIOR_ORIGIN;
    this.group.position.copy(O);
    const { w, d, h } = D;
    const hw = w / 2, hd = d / 2;
    const police = kind === 'police';

    // ---- Materialien
    let floorM: THREE.MeshStandardMaterial;
    if (police) {
      const p = photoPbrRepeat('concrete', w / 2.4, d / 2.4);
      floorM = new THREE.MeshStandardMaterial({ map: p.map, normalMap: p.normalMap, roughnessMap: p.roughnessMap, color: '#c9ccd2', roughness: 0.7, envMapIntensity: 1 });
      this.disposables.push(p.map, p.normalMap, p.roughnessMap);
    } else {
      const t = linoTexture();
      t.repeat.set(w / 1.2, d / 1.2);
      floorM = new THREE.MeshStandardMaterial({ map: t, roughness: 0.32, envMapIntensity: 1.2 });
      this.disposables.push(t);
    }
    const mat = (color: string, roughness = 0.6, metalness = 0) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.disposables.push(m);
      return m;
    };
    const wallM = mat(D.wall, 0.9);
    const lowerM = mat(D.lower, 0.7);
    const ceilM = mat('#f6f6f3', 0.95);
    const accentM = mat(D.accent, 0.45);
    const steelM = mat('#9aa3ad', 0.35, 0.8);
    const darkM = mat('#1b1e24', 0.45, 0.3);
    const counterTopM = mat(police ? '#30343c' : '#e9ecef', 0.25, 0.1);
    const seatM = mat(police ? '#2b3e63' : '#2f8f8a', 0.6);
    const whiteM = mat('#f7f7f5', 0.8);
    const woodM = mat('#8a6a4a', 0.6);
    this.disposables.push(floorM);

    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.disposables.push(geo);
      return mesh;
    };
    const rbox = (bw: number, bh: number, bd: number, m: THREE.Material, x: number, y: number, z: number, collide = true, r = 0.04) => {
      const mesh = add(new RoundedBoxGeometry(bw, bh, bd, 2, Math.min(r, bw / 2, bh / 2, bd / 2)), m, x, y + bh / 2, z);
      if (collide) this.solid(x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2);
      return mesh;
    };
    const wallBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material = wallM) => {
      add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, false);
      this.boxes.push(new THREE.Box3(new THREE.Vector3(O.x + x0, y0, O.z + z0), new THREE.Vector3(O.x + x1, y1, O.z + z1)));
    };
    const plane = (pw: number, ph: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = add(new THREE.PlaneGeometry(pw, ph), m, x, y, z, false);
      mesh.rotation.y = ry;
      return mesh;
    };
    const basic = (opts: THREE.MeshBasicMaterialParameters) => {
      const m = new THREE.MeshBasicMaterial(opts);
      this.disposables.push(m);
      return m;
    };
    const real = (name: Parameters<typeof propObject>[0], x: number, z: number, yaw = 0, scale = 1) => {
      const o = propObject(name);
      if (!o) return null;
      o.position.set(x, 0, z);
      o.rotation.y = yaw;
      o.scale.setScalar(scale);
      this.group.add(o);
      return o;
    };

    // ---- Hülle
    add(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), floorM, 0, 0, 0, false);
    wallBox(-hw - 0.3, h, -hd - 0.3, hw + 0.3, h + 0.3, hd + 0.3, ceilM);
    const t = 0.3;
    wallBox(-hw - t, 0, hd, hw + t, h, hd + t); // Süd (Eingang)
    wallBox(-hw - t, 0, -hd - t, hw + t, h, -hd); // Nord
    wallBox(-hw - t, 0, -hd, -hw, h, hd); // West
    wallBox(hw, 0, -hd, hw + t, h, hd); // Ost
    this.collision.bounds = { minX: O.x - hw + 0.05, minZ: O.z - hd + 0.05, maxX: O.x + hw - 0.05, maxZ: O.z + hd - 0.05 };
    // Sockelzone in Akzentfarbe + Abschlussleiste (alle vier Wände)
    const lowH = 1.1;
    const band = (len: number, x: number, z: number, ry: number) => {
      plane(len, lowH, lowerM, x, lowH / 2, z, ry);
      const strip = add(new THREE.BoxGeometry(len, 0.05, 0.03), steelM, x, lowH, z, false);
      strip.rotation.y = ry;
    };
    band(w, 0, hd - 0.005, Math.PI);
    band(w, 0, -hd + 0.005, 0);
    band(d, -hw + 0.005, 0, Math.PI / 2);
    band(d, hw - 0.005, 0, -Math.PI / 2);

    // ---- Eingang: Glas-Doppeltür
    const glassM = new THREE.MeshPhysicalMaterial({ color: '#bcd7e6', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.35, envMapIntensity: 1.5 });
    this.disposables.push(glassM);
    for (const s of [-0.62, 0.62]) {
      add(new THREE.BoxGeometry(1.18, 2.3, 0.04), glassM, s, 1.15, hd - 0.03, false);
      add(new THREE.BoxGeometry(0.05, 2.3, 0.08), steelM, s + Math.sign(s) * 0.6, 1.15, hd - 0.05, false);
      add(new THREE.BoxGeometry(0.04, 0.6, 0.04), steelM, s - Math.sign(s) * 0.45, 1.05, hd - 0.12, false); // Griff
    }
    add(new THREE.BoxGeometry(2.6, 0.1, 0.1), steelM, 0, 2.35, hd - 0.05, false);
    const exitM = basic({ map: labelTexture('AUSGANG', '#ffffff', '#1f9d55', 256, 96), toneMapped: false });
    plane(0.6, 0.22, exitM, 0, 2.62, hd - 0.02, Math.PI);
    // Fußmatte
    rbox(2.4, 0.015, 1.3, darkM, 0, 0, hd - 0.8, false, 0.005);
    this.spawn.set(O.x, 0, O.z + hd - 1.3);
    this.points.push({ kind: 'exit', pos: new THREE.Vector3(O.x, 0, O.z + hd - 0.7) });

    // ---- Empfangstheke (Anlaufstelle) in der Mitte, Front nach Süden
    const cz = -1.2, cl = 5.2;
    rbox(cl, 1.08, 0.75, accentM, 0, 0, cz, true, 0.03);
    rbox(cl + 0.1, 0.05, 0.95, counterTopM, 0, 1.08, cz + 0.08, false, 0.015); // Thekenplatte
    rbox(cl - 0.4, 0.75, 0.5, counterTopM, 0, 0, cz - 0.62, false, 0.02); // Arbeitsfläche dahinter
    // Schrift an der Front
    const labelM = basic({ map: labelTexture(police ? 'POLIZEI · EMPFANG' : 'EMPFANG · ANMELDUNG', '#ffffff', null, 1024, 128), transparent: true, toneMapped: false });
    plane(cl * 0.8, cl * 0.1, labelM, 0, 0.72, cz + 0.38);
    // Glasaufsatz (Spuckschutz) und Bildschirm
    add(new THREE.BoxGeometry(cl * 0.6, 0.45, 0.02), glassM, 0, 1.36, cz + 0.12, false);
    const scr = basic({ color: new THREE.Color(0.25, 0.45, 0.8) });
    this.screenMats.push(scr);
    rbox(0.6, 0.38, 0.04, darkM, -0.9, 1.22, cz - 0.55, false, 0.01);
    plane(0.54, 0.32, scr, -0.9, 1.41, cz - 0.52);
    add(new THREE.BoxGeometry(0.06, 0.14, 0.06), darkM, -0.9, 1.17, cz - 0.56, false);
    // Klingel
    add(new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#c9a24a', 0.25, 0.9), 0.7, 1.13, cz + 0.25, false);
    this.points.push({ kind: 'desk', pos: new THREE.Vector3(O.x, 0, O.z + cz + 0.95) });
    // Schild „Bitte hier warten“
    const waitM = basic({ map: labelTexture('BITTE HIER WARTEN', '#ffffff', D.lower, 512, 96), toneMapped: false });
    plane(1.2, 0.22, waitM, 0, 0.005, cz + 1.6, 0).rotation.x = -Math.PI / 2;

    // Empfangskraft hinter der Theke
    this.clerk = new Character('civilian', staffOutfit(kind), 100, null, police ? 'Wachtmeisterin Ruiz' : 'Pfleger Okafor');
    this.clerk.heading = 0;
    this.clerk.object.position.set(0.4, 0, cz - 0.95); // lokal: die Gruppe liegt schon im Ursprung
    this.group.add(this.clerk.object);

    // Großes Wandzeichen hinter der Theke
    const neonTex = neonSign(D.neon, D.neonColor);
    const neonM = basic({ map: neonTex, color: new THREE.Color(1.8, 1.8, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.disposables.push(neonTex);
    plane(5.2, 1.3, neonM, 0, 2.6, -hd + 0.03);
    if (police) {
      // Wappen: Stern auf Schild
      const shield = new THREE.Shape();
      shield.moveTo(-0.6, 0.7); shield.lineTo(0.6, 0.7); shield.lineTo(0.6, 0); shield.quadraticCurveTo(0.5, -0.6, 0, -0.85); shield.quadraticCurveTo(-0.5, -0.6, -0.6, 0); shield.closePath();
      add(new THREE.ExtrudeGeometry(shield, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), mat('#1d3557', 0.4, 0.3), -4.6, 2.1, -hd + 0.02, false);
      const star = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.17 : 0.4;
        if (i === 0) star.moveTo(Math.cos(a) * r, Math.sin(a) * r); else star.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      add(new THREE.ExtrudeGeometry(star, { depth: 0.04, bevelEnabled: false }), mat('#e8c547', 0.3, 0.9), -4.6, 2.12, -hd + 0.1, false);
      // Flaggen in Ständern
      for (const fx of [3.6, 4.4]) {
        add(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 8), mat('#c9a24a', 0.3, 0.9), fx, 1.2, -hd + 0.4, false);
        const flag = add(new THREE.PlaneGeometry(0.6, 0.9, 6, 1), mat(fx < 4 ? '#1d3557' : '#e8c547', 0.8), fx + 0.31, 1.9, -hd + 0.4, false);
        (flag.material as THREE.Material).side = THREE.DoubleSide;
        const pos = flag.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) + 0.3) * 6) * 0.04);
        add(new THREE.CylinderGeometry(0.15, 0.18, 0.06, 12), darkM, fx, 0.03, -hd + 0.4, false);
      }
    } else {
      // rotes Kreuz
      const crossM = basic({ color: new THREE.Color('#e3263c'), toneMapped: false });
      plane(0.9, 0.28, crossM, -4.6, 2.3, -hd + 0.02);
      plane(0.28, 0.9, crossM, -4.6, 2.3, -hd + 0.021);
    }

    // ---- Wartebereich (Westseite): zwei Reihen Schalensitze
    for (let row = 0; row < 2; row++) {
      const z = 1.6 + row * 2.2;
      const x0 = -hw + 1.6;
      add(new THREE.BoxGeometry(4.1, 0.05, 0.08), steelM, x0 + 1.95, 0.38, z, false); // Traverse
      for (const lx of [x0 + 0.2, x0 + 3.7]) add(new THREE.BoxGeometry(0.06, 0.38, 0.5), steelM, lx, 0.19, z, false);
      for (let i = 0; i < 4; i++) {
        const sx = x0 + 0.45 + i * 1.0;
        rbox(0.5, 0.06, 0.48, seatM, sx, 0.42, z + 0.02, false, 0.025);
        const back = rbox(0.5, 0.48, 0.05, seatM, sx, 0.5, z - 0.24, false, 0.02);
        back.rotation.x = -0.12;
      }
      this.solid(x0 + 0.15, z - 0.3, x0 + 3.85, z + 0.28);
    }
    // Wasserspender + Pflanzen
    rbox(0.34, 1.0, 0.34, whiteM, -hw + 0.5, 0, hd - 2.2, true, 0.03);
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.4, 14), mat('#7fc4e8', 0.05, 0), -hw + 0.5, 1.22, hd - 2.2, false);
    if (!real('plant', -hw + 0.6, -hd + 0.6, 0, 1.2)) rbox(0.4, 0.5, 0.4, mat('#c96f4a', 0.7), -hw + 0.6, 0, -hd + 0.6);
    else this.solid(-hw + 0.3, -hd + 0.3, -hw + 0.9, -hd + 0.9);
    if (real('plant', hw - 0.6, hd - 0.6, 1, 1.1)) this.solid(hw - 0.9, hd - 0.9, hw - 0.3, hd - 0.3);

    // ---- Aushänge (Infotafel, Ostwand vorne)
    const boardTex = boardTexture(kind);
    this.disposables.push(boardTex);
    rbox(0.06, 1.3, 2.1, woodM, hw - 0.04, 0.95, 3.4, false, 0.02);
    plane(2.0, 1.22, mat('#ffffff', 0.9), hw - 0.08, 1.6, 3.4, -Math.PI / 2);
    ((this.group.children[this.group.children.length - 1] as THREE.Mesh).material as THREE.MeshStandardMaterial).map = boardTex;
    this.points.push({ kind: 'board', pos: new THREE.Vector3(O.x + hw - 0.9, 0, O.z + 3.4) });

    // ---- Spinde (Dienst antreten), Ostwand hinten
    const lockerM = mat(police ? '#4a5a70' : '#7fb8b2', 0.45, 0.5);
    for (let i = 0; i < 6; i++) {
      const z = -hd + 0.6 + i * 0.62;
      rbox(0.55, 1.95, 0.6, lockerM, hw - 0.3, 0, z, false, 0.01);
      for (let v = 0; v < 4; v++) add(new THREE.BoxGeometry(0.01, 0.02, 0.36), darkM, hw - 0.575, 1.6 + v * 0.06, z, false); // Lüftungsschlitze
      add(new THREE.BoxGeometry(0.03, 0.12, 0.03), steelM, hw - 0.59, 1.05, z + 0.2, false); // Griff
      add(new THREE.BoxGeometry(0.01, 1.9, 0.01), darkM, hw - 0.58, 0.97, z + 0.31, false); // Fuge
    }
    this.solid(hw - 0.6, -hd, hw, -hd + 0.6 + 6 * 0.62);
    const lockLabel = basic({ map: labelTexture(police ? 'NUR DIENST' : 'PERSONAL', '#ffffff', '#b3121f', 256, 64), toneMapped: false });
    plane(0.8, 0.2, lockLabel, hw - 0.02, 2.25, -hd + 2.1, -Math.PI / 2);
    // Bank vor den Spinden
    rbox(0.4, 0.45, 2.4, woodM, hw - 1.25, 0, -hd + 1.9, true, 0.03);
    this.points.push({ kind: 'locker', pos: new THREE.Vector3(O.x + hw - 0.95, 0, O.z - hd + 3.6) });

    if (police) {
      // Büro-Schreibtische hinter dem Empfang (Westseite) mit Monitoren
      for (const [x, z] of [[-5, -4.6], [-2.6, -4.6]] as const) {
        rbox(1.6, 0.74, 0.8, woodM, x, 0, z, true, 0.02);
        rbox(0.55, 0.34, 0.03, darkM, x, 0.95, z - 0.22, false, 0.01);
        const m = basic({ color: new THREE.Color(0.2, 0.38, 0.7) });
        this.screenMats.push(m);
        plane(0.5, 0.28, m, x, 1.12, z - 0.2);
        add(new THREE.BoxGeometry(0.45, 0.02, 0.15), darkM, x, 0.75, z + 0.1, false);
        // Bürostuhl
        add(new THREE.CylinderGeometry(0.24, 0.24, 0.07, 14), darkM, x, 0.48, z + 0.65, true);
        add(new THREE.BoxGeometry(0.45, 0.5, 0.06), darkM, x, 0.8, z + 0.88, true);
        add(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6), steelM, x, 0.23, z + 0.65, false);
      }
      // Arrestbereich-Tür mit Gitterfenster (Nordwand rechts)
      rbox(1.1, 2.2, 0.08, steelM, 4.2, 0, -hd + 0.05, false, 0.01);
      for (let i = 0; i < 5; i++) add(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), darkM, 3.95 + i * 0.12, 1.65, -hd + 0.1, false);
      const cellM = basic({ map: labelTexture('ZELLENTRAKT', '#ffffff', '#1d3557', 256, 64), toneMapped: false });
      plane(1.0, 0.25, cellM, 4.2, 2.45, -hd + 0.02);
    } else {
      // Behandlungsplätze mit Vorhängen (Nordwand links)
      const curtainM = new THREE.MeshStandardMaterial({ color: '#9ad1cb', roughness: 0.9, side: THREE.DoubleSide });
      this.disposables.push(curtainM);
      for (let i = 0; i < 3; i++) {
        const bx = -7 + i * 2.4, bz = -hd + 1.4;
        rbox(0.95, 0.55, 2.0, steelM, bx, 0, bz, true, 0.03); // Gestell
        rbox(0.9, 0.14, 1.95, whiteM, bx, 0.55, bz, false, 0.06); // Matratze
        rbox(0.6, 0.1, 0.35, whiteM, bx, 0.69, bz - 0.75, false, 0.05); // Kissen
        rbox(0.92, 0.04, 1.0, mat('#5aa9e6', 0.85), bx, 0.7, bz + 0.4, false, 0.02); // Decke
        // Monitor am Ständer
        add(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 6), steelM, bx + 0.75, 0.75, bz - 0.8, false);
        rbox(0.32, 0.24, 0.06, darkM, bx + 0.75, 1.4, bz - 0.8, false, 0.01);
        const m = basic({ color: new THREE.Color(0.1, 0.8, 0.4) });
        this.screenMats.push(m);
        plane(0.28, 0.2, m, bx + 0.75, 1.52, bz - 0.765);
        // Vorhang (halb zugezogen, gewellt) an der Schiene
        const cg = new THREE.PlaneGeometry(1.3, 2.0, 18, 1);
        const cp = cg.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < cp.count; k++) cp.setZ(k, Math.sin(cp.getX(k) * 18) * 0.05);
        cg.computeVertexNormals();
        const cur = add(cg, curtainM, bx + 1.2, 1.25, bz + 0.3, false);
        cur.rotation.y = Math.PI / 2;
        add(new THREE.BoxGeometry(0.03, 0.03, 2.4), steelM, bx + 1.2, 2.3, bz + 0.1, false);
      }
      this.points.push({ kind: 'bed', pos: new THREE.Vector3(O.x - 7 + 0.95, 0, O.z - hd + 1.6) });
      // Medikamentenschrank
      rbox(1.4, 2.0, 0.45, whiteM, 2.6, 0, -hd + 0.3, true, 0.02);
      add(new THREE.BoxGeometry(1.3, 1.0, 0.02), glassM, 2.6, 1.45, -hd + 0.54, false);
      for (let s = 0; s < 3; s++) for (let b = 0; b < 6; b++) {
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8), mat(['#e94f37', '#f6f7eb', '#44bba4', '#e6af2e'][(s + b) % 4], 0.4), 2.05 + b * 0.22, 1.08 + s * 0.32, -hd + 0.35, false);
      }
      // Rollstuhl (stilisiert)
      for (const s of [-0.28, 0.28]) {
        const wheel = add(new THREE.TorusGeometry(0.28, 0.025, 6, 20), darkM, 5.6 + s, 0.3, 1.0, false);
        wheel.rotation.y = Math.PI / 2;
      }
      rbox(0.5, 0.06, 0.45, mat('#2b2f36', 0.6), 5.6, 0.45, 1.0, false, 0.02);
      rbox(0.5, 0.45, 0.05, mat('#2b2f36', 0.6), 5.6, 0.5, 0.78, false, 0.02);
      this.solid(5.25, 0.7, 5.95, 1.3);
    }

    // ---- Deckenleuchten (Rasterleuchten) + Punktlichter
    const panelM = basic({ color: new THREE.Color(3, 3, 2.9) });
    const spots: [number, number][] = [[-5, -3], [0, -3], [5, -3], [-5, 2.5], [0, 2.5], [5, 2.5]];
    for (const [x, z] of spots) {
      add(new THREE.BoxGeometry(1.2, 0.04, 0.6), panelM, x, h - 0.02, z, false);
      add(new THREE.BoxGeometry(1.26, 0.03, 0.66), steelM, x, h - 0.005, z, false);
    }
    const tint = police ? new THREE.Color('#eef3ff') : new THREE.Color('#f2fff9');
    const li = police ? 6.5 : 4.6; // Betonboden und dunkle Sockelzone schlucken mehr Licht
    this.lights.push(
      { pos: new THREE.Vector3(O.x - 4, h - 0.4, O.z - 2.5), color: tint, intensity: li, distance: 15 },
      { pos: new THREE.Vector3(O.x + 4, h - 0.4, O.z - 2.5), color: tint, intensity: li, distance: 15 },
      { pos: new THREE.Vector3(O.x - 3, h - 0.4, O.z + 3), color: tint, intensity: li * 0.9, distance: 14 },
      { pos: new THREE.Vector3(O.x + 3, h - 0.4, O.z + 3), color: tint, intensity: li * 0.9, distance: 14 },
    );
    // Wanduhr
    add(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 24).rotateX(Math.PI / 2), whiteM, -hw + 0.03, 2.6, -1.5, false).rotation.y = Math.PI / 2;
    add(new THREE.TorusGeometry(0.3, 0.025, 6, 24), darkM, -hw + 0.06, 2.6, -1.5, false).rotation.y = Math.PI / 2;
  }

  private solid(x0: number, z0: number, x1: number, z1: number): void {
    const O = INTERIOR_ORIGIN;
    this.collision.add({ minX: O.x + x0, minZ: O.z + z0, maxX: O.x + x1, maxZ: O.z + z1 });
  }

  groundHeight(): number {
    return INTERIOR_ORIGIN.y;
  }

  pointNear(p: THREE.Vector3, range = 1.4): InteriorPoint | null {
    let best: InteriorPoint | null = null;
    let bd = range * range;
    for (const q of this.points) {
      const d = (q.pos.x - p.x) ** 2 + (q.pos.z - p.z) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  /** Empfangskraft schaut zum Spieler, wenn er nah ist */
  update(dt: number, _tod: TimeOfDay, viewer?: THREE.Vector3): void {
    this.time += dt;
    const c = this.clerk;
    if (viewer) {
      const O = INTERIOR_ORIGIN;
      const wx = c.object.position.x + O.x, wz = c.object.position.z + O.z;
      const dx = viewer.x - wx, dz = viewer.z - wz;
      const want = Math.hypot(dx, dz) < 6 ? Math.atan2(dx, dz) : 0;
      let diff = want - c.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      c.heading += diff * Math.min(1, dt * 3);
      c.object.rotation.y = c.heading;
    }
    c.model.update(dt, 0);
    for (let i = 0; i < this.screenMats.length; i++) {
      const k = 0.85 + Math.sin(this.time * (1.3 + i * 0.4) + i) * 0.1;
      this.screenMats[i].color.setRGB(0.22 * k, 0.42 * k, 0.78 * k);
      if (this.kind === 'hospital' && i > 0) this.screenMats[i].color.setRGB(0.1 * k, 0.75 * k, 0.4 * k);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.clerk.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
