// Hauseingänge und Garagentore mit echten Details statt leuchtender Rechtecke:
// Glastüren mit Rahmen, Griffstangen, Oberlicht und einem beleuchteten Foyer dahinter,
// sowie ein Sektionaltor mit Paneelen, Fensterreihe, Zarge und Wandleuchten.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { canvasTexture, mergeTinted } from './MeshKit';

export type EntranceStyle = 'brass' | 'steel' | 'dark';

const FRAME: Record<EntranceStyle, string> = { brass: '#b8955a', steel: '#9aa3ad', dark: '#26282c' };
const LOBBY: Record<EntranceStyle, [string, string]> = {
  brass: ['#f3c98a', '#7a5434'],
  steel: ['#e8f0ff', '#5d6878'],
  dark: ['#ffb870', '#4a3426'],
};

const texCache = new Map<EntranceStyle, { map: THREE.Texture; emissive: THREE.Texture }>();

/** Foyer hinter der Glastür (Farbe + Leuchten), 2 Flügel, Oberlicht */
function doorTextures(style: EntranceStyle): { map: THREE.Texture; emissive: THREE.Texture } {
  const hit = texCache.get(style);
  if (hit) return hit;
  const W = 256, H = 384;
  const [light, wood] = LOBBY[style];
  const paintLobby = (g: CanvasRenderingContext2D, lit: boolean) => {
    // Rückwand, Boden in Perspektive, Deckenleuchten, Pflanze, Briefkästen
    const wall = g.createLinearGradient(0, 0, 0, H);
    wall.addColorStop(0, lit ? light : '#3a3532');
    wall.addColorStop(1, lit ? wood : '#1c1917');
    g.fillStyle = wall;
    g.fillRect(0, 0, W, H);
    g.fillStyle = lit ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.05)';
    g.beginPath(); g.moveTo(0, H); g.lineTo(W * 0.22, H * 0.7); g.lineTo(W * 0.78, H * 0.7); g.lineTo(W, H); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 1;
    for (let k = 0; k < 6; k++) {
      const y = H * 0.7 + (H * 0.3) * (k / 6) ** 1.6;
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    // Aufzugtür / Treppenhaus hinten
    g.fillStyle = lit ? 'rgba(80,80,90,0.75)' : 'rgba(20,20,25,0.9)';
    g.fillRect(W * 0.38, H * 0.38, W * 0.24, H * 0.32);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(W * 0.497, H * 0.38, 2, H * 0.32);
    // Briefkästen
    g.fillStyle = lit ? 'rgba(150,130,100,0.9)' : 'rgba(40,35,30,0.9)';
    g.fillRect(W * 0.08, H * 0.42, W * 0.2, H * 0.14);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.strokeRect(W * 0.08 + c * W * 0.067, H * 0.42 + r * H * 0.047, W * 0.067, H * 0.047);
    // Pflanze im Kübel
    g.fillStyle = lit ? '#2f5a2a' : '#132111';
    for (let k = 0; k < 9; k++) {
      g.beginPath();
      g.ellipse(W * 0.82 + Math.sin(k * 2.1) * 14, H * 0.5 + Math.cos(k * 1.7) * 18, 12, 26, k * 0.7, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = lit ? '#d8d2c4' : '#3a3834';
    g.fillRect(W * 0.76, H * 0.6, W * 0.13, H * 0.1);
    // Deckenleuchten
    if (lit) {
      for (const x of [0.3, 0.7]) {
        const lg = g.createRadialGradient(W * x, H * 0.12, 2, W * x, H * 0.12, 60);
        lg.addColorStop(0, 'rgba(255,255,240,1)');
        lg.addColorStop(1, 'rgba(255,255,240,0)');
        g.fillStyle = lg;
        g.fillRect(0, 0, W, H * 0.5);
      }
    }
  };
  const paintDoor = (g: CanvasRenderingContext2D, glow: boolean) => {
    // Rahmen und Sprossen (im Leuchtbild schwarz)
    g.fillStyle = glow ? '#000' : FRAME[style];
    const f = 12;
    g.fillRect(0, 0, W, f);                 // oben
    g.fillRect(0, H * 0.2, W, f * 0.8);      // Kämpfer unter dem Oberlicht
    g.fillRect(0, 0, f, H);                 // links
    g.fillRect(W - f, 0, f, H);             // rechts
    g.fillRect(W / 2 - f * 0.6, H * 0.2, f * 1.2, H); // Mittelstoß
    g.fillRect(0, H - f * 2.2, W, f * 2.2); // Sockel
    // Griffstangen
    g.fillStyle = glow ? '#000' : '#d8d8d8';
    g.fillRect(W / 2 - 26, H * 0.48, 6, H * 0.22);
    g.fillRect(W / 2 + 20, H * 0.48, 6, H * 0.22);
    if (!glow) {
      // Spiegelungen im Glas
      g.fillStyle = 'rgba(255,255,255,0.08)';
      g.beginPath(); g.moveTo(W * 0.1, H); g.lineTo(W * 0.35, H * 0.2); g.lineTo(W * 0.45, H * 0.2); g.lineTo(W * 0.2, H); g.fill();
      g.beginPath(); g.moveTo(W * 0.6, H); g.lineTo(W * 0.8, H * 0.2); g.lineTo(W * 0.84, H * 0.2); g.lineTo(W * 0.66, H); g.fill();
      // Hausnummer im Oberlicht
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.font = 'bold 34px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(style === 'brass' ? '27' : style === 'steel' ? '110' : '8', W / 2, H * 0.14);
    }
  };
  const map = canvasTexture(W, H, (g) => { paintLobby(g, false); paintDoor(g, false); });
  const emissive = canvasTexture(W, H, (g) => { paintLobby(g, true); paintDoor(g, true); });
  const res = { map, emissive };
  texCache.set(style, res);
  return res;
}

/**
 * Glastür-Eingang an einer Wand. (x, z) = Mitte der Tür auf der Wandfläche, rot = Blickrichtung nach außen.
 * Liefert das Material zurück, damit das Foyer nachts heller leuchtet.
 */
export function buildEntrance(group: THREE.Object3D, x: number, y: number, z: number, rot: number, w: number, h: number, style: EntranceStyle): THREE.MeshStandardMaterial {
  const t = doorTextures(style);
  const mat = new THREE.MeshStandardMaterial({
    map: t.map, emissiveMap: t.emissive, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.6,
    roughness: 0.08, metalness: 0.1, envMapIntensity: 1.2,
  });
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.rotation.y = rot;
  // Glas knapp vor der Wand, Laibung ragt nach außen (wirkt wie eine eingelassene Tür)
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  glass.position.set(0, h / 2, 0.015);
  root.add(glass);
  // Laibung, Zarge, Griffstangen und Stufe: eine Geometrie mit Vertex-Farben (ein Draw Call)
  const parts: [THREE.BufferGeometry, string][] = [];
  const frame = FRAME[style], reveal = '#8a857c', steel = '#d9d9d9';
  for (const s of [-1, 1]) {
    parts.push([new THREE.BoxGeometry(0.05, h, 0.14).translate(s * (w / 2 + 0.025), h / 2, 0.08), reveal]);
    parts.push([new THREE.BoxGeometry(0.1, h + 0.1, 0.06).translate(s * (w / 2 + 0.05), h / 2 + 0.05, 0.17), frame]);
    parts.push([new THREE.CylinderGeometry(0.018, 0.018, h * 0.32, 8).translate(s * w * 0.075, h * 0.45, 0.085), steel]);
    for (const dy of [-1, 1]) parts.push([new THREE.CylinderGeometry(0.012, 0.012, 0.07, 6).rotateX(Math.PI / 2).translate(s * w * 0.075, h * 0.45 + dy * h * 0.13, 0.05), steel]);
  }
  parts.push([new THREE.BoxGeometry(w + 0.1, 0.05, 0.14).translate(0, h + 0.025, 0.08), reveal]);
  parts.push([new THREE.BoxGeometry(w + 0.2, 0.12, 0.08).translate(0, h + 0.1, 0.18), frame]);
  parts.push([new THREE.BoxGeometry(w + 0.6, 0.12, 0.5).translate(0, 0.06, 0.25), '#b9b4aa']);
  const rest = new THREE.Mesh(mergeTinted(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.55 }));
  rest.receiveShadow = true;
  root.add(rest);
  group.add(root);
  return mat;
}

let garageTex: { map: THREE.Texture; normal: THREE.Texture; emissive: THREE.Texture } | null = null;

/** Sektionaltor: 5 Paneele mit Kassetten, eine Reihe Fenster, leichte Verschmutzung unten */
function garageTextures(): { map: THREE.Texture; normal: THREE.Texture; emissive: THREE.Texture } {
  if (garageTex) return garageTex;
  const W = 512, H = 320;
  const panels = 5;
  const ph = H / panels;
  const height = new Float32Array(W * H).fill(0.5);
  const setH = (x0: number, y0: number, x1: number, y1: number, v: number) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, y1); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1); x++) height[y * W + x] = v;
  };
  const cass = 4;
  const cw = W / cass;
  const map = canvasTexture(W, H, (g) => {
    g.fillStyle = '#3b3f45';
    g.fillRect(0, 0, W, H);
    for (let p = 0; p < panels; p++) {
      const y = p * ph;
      // Fuge zwischen den Paneelen
      g.fillStyle = '#16181b';
      g.fillRect(0, y, W, 3);
      setH(0, y, W, y + 3, 0.1);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(0, y + 3, W, 2);
      for (let c = 0; c < cass; c++) {
        const x = c * cw + 10, yy = y + 10, w = cw - 20, h = ph - 20;
        if (p === 1) {
          // Fensterreihe
          g.fillStyle = '#20262c';
          g.fillRect(x + 6, yy + 4, w - 12, h - 8);
          const gg = g.createLinearGradient(x, yy, x + w, yy + h);
          gg.addColorStop(0, 'rgba(160,190,220,0.5)');
          gg.addColorStop(1, 'rgba(20,30,40,0.2)');
          g.fillStyle = gg;
          g.fillRect(x + 6, yy + 4, w - 12, h - 8);
          setH(x + 6, yy + 4, x + w - 6, yy + h - 4, 0.3);
        } else {
          // Kassette: erhabene Fläche mit Schattenkante
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.fillRect(x, yy + h - 3, w, 3);
          g.fillRect(x + w - 3, yy, 3, h);
          g.fillStyle = 'rgba(255,255,255,0.1)';
          g.fillRect(x, yy, w, 2);
          g.fillRect(x, yy, 2, h);
          setH(x, yy, x + w, yy + h, 0.75);
        }
      }
    }
    // Griff und Schloss unten in der Mitte
    g.fillStyle = '#8d9297';
    g.fillRect(W / 2 - 30, H - ph * 0.55, 60, 8);
    g.beginPath(); g.arc(W / 2 + 50, H - ph * 0.5, 6, 0, Math.PI * 2); g.fill();
    // Staub, Spritzwasser und Kratzer
    for (let k = 0; k < 160; k++) {
      g.fillStyle = `rgba(70,60,45,${0.03 + Math.random() * 0.08})`;
      g.fillRect(Math.random() * W, H - Math.random() * ph * 1.2, 2 + Math.random() * 10, 2 + Math.random() * 8);
    }
    for (let k = 0; k < 18; k++) {
      g.strokeStyle = 'rgba(200,200,200,0.12)';
      g.beginPath();
      const x = Math.random() * W, y = Math.random() * H;
      g.moveTo(x, y); g.lineTo(x + Math.random() * 30 - 15, y + Math.random() * 6);
      g.stroke();
    }
  });
  const emissive = canvasTexture(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    // Werkstattlicht scheint durch die Fensterreihe
    for (let c = 0; c < cass; c++) {
      g.fillStyle = '#ffd9a0';
      g.fillRect(c * cw + 16, ph + 14, cw - 32, ph - 28);
    }
  });
  const normal = canvasTexture(W, H, (g) => {
    const img = g.createImageData(W, H);
    const at = (x: number, y: number) => height[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 4, dy = (at(x, y + 1) - at(x, y - 1)) * 4;
      const l = Math.hypot(dx, dy, 1), i = (y * W + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  garageTex = { map, normal, emissive };
  return garageTex;
}

/** Sektionaltor mit Zarge, Sturz und zwei Wandleuchten; liefert das Material (Fensterlicht nachts) */
export function buildGarageDoor(group: THREE.Object3D, x: number, y: number, z: number, rot: number, w: number, h: number): THREE.MeshStandardMaterial {
  const t = garageTextures();
  const mat = new THREE.MeshStandardMaterial({
    map: t.map, normalMap: t.normal, emissiveMap: t.emissive, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.2,
    roughness: 0.45, metalness: 0.55,
  });
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.rotation.y = rot;
  const door = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  door.position.set(0, h / 2, 0.02);
  door.receiveShadow = true;
  root.add(door);
  // Zarge, Schienen, Torkasten, Pfosten, Leuchten: zusammengefasst (Vertex-Farben)
  const parts: [THREE.BufferGeometry, string][] = [];
  const steel = '#2a2d31', conc = '#9b978f';
  const bulbs: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    parts.push([new THREE.BoxGeometry(0.05, h, 0.12).translate(s * (w / 2 + 0.025), h / 2, 0.07), conc]);
    parts.push([new THREE.BoxGeometry(0.08, h, 0.06).translate(s * (w / 2 - 0.04), h / 2, 0.05), steel]);
    // Prallschutz-Pfosten (gelb mit schwarzer Kappe)
    parts.push([new THREE.CylinderGeometry(0.09, 0.09, 1.0, 12).translate(s * (w / 2 + 0.35), 0.5, 0.35), '#e0b020']);
    parts.push([new THREE.CylinderGeometry(0.092, 0.092, 0.18, 12).translate(s * (w / 2 + 0.35), 0.75, 0.35), '#1a1a1a']);
    // Wandleuchte über dem Tor
    parts.push([new THREE.BoxGeometry(0.22, 0.12, 0.3).translate(s * w * 0.3, h + 0.55, 0.15), steel]);
    bulbs.push(new THREE.PlaneGeometry(0.18, 0.24).rotateX(Math.PI / 2).translate(s * w * 0.3, h + 0.488, 0.15));
  }
  parts.push([new THREE.BoxGeometry(w + 0.1, 0.05, 0.12).translate(0, h + 0.025, 0.07), conc]);
  parts.push([new THREE.BoxGeometry(w + 0.3, 0.32, 0.1).translate(0, h + 0.2, 0.12), steel]);
  parts.push([new THREE.BoxGeometry(w, 0.05, 0.05).translate(0, 0.025, 0.045), '#111111']);
  const rest = new THREE.Mesh(mergeTinted(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }));
  rest.castShadow = true;
  rest.receiveShadow = true;
  root.add(rest);
  const bulbMesh = new THREE.Mesh(mergeGeometries(bulbs)!, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 1.6) }));
  root.add(bulbMesh);
  group.add(root);
  return mat;
}
