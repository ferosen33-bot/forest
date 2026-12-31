import * as THREE from 'three';

/** Rauchfaden aus dem heißen Lauf nach einer Salve: wenige weiche Schwaden im Raum der Waffenkamera */
const MAX = 10;
let soft: THREE.DataTexture | null = null;

/** weicher, unregelmäßiger Fleck (ohne Canvas, damit es auch ohne Browser läuft) */
function smudge() {
  if (soft) return soft;
  const N = 64,
    d = new Uint8Array(N * N * 4);
  // fester Zufall auf grobem Gitter, weich dazwischen
  let s = 11;
  const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const grid = Array.from({ length: 81 }, r);
  const noise = (x: number, y: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = x - i,
      v = y - j,
      a = u * u * (3 - 2 * u),
      b = v * v * (3 - 2 * v),
      g = (p: number, q: number) => grid[(q % 8) * 9 + (p % 8)];
    return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const q = Math.hypot(x - 31.5, y - 31.5) / 31.5,
        fall = Math.max(0, 1 - q * q) ** 2,
        n = noise(x / 11, y / 11) * 0.65 + noise(x / 5 + 3, y / 5) * 0.35;
      d.set([255, 255, 255, Math.round(255 * fall * Math.min(1, 0.25 + n * 1.1))], (y * N + x) * 4);
    }
  soft = new THREE.DataTexture(d, N, N);
  soft.magFilter = soft.minFilter = THREE.LinearFilter;
  soft.needsUpdate = true;
  return soft;
}

interface Wisp {
  s: THREE.Sprite;
  v: THREE.Vector3;
  age: number;
  life: number;
  alpha: number;
  size: number;
  spin: number;
}

export class MuzzleSmoke {
  private list: Wisp[] = [];
  /** Schuss in Folge, Stärke des Fadens, Zeit bis zum nächsten Schwaden */
  private row = 0;
  private glow = 0;
  private next = 0;
  private since = 9;

  constructor(private parent: THREE.Object3D) {}

  /** `after`: ab so vielen Schuss in Folge raucht der Lauf */
  shot(after: number) {
    this.row++;
    this.since = 0;
    if (this.row >= after) this.glow = Math.min(1, this.glow + (after <= 1 ? 0.8 : 0.3));
  }

  /** `at`: Mündung im Raum der Kamera; `turn`: Blickdrehung dieses Bildes (rad), der Rauch bleibt in der Welt stehen */
  step(dt: number, at: THREE.Vector3 | null, light: number, turnYaw: number, turnPitch: number) {
    this.since += dt;
    if (this.since > 0.3) this.row = 0;
    // beim Schießen bläst jeder Schuss den Rauch weg, danach steigt er auf
    if (this.glow > 0.02 && this.since > 0.09 && at) {
      this.next -= dt;
      if (this.next <= 0) {
        this.next = 0.11;
        this.puff(at, this.glow);
      }
      this.glow *= Math.exp(-dt * 1.9);
    } else if (this.since > 0.09) this.glow = 0;
    for (const w of this.list) {
      if (w.age >= w.life) continue;
      w.age += dt;
      const k = Math.min(1, w.age / w.life),
        p = w.s.position;
      p.addScaledVector(w.v, dt);
      w.v.multiplyScalar(Math.exp(-dt * 0.9));
      p.x += turnYaw * -p.z;
      p.y -= turnPitch * -p.z;
      w.s.scale.setScalar(w.size * (0.35 + 1.5 * Math.sqrt(k)));
      w.s.material.rotation += w.spin * dt;
      w.s.material.opacity = w.alpha * Math.min(1, k * 7) * (1 - k) ** 1.4;
      w.s.material.color.setScalar(light);
      w.s.visible = k < 1;
    }
  }

  private puff(at: THREE.Vector3, glow: number) {
    let w = this.list.find((q) => q.age >= q.life);
    if (!w) {
      if (this.list.length >= MAX) return;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smudge(), transparent: true, depthWrite: false, toneMapped: true }));
      s.renderOrder = 9;
      this.parent.add(s);
      w = { s, v: new THREE.Vector3(), age: 0, life: 1, alpha: 0, size: 0, spin: 0 };
      this.list.push(w);
    }
    w.s.position.copy(at);
    w.v.set((Math.random() - 0.4) * 0.05, 0.1 + Math.random() * 0.05, -0.03);
    w.age = 0;
    w.life = 0.7 + Math.random() * 0.5;
    w.alpha = 0.36 * glow;
    w.size = 0.03 + Math.random() * 0.02;
    w.spin = (Math.random() - 0.5) * 1.4;
    w.s.material.rotation = Math.random() * 6.3;
  }

  get active() {
    return this.list.reduce((n, w) => n + (w.age < w.life ? 1 : 0), 0);
  }

  clear() {
    this.row = this.glow = 0;
    for (const w of this.list) (w.age = w.life), (w.s.visible = false);
  }
}
