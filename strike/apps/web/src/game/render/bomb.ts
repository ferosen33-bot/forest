import * as THREE from 'three';
import { moving, STEADY_GLOW } from './blending';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Die Bombe („Signal-Ladung“) und alles, was sie sichtbar macht:
 * - eigenes Modell mit leuchtendem Signalband, Kern und Antennen-LED
 * - Punktlicht, das mit jedem Piepton aufblitzt
 * - Lichtsäule (Hologramm-Strahl) und pulsierender Bodenring
 * Alles prozedural erzeugt, keine externen Dateien.
 */

const ORANGE = new THREE.Color(0xff6a1a);
const RED = new THREE.Color(0xff2a14);
const CYAN = new THREE.Color(0x19d3ff);
const WHITE = new THREE.Color(0xffffff);

function emissive(color: number, intensity: number) {
  return new THREE.MeshStandardMaterial({
    color: 0x0b0b0b,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.4,
    toneMapped: false,
  });
}

/** Anzeige auf der Oberseite: Segmente + Warnsymbol, als Leuchttextur */
function displayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#050607';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#ff6a1a';
  // Balken-Segmente
  for (let i = 0; i < 7; i++) g.fillRect(10 + i * 11, 40, 8, 14 - (i % 3) * 3);
  // Rautensymbol
  g.beginPath();
  g.moveTo(104, 12);
  g.lineTo(118, 30);
  g.lineTo(104, 48);
  g.lineTo(90, 30);
  g.closePath();
  g.fill();
  g.fillStyle = '#050607';
  g.fillRect(102, 20, 4, 14);
  g.fillRect(102, 37, 4, 4);
  // Kopfzeile
  g.fillStyle = '#19d3ff';
  g.fillRect(10, 12, 64, 4);
  g.fillRect(10, 22, 40, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let displayTex: THREE.CanvasTexture | null = null;

/** Modell: etwa 34 × 12 × 22 cm, liegt flach, Oberseite +Y */
export function createBombModel(): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({
    color: 0x1d2227,
    roughness: 0.38,
    metalness: 0.55,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: 0x3a4148,
    roughness: 0.5,
    metalness: 0.7,
  });
  const base = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.08, 0.22, 2, 0.02), shell);
  base.position.y = 0.04;
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.346, 0.014, 0.226), emissive(0xff6a1a, 3));
  band.position.y = 0.05;
  band.name = 'band';
  const plate = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.02, 0.18, 2, 0.006), trim);
  plate.position.y = 0.088;
  // Kern: sechseckige Kapsel mit Leuchtring
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.05, 6), shell);
  core.position.set(0.085, 0.115, 0);
  const coreGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 6), emissive(0xff6a1a, 4));
  coreGlow.position.set(0.085, 0.144, 0);
  coreGlow.name = 'core';
  // Anzeige
  displayTex ??= displayTexture();
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.12, 0.06),
    new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveMap: displayTex,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      toneMapped: false,
    }),
  );
  screen.rotation.x = -Math.PI / 2;
  screen.position.set(-0.06, 0.0995, 0);
  screen.name = 'screen';
  // Antenne mit LED
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.13, 6), trim);
  ant.position.set(-0.145, 0.15, -0.085);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), emissive(0xff2a14, 6));
  led.position.set(-0.145, 0.22, -0.085);
  led.name = 'led';
  // Griffbügel
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.007, 6, 14, Math.PI), trim);
  handle.position.set(0.085, 0.09, 0);
  handle.rotation.y = Math.PI / 2;
  g.add(base, band, plate, core, coreGlow, screen, ant, led, handle);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });
  return g;
}

/** Senkrechter Verlauf für die Lichtsäule: unten kräftig, oben weich ausgeblendet */
function beamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 128, 0, 0);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.15, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 128);
  return new THREE.CanvasTexture(c);
}

function ringTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 30, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.75, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.85, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  // Markierungsstriche
  g.strokeStyle = 'rgba(255,255,255,0.8)';
  g.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 34, 64 + Math.sin(a) * 34);
    g.lineTo(64 + Math.cos(a) * 42, 64 + Math.sin(a) * 42);
    g.stroke();
  }
  return new THREE.CanvasTexture(c);
}

export type BombVisualState = 'hidden' | 'dropped' | 'planted' | 'defused';

export class BombVisual {
  /**
   * Immer sichtbar, denn das Licht darin darf nie aus der Szene verschwinden: three.js baut die Lampenzahl in jeden
   * Shader ein. Taucht eine Lampe erst beim Fallen oder Legen der Bombe auf, werden alle Materialien der Map neu übersetzt.
   */
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private model = createBombModel();
  private light = new THREE.PointLight(0xff4a1a, 0, 7, 2);
  private beam: THREE.Mesh;
  private beamCore: THREE.Mesh;
  private ring: THREE.Mesh;
  private pulse: THREE.Mesh;
  private band: THREE.MeshStandardMaterial;
  private core: THREE.MeshStandardMaterial;
  private led: THREE.MeshStandardMaterial;
  private screen: THREE.MeshStandardMaterial;
  private state: BombVisualState = 'hidden';
  private flashT = 0;
  private pulseT = 1;
  private defuse = 0;

