import * as THREE from 'three';
import { GRENADE_RULES, MATERIALS, type MaterialId } from '@strike/shared';

/** Wiederverwendete (gepoolte) Effekte in der Welt: Tracer, Einschläge, Partikel, Rauch, Explosionen. */

function radialTexture(inner: string, outer: string, size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function smokeTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const x = s / 2 + (Math.random() - 0.5) * s * 0.45,
      y = s / 2 + (Math.random() - 0.5) * s * 0.45,
      r = s * (0.18 + Math.random() * 0.22);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function decalTexture() {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(10,10,10,1)');
  g.addColorStop(0.25, 'rgba(25,22,20,0.9)');
  g.addColorStop(0.5, 'rgba(40,36,32,0.35)');
  g.addColorStop(1, 'rgba(40,36,32,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Particle {
  alive: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
}

const SURFACE_COLORS: Record<string, number> = { stone: 0xb8a890, metal: 0xffd27a, wood: 0x8a6a46, snow: 0xf4f8ff, glass: 0xcfe8ff, dirt: 0x8a7458, tile: 0xd0ccc4 };

export interface SmokeVisual {
  id: number;
  group: THREE.Group;
  sprites: THREE.Sprite[];
  born: number;
  until: number;
  seen: number;
}

export class Effects {
  readonly group = new THREE.Group();
  private tracers: { mesh: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3; len: number; speed: number }[] = [];
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  private particles: Particle[] = [];
  private points: THREE.Points;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pSize: Float32Array;
  private flashes: { light: THREE.PointLight; sprite: THREE.Sprite; t: number; dur: number }[] = [];
  readonly smokes = new Map<number, SmokeVisual>();
  private smokeTex = smokeTexture();
  private flareTex = radialTexture('rgba(255,236,190,1)', 'rgba(255,140,40,0)');
  private maxParticles: number;
  private decalGeo = new THREE.PlaneGeometry(1, 1);
  private decalMat: THREE.MeshBasicMaterial;
  private tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  private tracerGeo = new THREE.CylinderGeometry(0.008, 0.008, 1, 4, 1, true).rotateX(Math.PI / 2);

  constructor(
    private quality: 'low' | 'medium' | 'high',
  ) {
    this.maxParticles = quality === 'high' ? 1600 : quality === 'medium' ? 900 : 400;
    for (let i = 0; i < this.maxParticles; i++)
      this.particles.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0.05, color: new THREE.Color(), gravity: 9, drag: 1 });
    this.pPos = new Float32Array(this.maxParticles * 3);
    this.pCol = new Float32Array(this.maxParticles * 3);
    this.pSize = new Float32Array(this.maxParticles);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.pSize, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; varying vec3 vColor; uniform float scale;
        void main(){ vColor = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vColor; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard; gl_FragColor = vec4(vColor, smoothstep(0.5, 0.15, d)); }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);
    this.decalMat = new THREE.MeshBasicMaterial({ map: decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const decalCount = quality === 'high' ? 300 : quality === 'medium' ? 160 : 60;
    for (let i = 0; i < decalCount; i++) {
      const d = new THREE.Mesh(this.decalGeo, this.decalMat);
      d.visible = false;
      d.scale.setScalar(0.09);
      this.group.add(d);
      this.decals.push(d);
    }
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.tracers.push({ mesh, t: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), len: 0, speed: 0 });
    }
    for (let i = 0; i < 8; i++) {
      const light = new THREE.PointLight(0xffb060, 0, 6, 2);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flareTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.visible = false;
      this.group.add(light, sprite);
      this.flashes.push({ light, sprite, t: 1, dur: 0.05 });
    }
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3) {
    const tr = this.tracers.find((x) => x.t >= 1) ?? this.tracers[0];
    tr.from.copy(from);
    tr.to.copy(to);
    tr.len = from.distanceTo(to);
    tr.t = 0;
    tr.speed = 900 / Math.max(1, tr.len);
    tr.mesh.visible = true;
  }

  /** Mündungsfeuer in der Welt (für andere Spieler; für sich selbst im Viewmodel) */
  muzzleFlash(pos: THREE.Vector3, size = 0.5, withLight = true) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.05;
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(size);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.intensity = withLight ? 6 : 0;
  }

  explosionFlash(pos: THREE.Vector3) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.25;
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(4.5);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.distance = 18;
    f.light.intensity = 60;
  }

  private spawn(p: THREE.Vector3, v: THREE.Vector3, life: number, size: number, color: number | THREE.Color, gravity = 9, drag = 1) {
    let x = this.particles.find((q) => !q.alive);
    if (!x) x = this.particles[(Math.random() * this.particles.length) | 0];
    x.alive = true;
    x.p.copy(p);
    x.v.copy(v);
    x.life = 0;
    x.max = life;
    x.size = size;
    x.gravity = gravity;
    x.drag = drag;
    if (typeof color === 'number') x.color.setHex(color);
    else x.color.copy(color);
  }

  impact(pos: THREE.Vector3, normal: THREE.Vector3, mat: MaterialId) {
    // Einschussloch
    if (mat !== 'glass' && !mat.startsWith('neon')) {
      const d = this.decals[this.decalIdx++ % this.decals.length];
      d.visible = true;
      d.position.copy(pos).addScaledVector(normal, 0.006);
      d.lookAt(pos.clone().add(normal));
      d.rotateZ(Math.random() * Math.PI * 2);
      d.scale.setScalar(0.07 + Math.random() * 0.04);
    }
    const surf = MATERIALS[mat]?.surface ?? 'stone';
    const col = SURFACE_COLORS[surf] ?? 0xb8a890;
    const n = this.quality === 'low' ? 4 : 9;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.copy(normal).multiplyScalar(1.5 + Math.random() * 2.5);
      v.x += (Math.random() - 0.5) * 2.4;
      v.y += Math.random() * 1.8;
      v.z += (Math.random() - 0.5) * 2.4;
      const metal = surf === 'metal';
      this.spawn(pos, v, metal ? 0.18 + Math.random() * 0.15 : 0.35 + Math.random() * 0.3, metal ? 0.025 : 0.05, metal && i % 2 ? 0xffc060 : col, 9);
    }
    // Staubwolke
    for (let i = 0; i < (this.quality === 'low' ? 1 : 3); i++) {
      v.copy(normal).multiplyScalar(0.4 + Math.random() * 0.6);
      this.spawn(pos, v, 0.7 + Math.random() * 0.4, 0.22 + Math.random() * 0.15, new THREE.Color(col).multiplyScalar(0.85), -0.2, 2.5);
    }
  }

  blood(pos: THREE.Vector3, dir: THREE.Vector3, heavy: boolean, zombie = false) {
    const n = heavy ? 14 : 7;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.copy(dir).multiplyScalar(1 + Math.random() * 2);
      v.x += (Math.random() - 0.5) * 1.5;
      v.y += Math.random() * 1.2;
      v.z += (Math.random() - 0.5) * 1.5;
      this.spawn(pos, v, 0.3 + Math.random() * 0.3, 0.05 + Math.random() * 0.04, zombie ? 0x4a5a18 : 0x7a0a08, 9);
    }
    this.spawn(pos, dir.clone().multiplyScalar(0.3), 0.35, heavy ? 0.5 : 0.3, zombie ? 0x3a4a14 : 0x5a0806, 0, 3);
  }

  explosion(pos: THREE.Vector3) {
    this.explosionFlash(pos);
    const v = new THREE.Vector3();
    const n = this.quality === 'low' ? 30 : 70;
    for (let i = 0; i < n; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).normalize().multiplyScalar(4 + Math.random() * 9);
      this.spawn(pos, v, 0.4 + Math.random() * 0.6, 0.06, i % 3 ? 0xffb040 : 0xffe8a0, 7, 1.5);
    }
    for (let i = 0; i < n / 3; i++) {
      v.set(Math.random() - 0.5, Math.random() * 0.6 + 0.2, Math.random() - 0.5).multiplyScalar(3);
      this.spawn(pos, v, 1.6 + Math.random(), 0.9 + Math.random() * 0.8, 0x2a2622, -0.6, 1.8);
    }
  }

  flashbang(pos: THREE.Vector3) {
    const f = this.flashes.find((x) => x.t >= x.dur) ?? this.flashes[0];
    f.t = 0;
    f.dur = 0.18;
    f.sprite.position.copy(pos);
    f.sprite.scale.setScalar(6);
    f.sprite.visible = true;
    f.light.position.copy(pos);
    f.light.color.setHex(0xffffff);
    f.light.distance = 20;
    f.light.intensity = 80;
  }

  /** Rauchwolken aus dem Snapshot synchronisieren (Server ist maßgeblich). */
  syncSmokes(list: [number, number, number, number, number][] | undefined, now: number) {
    const seen = new Set<number>();
    for (const [id, x, y, z, left] of list ?? []) {
      seen.add(id);
      let s = this.smokes.get(id);
      if (!s) {
        s = this.makeSmoke(id, new THREE.Vector3(x, y, z), now, now + left);
        this.smokes.set(id, s);
      }
      s.until = now + left;
      s.seen = now;
    }
    for (const [id, s] of this.smokes)
      if (!seen.has(id) && now - s.seen > 0.5) {
        s.group.removeFromParent();
        for (const sp of s.sprites) sp.material.dispose();
        this.smokes.delete(id);
      }
  }

  private makeSmoke(id: number, pos: THREE.Vector3, now: number, until: number): SmokeVisual {
    const g = new THREE.Group();
    g.position.copy(pos);
    const R = GRENADE_RULES.smokeRadius;
    const count = this.quality === 'low' ? 26 : this.quality === 'medium' ? 40 : 60;
    const sprites: THREE.Sprite[] = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xb9bcc0, transparent: true, depthWrite: false, opacity: 0 });
      const s = new THREE.Sprite(m);
      const a = Math.random() * Math.PI * 2,
        r = Math.sqrt(Math.random()) * R * 0.8;
      s.position.set(Math.cos(a) * r, Math.random() * R * 0.75 - 0.3, Math.sin(a) * r);
      s.userData.base = s.position.clone();
      s.userData.spin = (Math.random() - 0.5) * 0.3;
      s.scale.setScalar(R * (0.9 + Math.random() * 0.7));
      g.add(s);
      sprites.push(s);
    }
    this.group.add(g);
    return { id, group: g, sprites, born: now, until, seen: now };
  }

  update(dt: number, now: number) {
    for (const tr of this.tracers) {
      if (tr.t >= 1) continue;
      tr.t += dt * tr.speed;
      if (tr.t >= 1) {
        tr.mesh.visible = false;
        continue;
      }
      const seg = Math.min(4, tr.len * 0.35);
      const head = tr.from.clone().lerp(tr.to, Math.min(1, tr.t + seg / tr.len));
      const tail = tr.from.clone().lerp(tr.to, tr.t);
      tr.mesh.position.copy(head).add(tail).multiplyScalar(0.5);
      tr.mesh.lookAt(head);
      tr.mesh.scale.set(1, 1, head.distanceTo(tail));
    }
    for (const f of this.flashes) {
      if (f.t >= f.dur) {
        f.sprite.visible = false;
        f.light.intensity = 0;
        continue;
      }
      f.t += dt;
      const k = 1 - f.t / f.dur;
      (f.sprite.material as THREE.SpriteMaterial).opacity = k;
      if (f.light.intensity > 0) f.light.intensity *= Math.pow(0.001, dt / f.dur);
      if (f.t >= f.dur) {
        f.light.distance = 6;
        f.light.color.setHex(0xffb060);
      }
    }
    let n = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.alive) {
        this.pSize[i] = 0;
        continue;
      }
      p.life += dt;
      if (p.life >= p.max) {
        p.alive = false;
        this.pSize[i] = 0;
        continue;
      }
      p.v.y -= p.gravity * dt;
      p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.p.addScaledVector(p.v, dt);
      const k = 1 - p.life / p.max;
      this.pPos[i * 3] = p.p.x;
      this.pPos[i * 3 + 1] = p.p.y;
      this.pPos[i * 3 + 2] = p.p.z;
      this.pCol[i * 3] = p.color.r;
      this.pCol[i * 3 + 1] = p.color.g;
      this.pCol[i * 3 + 2] = p.color.b;
      this.pSize[i] = p.size * (p.drag > 1.4 ? 1 + (1 - k) * 2 : k);
      n++;
    }
    const geo = this.points.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.attributes.size.needsUpdate = true;
    void n;
    for (const s of this.smokes.values()) {
      const age = now - s.born;
      const left = s.until - now;
      const fade = Math.min(1, age / 1.2) * Math.min(1, Math.max(0, left / 2));
      for (const sp of s.sprites) {
        const b = sp.userData.base as THREE.Vector3;
        const grow = Math.min(1, age / 1.5);
        sp.position.set(b.x * (0.3 + grow * 0.7), b.y * (0.3 + grow * 0.7) + Math.sin(now * 0.3 + b.x) * 0.1, b.z * (0.3 + grow * 0.7));
        sp.material.rotation += sp.userData.spin * dt;
        sp.material.opacity = 0.62 * fade;
      }
    }
  }

  setPixelScale(heightPx: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  clearDecals() {
    for (const d of this.decals) d.visible = false;
  }
}