  constructor() {
    const mat = (o: THREE.Object3D | undefined) => (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
    this.band = mat(this.model.getObjectByName('band'));
    this.core = mat(this.model.getObjectByName('core'));
    this.led = mat(this.model.getObjectByName('led'));
    this.screen = mat(this.model.getObjectByName('screen'));
    this.light.position.set(0, 0.35, 0);
    const additive = (map: THREE.Texture) =>
      new THREE.MeshBasicMaterial({
        map,
        color: ORANGE.clone(),
        transparent: true,
        opacity: 0.5,
        ...STEADY_GLOW,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 6, 16, 1, true), additive(beamTexture()));
    this.beam.position.y = 3;
    // heller Kernstrahl in der Mitte – bleibt auch bei Tageslicht gut erkennbar
    this.beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 6, 8, 1, true), additive((this.beam.material as THREE.MeshBasicMaterial).map!));
    this.beamCore.position.y = 3;
    this.beamCore.renderOrder = 6;
    this.beam.renderOrder = 5;
    const rt = ringTexture();
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), additive(rt));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.02;
    this.ring.renderOrder = 5;
    this.pulse = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), additive(rt));
    this.pulse.rotation.x = -Math.PI / 2;
    this.pulse.position.y = 0.025;
    this.pulse.renderOrder = 5;
    this.body.add(this.model, this.beam, this.beamCore, this.ring, this.pulse);
    this.body.visible = false;
    this.group.add(this.body, this.light);
    this.group.name = 'bomb';
  }

  /** Lage und Zustand aus dem Server-Schnappschuss. showBeam: Lichtsäule zeigen (über Mauern sichtbar) */
  set(state: BombVisualState, x: number, y: number, z: number, defuseProgress: number, showBeam = true) {
    this.state = state;
    this.defuse = defuseProgress;
    this.body.visible = state !== 'hidden';
    if (state === 'hidden') this.light.intensity = 0;
    this.group.position.set(x, y, z);
    this.beam.visible = this.beamCore.visible = showBeam;
  }

  /** Piepton der Bombe: kurzes Aufblitzen + Druckwelle am Boden */
  beep() {
    this.flashT = 1;
    this.pulseT = 0;
  }

  frame(dt: number, t: number, eye?: THREE.Vector3) {
    if (!this.body.visible) return;
    this.flashT = Math.max(0, this.flashT - dt * 6);
    this.pulseT = Math.min(1, this.pulseT + dt * 1.6);
    const beamMat = this.beam.material as THREE.MeshBasicMaterial;
    const ringMat = this.ring.material as THREE.MeshBasicMaterial;
    const pulseMat = this.pulse.material as THREE.MeshBasicMaterial;
    const f = this.flashT;
    let color = ORANGE;
    if (this.state === 'dropped') {
      // Liegt herum: ruhiges Atmen, damit Angreifer sie von weitem finden
      const breathe = 0.5 + 0.5 * Math.sin(t * 2.4);
      beamMat.opacity = 0.28 + breathe * 0.17;
      ringMat.opacity = 0.45 + breathe * 0.25;
      this.light.intensity = 1.2 + breathe * 0.8;
      this.band.emissiveIntensity = 1.5 + breathe * 1.5;
      this.led.emissiveIntensity = 0.5;
      pulseMat.opacity = 0;
    } else if (this.state === 'planted') {
      color = this.defuse > 0 ? CYAN : RED;
      beamMat.opacity = 0.32 + f * 0.45;
      ringMat.opacity = 0.55 + f * 0.4;
      this.light.intensity = 1.5 + f * 9;
      this.band.emissiveIntensity = 2 + f * 5;
      this.led.emissiveIntensity = 1 + f * 12;
      const p = this.pulseT;
      this.pulse.scale.setScalar(0.6 + p * 3.4);
      pulseMat.opacity = (1 - p) * 0.7;
    } else {
      // Entschärft: ruhig cyan
      color = CYAN;
      beamMat.opacity = 0.15;
      ringMat.opacity = 0.35;
      this.light.intensity = 1;
      this.band.emissiveIntensity = 2;
      this.led.emissiveIntensity = 0.3;
      pulseMat.opacity = 0;
    }
    // Entschärfen: Ring füllt sich mit dem Fortschritt
    this.ring.scale.setScalar(this.state === 'planted' && this.defuse > 0 ? 0.6 + this.defuse * 0.6 : 1);
    this.ring.rotation.z += dt * (this.state === 'planted' ? 1.2 : 0.4);
    // Wer an der Bombe steht (legen, entschärfen), schaut nicht durch den Strahl, sonst wäre das ganze Bild rot
    if (eye) beamMat.opacity *= THREE.MathUtils.smoothstep(Math.hypot(eye.x - this.group.position.x, eye.z - this.group.position.z), 0.8, 3.5);
    const coreMat = this.beamCore.material as THREE.MeshBasicMaterial;
    coreMat.opacity = Math.min(1, beamMat.opacity * 2.2);
    coreMat.color.copy(color).lerp(WHITE, 0.35);
    beamMat.color.copy(color);
    ringMat.color.copy(color);
    pulseMat.color.copy(color);
    this.light.color.copy(color);
    this.band.emissive.copy(this.state === 'defused' ? CYAN : ORANGE);
    this.core.emissive.copy(color);
    this.core.emissiveIntensity = 2.5 + f * 4;
    this.screen.emissiveIntensity = 1.2 + f * 0.8;
  }
}

/** Kleines Modell für den Rücken des Trägers */
export function createCarriedBomb(): THREE.Group {
  const g = createBombModel();
  g.traverse((o) => (o as THREE.Mesh).isMesh && moving((o as THREE.Mesh).material as THREE.Material));
  const led = g.getObjectByName('led') as THREE.Mesh;
  // Eigenes LED-Material, damit das Blinken des Trägers die liegende Bombe nicht beeinflusst
  led.material = emissive(0xff2a14, 3);
  return g;
}
