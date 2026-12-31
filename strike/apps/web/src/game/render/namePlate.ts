import * as THREE from 'three';
import { levelTier, levelTint } from '../../levelLook';

/**
 * Schild über einer Figur: Abzeichen mit Stufe, Name und Titel. Es rastet ein wie ein Funkbild (Zeilen reißen, dann steht
 * es) und fällt genauso wieder zusammen. Feste Bildschirmgröße: nah wird nichts riesig, fern bleibt es lesbar.
 */
export interface PlateInfo {
  name: string;
  color: string;
  /** Stufe eines echten Spielers */
  lv?: number;
  /** zweite Zeile: Titel oder Beruf */
  sub?: string;
  bot?: boolean;
  /** im Match: klein, nur beim Hinsehen */
  match?: boolean;
}

const W = 512,
  H = 104;
/** Höhe in Bildeinheiten (Match, Insel) und Abstand über dem Kopf in Schildhöhen */
const SIZE = { match: 0.046, hub: 0.064 },
  LIFT = 0.14;
/** Insel: ab hier baut sich das Schild auf, davor steht nur das Abzeichen (m) */
const NEAR = 15,
  FAR = 46;
const FONT = '"Inter", "Segoe UI", system-ui, sans-serif';
const DARK = 'rgba(8,12,18,';

/** Umriss mit abgeschrägten Ecken */
function cut(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number) {
  g.beginPath();
  g.moveTo(x + c, y);
  g.lineTo(x + w - c, y);
  g.lineTo(x + w, y + c);
  g.lineTo(x + w, y + h - c);
  g.lineTo(x + w - c, y + h);
  g.lineTo(x + c, y + h);
  g.lineTo(x, y + h - c);
  g.lineTo(x, y + c);
  g.closePath();
}

/** Abzeichen: Je höher die Stufe, desto mehr Beschlag – Kerben, zweiter Rand, Zinne, Schwingen, zuletzt ganz ausgefüllt */
export function drawBadge(g: CanvasRenderingContext2D, x: number, y: number, s: number, lv: number) {
  const tier = levelTier(lv),
    tint = levelTint(lv),
    k = s / 84;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineJoin = 'miter';
  if (tier >= 4) {
    // Schwingen
    g.fillStyle = tint;
    for (const q of [-1, 1])
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.moveTo(42 + q * 40, 26 + i * 13);
        g.lineTo(42 + q * (54 - i * 3), 18 + i * 13);
        g.lineTo(42 + q * (54 - i * 3), 25 + i * 13);
        g.lineTo(42 + q * 40, 34 + i * 13);
        g.fill();
      }
  }
  cut(g, 7, 7, 70, 70, 16);
  g.fillStyle = tier === 5 ? tint : `${DARK}0.9)`;
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = tint;
  g.stroke();
  if (tier >= 2) {
    cut(g, 14.5, 14.5, 55, 55, 12);
    g.lineWidth = 1.6;
    g.strokeStyle = tier === 5 ? `${DARK}0.7)` : tint;
    g.stroke();
  }
  g.fillStyle = tint;
  if (tier === 1 || tier === 2) for (const q of [0, 78]) g.fillRect(q, 34, 6, 16);
  if (tier >= 3)
    for (const [a, b] of [[30, 4], [38, 0], [46, 4]]) {
      g.beginPath();
      g.moveTo(a, 5);
      g.lineTo(a + 4, b - 3);
      g.lineTo(a + 8, 5);
      g.fill();
    }
  g.fillStyle = tier === 5 ? '#160504' : '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const n = String(lv);
  g.font = `800 ${n.length > 2 ? 27 : 36}px ${FONT}`;
  g.fillText(n, 42, n.length > 2 ? 52 : 55);
  g.restore();
}

/** Schild zeichnen; gibt zurück, wie breit es geworden ist (0…1) */
function drawPlate(g: CanvasRenderingContext2D, i: PlateInfo): number {
  g.clearRect(0, 0, W, H);
  const two = !!i.sub && !i.match,
    person = !i.bot && i.lv === undefined,
    left = person ? 10 : 98;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const name = `700 ${two ? 34 : 38}px ${FONT}`,
    sub = `600 22px ${FONT}`;
  g.font = name;
  const room = W - left - 24,
    nw = Math.min(room, g.measureText(i.name).width);
  g.font = sub;
  const text = i.sub?.toUpperCase() ?? '';
  g.letterSpacing = '1.5px';
  const sw = two ? Math.min(room, g.measureText(text).width) : 0;
  const right = left + Math.max(nw, sw) + 18,
    top = 14,
    tall = 76;
  // dunkle Fläche nur so weit wie der Text, rechts schräg abgeschnitten wie die Anzeigen im Spiel
  const x0 = person ? 0 : 52;
  g.fillStyle = `${DARK}0.7)`;
  g.beginPath();
  g.moveTo(x0, top);
  g.lineTo(right, top);
  g.lineTo(right + 0, top + tall - 16);
  g.lineTo(right - 16, top + tall);
  g.lineTo(x0, top + tall);
  g.fill();
  const tint = i.lv === undefined ? i.color : levelTint(i.lv);
  g.fillStyle = i.bot ? '#8b97a5' : tint;
  if (person) g.fillRect(0, top, 5, tall);
  else g.fillRect(x0 + 40, top + tall - 4, right - 16 - x0 - 40, 4);
  if (i.bot) {
    cut(g, 7, 17, 78, 70, 14);
    g.fillStyle = `${DARK}0.9)`;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#8b97a5';
    g.stroke();
    g.letterSpacing = '0px';
    g.font = `800 27px ${FONT}`;
    g.textAlign = 'center';
    g.fillStyle = '#c3ccd6';
    g.fillText('BOT', 46, 62);
    g.textAlign = 'left';
  }
  g.letterSpacing = '0px';
  g.font = name;
  g.fillStyle = i.color;
  g.fillText(i.name, left, two ? 49 : 65, room);
  if (two) {
    g.font = sub;
    g.letterSpacing = '1.5px';
    g.fillStyle = 'rgba(226,234,243,0.82)';
    g.fillText(text, left, 75, room);
  }
  g.letterSpacing = '0px';
  if (i.lv !== undefined) drawBadge(g, 4, 10, 84, i.lv);
  return Math.min(1, (right + 2) / W);
}

const HASH = 'float plateHash( float n ) { return fract( sin( n * 91.345 ) * 47453.5453 ); }';
type Uniforms = Record<string, { value: number }>;
function plateMaterial(map: THREE.Texture, u: Uniforms) {
  const m = new THREE.SpriteMaterial({ map, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = `uniform float uR, uT, uShine, uHeat, uWide;\n${HASH}\n${s.fragmentShader}`.replace(
      '#include <map_fragment>',
      `
      vec2 q = vMapUv;
      float open = 1.0 - uR;
      // Zeilen reißen seitlich, bis das Signal steht
      float row = floor( q.y * 26.0 ), beat = floor( uT * 34.0 );
      float tear = step( 0.45, plateHash( row + beat * 3.0 ) ) * ( plateHash( row * 7.0 + beat ) - 0.5 );
      q.x += tear * 0.3 * open * open;
      vec4 c = texture2D( map, q );
      // läuft vom Abzeichen nach rechts auf
      float front = mix( -0.04, uWide + 0.05, smoothstep( 0.0, 1.0, uR ) );
      c.a *= smoothstep( front + 0.012, front - 0.012, q.x );
      c.rgb = mix( c.rgb, vec3( 1.0 ), exp( -abs( q.x - front ) * 46.0 ) * smoothstep( 0.0, 0.2, open ) );
      // ab und zu läuft ein schmaler Glanz über das Abzeichen
      float s1 = q.x * 4.92 + ( q.y - 0.5 ) * 0.5;
      c.rgb += vec3( 0.55 ) * smoothstep( 0.1, 0.0, abs( s1 - uShine ) ) * step( q.x, 0.19 );
      c.rgb = mix( c.rgb, vec3( 1.0, 0.97, 0.9 ), uHeat * step( q.x, 0.19 ) );
      diffuseColor *= c;`,
    );
  };
  m.customProgramCacheKey = () => 'namePlate';
  return m;
}

/** Achteck wie das Abzeichen, dazu Funken, die nach außen schießen */
const BURST = `
  vec2 p = vMapUv * 2.0 - 1.0;
  float d = max( max( abs( p.x ), abs( p.y ) ), ( abs( p.x ) + abs( p.y ) ) * 0.78 );
  float k = uK, e = 1.0 - pow( 1.0 - k, 3.0 );
  float r1 = 0.2 + 0.72 * e, r2 = 0.2 + 0.72 * ( 1.0 - pow( 1.0 - clamp( k * 1.25 - 0.22, 0.0, 1.0 ), 3.0 ) );
  float px = fwidth( d ) * 1.2, w1 = 0.035 * ( 1.0 - k ) + 0.006, w2 = 0.016 * ( 1.0 - k ) + 0.004;
  float g = smoothstep( w1 + px, w1 - px, abs( d - r1 ) ) + 0.55 * smoothstep( w2 + px, w2 - px, abs( d - r2 ) );
  // innen klingt der Ring weich aus, damit er wie ein Stoß wirkt und nicht wie ein Rahmen
  g += 0.3 * step( d, r1 ) * smoothstep( r1 - 0.42, r1, d );
  // Splitter: unterschiedlich lange Striche, die sich vom Abzeichen lösen
  float a = ( atan( p.y, p.x ) / 6.28318 + 0.5 ) * 40.0, i = floor( a ), h = plateHash( i + 3.0 );
  float len = length( p ), run = 0.22 + ( 0.3 + 0.46 * h ) * e, tail = ( 0.1 + 0.22 * h ) * ( 1.0 - e ) + 0.015;
  float slim = abs( fract( a ) - 0.5 ) * len, sp = 0.05 + fwidth( slim );
  g += step( 0.42, h ) * smoothstep( sp, 0.0, slim ) * smoothstep( run + 0.01, run - 0.01, len ) * smoothstep( run - tail, run, len ) * 1.6;
  diffuseColor = vec4( mix( uC, vec3( 1.0 ), 0.55 * ( 1.0 - e ) ), clamp( g, 0.0, 1.4 ) * pow( 1.0 - k, 1.15 ) );`;
let white: THREE.DataTexture | null = null;
function burstMaterial(k: { value: number }, color: THREE.Color) {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
  }
  const m = new THREE.SpriteMaterial({ map: white, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uK: k, uC: { value: color } });
    s.fragmentShader = `uniform float uK;\nuniform vec3 uC;\n${HASH}\n${s.fragmentShader}`.replace('#include <map_fragment>', BURST);
  };
  m.customProgramCacheKey = () => 'plateBurst';
  return m;
}
/** Welle am Boden rund um die Füße */
function ringMaterial(k: { value: number }, color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uK: k, uC: { value: color } },
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `uniform float uK; uniform vec3 uC; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float d = max( max( abs( p.x ), abs( p.y ) ), ( abs( p.x ) + abs( p.y ) ) * 0.78 ), e = 1.0 - pow( 1.0 - uK, 3.0 );
        float r = 0.08 + 0.88 * e, g = smoothstep( 0.02, 0.0, abs( d - r ) ) + 0.35 * smoothstep( r - 0.3, r, d ) * step( d, r );
        gl_FragColor = vec4( uC * 1.6, g * pow( 1.0 - uK, 1.4 ) );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
}

/**
 * Schilder kommen erst über das fertige Bild: So bleiben Schrift und Farben scharf, statt durch Nachbearbeitung und
 * Kantenglättung zu verwischen.
 */
const over = new THREE.Scene();
const pinned = new Map<THREE.Object3D, THREE.Object3D>();
/** `mark` (Sprite) folgt im Schildbild dem Ort von `root`; ist die Figur ausgeblendet, fehlt auch ihr Schild */
export function pin(mark: THREE.Object3D, root: THREE.Object3D) {
  const at = new THREE.Group();
  at.add(mark);
  over.add(at);
  pinned.set(at, root);
}
export function unpin(mark: THREE.Object3D) {
  const at = mark.parent;
  if (!at || !pinned.delete(at)) return;
  over.remove(at);
}
export function drawPlates(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
  let any = false;
  for (const [at, root] of pinned) {
    let o: THREE.Object3D | null = root,
      top = root;
    while (o?.visible) {
      top = o;
      o = o.parent;
    }
    at.visible = !o && (top as THREE.Scene).isScene === true;
    if (!at.visible) continue;
    at.position.setFromMatrixPosition(root.matrixWorld);
    any = true;
  }
  if (!any) return;
  const auto = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setRenderTarget(null);
  renderer.render(over, camera);
  renderer.autoClear = auto;
}

/** Ablauf des Aufstiegs (s): Abzeichen glüht auf – neue Zahl schlägt ein – Meldung – zurück zum Titel */
const HIT = 0.6,
  SAY = 3.8;
const _p = new THREE.Vector3();

export class NamePlate {
  readonly tag: THREE.Sprite;
  readonly mark: THREE.Sprite;
  /** Breite des Inhalts als Anteil der Tafel */
  wide = 1;
  /** Lage im Bild in halben Bildhöhen (für die Staffelung), solange das Schild zu sehen ist */
  at: { x: number; y: number; dist: number } | null = null;
  private g: CanvasRenderingContext2D;
  private u: Uniforms = { uR: { value: 0 }, uT: { value: 0 }, uShine: { value: -1 }, uHeat: { value: 0 }, uWide: { value: 1 } };
  private open = false;
  private last = -1;
  private away = 0;
  private size: number;
  private seed = Math.random() * 7;
  private up: { t: number; to: number; hit: boolean; onHit?: () => void } | null = null;
  private burst: { sprite: THREE.Sprite; ring: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; k: { value: number } } | null = null;

  constructor(
    private root: THREE.Object3D,
    private info: PlateInfo,
  ) {
    this.info = { ...info };
    const canvas = (w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return [c.getContext('2d')!, t] as const;
    };
    this.size = info.match ? SIZE.match : SIZE.hub;
    const [g, map] = canvas(W, H);
    this.g = g;
    this.tag = new THREE.Sprite(plateMaterial(map, this.u));
    this.draw();
    // aus der Ferne: auf der Insel das Abzeichen, im Match ein kleines Dreieck
    const badge = !info.match && info.lv !== undefined,
      [m, small] = canvas(badge ? 96 : 32, badge ? 96 : 32);
    if (badge) drawBadge(m, 6, 8, 84, info.lv!);
    else {
      m.beginPath();
      m.moveTo(5, 8);
      m.lineTo(27, 8);
      m.lineTo(16, 25);
      m.closePath();
      m.lineWidth = 5;
      m.strokeStyle = 'rgba(0,0,0,0.75)';
      m.stroke();
      m.fillStyle = info.color;
      m.fill();
    }
    this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: small, depthTest: false, transparent: true, sizeAttenuation: false, fog: false, toneMapped: false }));
    this.mark.scale.setScalar(badge ? 0.026 : 0.015);
    this.mark.center.set(0.5, 0);
    for (const s of [this.tag, this.mark]) {
      s.position.y = 2.02;
      s.renderOrder = 10;
      s.visible = false;
      pin(s, root);
    }
  }

  get height() {
    return this.size;
  }
  get width() {
    return (this.size * W) / H;
  }
  /** Anteil, der schon steht (0…1) */
  get shown() {
    return this.u.uR.value;
  }

  private draw(over?: Partial<PlateInfo>) {
    this.wide = this.u.uWide.value = drawPlate(this.g, { ...this.info, ...over });
    this.tag.material.map!.needsUpdate = true;
  }

  /** Neue Stufe: Die Zahl schlägt ein, eine Welle läuft über den Boden. `onHit` im Augenblick des Einschlags */
  levelUp(to: number, onHit?: () => void) {
    if (this.info.lv === undefined || to <= (this.up?.to ?? this.info.lv)) return;
    if (this.up?.hit) this.draw();
    this.up = { t: 0, to, hit: false, onHit };
  }

  /** Gleiche Person, neuer Stand? Eine höhere Stufe wird gefeiert, alles andere braucht ein neues Schild (false) */
  accept(i: PlateInfo, onHit?: () => void): boolean {
    const a = this.info;
    if (i.name !== a.name || i.color !== a.color || i.bot !== a.bot || i.match !== a.match) return false;
    if (i.lv === (this.up?.to ?? a.lv) && i.sub === a.sub) return true;
    if (i.match || i.lv === undefined || a.lv === undefined || i.lv < a.lv) return false;
    if (i.sub !== a.sub) {
      a.sub = i.sub;
      if (!this.up) this.draw();
    }
    this.levelUp(i.lv, onHit);
    return true;
  }
  get rising() {
    return !!this.up;
  }

  /** `dist` ≤ 1,6 blendet aus; `seen` = nichts steht davor; `t` in Sekunden */
  update(camera: THREE.Camera, dist: number, wide: number, alive: boolean, t: number, seen = true) {
    const dt = this.last < 0 ? 0 : Math.min(0.1, Math.max(0, t - this.last)),
      u = this.u,
      hub = !this.info.match;
    this.last = t;
    _p.set(this.root.position.x, this.root.position.y + 2.02, this.root.position.z).project(camera);
    // hinter der Anzeige am oberen Bildrand verschwindet es
    const show = alive && dist > 1.6 && _p.z < 1 && !(_p.y > 0.72 && Math.abs(_p.x) < 0.62) && (!hub || dist < FAR);
    if (hub) this.open = dist < (this.open ? NEAR + 3 : NEAR);
    else {
      // Abstand zur Bildmitte in halben Bildhöhen
      const off = Math.hypot(_p.x * wide, _p.y + (1.1 / Math.max(2, dist)) * 0.9);
      this.open = off < (this.open ? 0.36 : 0.3);
    }
    const up = this.up;
    if (up && show) this.open = true;
    if (!show || !seen) this.open = false;
    // im Match muss der Name sofort dastehen
    const speed = this.open ? (hub ? 1 / 0.55 : 1 / 0.16) : -1 / 0.18;
    u.uR.value = show ? THREE.MathUtils.clamp(u.uR.value + dt * speed, 0, 1) : 0;
    u.uT.value = t % 60;
    u.uShine.value = hub ? ((t + this.seed) % 6.5) * 2.2 - 0.6 : -1;
    let pop = 1;
    if (up && show && u.uR.value === 1) {
      up.t += dt;
      const after = up.t - HIT;
      if (after < 0) u.uHeat.value = (up.t / HIT) ** 2;
      else {
        if (!up.hit) {
          up.hit = true;
          this.info = { ...this.info, lv: up.to };
          this.draw({ sub: `Stufe ${up.to} erreicht` });
          this.fire();
          up.onHit?.();
        }
        u.uHeat.value = Math.max(0, 1 - after / 0.5);
        pop = 1 + 0.32 * Math.exp(-after * 7) * Math.cos(after * 16);
        if (after > SAY) {
          this.up = null;
          this.draw();
          u.uR.value = 0.55; // Funkbild springt zurück auf den Titel
          u.uHeat.value = 0;
        }
      }
    }
    this.stepBurst(dt);
    const f = u.uR.value,
      tag = this.tag,
      far = hub ? THREE.MathUtils.clamp((FAR - dist) / 8, 0, 1) : 1;
    tag.visible = show && f > 0;
    tag.scale.set(this.width * pop, this.size * pop, 1);
    tag.center.set(this.wide / 2, -LIFT);
    tag.material.opacity = far;
    this.away = THREE.MathUtils.clamp(this.away + (seen ? -dt : dt) * 5, 0, 1);
    this.mark.visible = show && (!hub || (f < 1 && this.away < 1));
    this.mark.material.opacity = hub ? Math.max(0, 1 - f * 2.5) * far * 0.9 * (1 - this.away) : this.open ? 0.95 : dist > 40 ? 0.35 : 0.6;
    this.at = tag.visible ? { x: _p.x * wide, y: _p.y + LIFT * this.size * camera.projectionMatrix.elements[5], dist } : null;
  }

  /** Nach oben rücken, damit Schilder in derselben Richtung nicht aufeinander liegen (halbe Bildhöhen); −1 = kein Platz */
  raise(up: number, f: number) {
    if (up < 0) this.tag.visible = false;
    else this.tag.center.y = -LIFT - up / (this.size * f);
  }

  private fire() {
    const color = new THREE.Color(levelTint(this.info.lv!)),
      k = { value: 0 },
      sprite = new THREE.Sprite(burstMaterial(k, color)),
      ring = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), ringMaterial(k, color));
    sprite.position.y = 2.02;
    sprite.renderOrder = 9;
    ring.position.y = 0.05;
    pin(sprite, this.root);
    this.root.add(ring);
    this.clearBurst();
    this.burst = { sprite, ring, k };
  }
  private stepBurst(dt: number) {
    const b = this.burst;
    if (!b) return;
    b.k.value += dt / 1.25;
    if (b.k.value >= 1) return this.clearBurst();
    // Mitte des Abzeichens
    const s = 0.2,
      w = this.width,
      cx = this.wide * w * 0.5 - (46 / W) * w,
      cy = LIFT * this.size + this.size * 0.5;
    b.sprite.scale.set(s, s, 1);
    b.sprite.center.set(0.5 + cx / s, 0.5 - cy / s);
    b.sprite.visible = this.tag.visible;
  }
  private clearBurst() {
    const b = this.burst;
    if (!b) return;
    unpin(b.sprite);
    this.root.remove(b.ring);
    b.sprite.material.dispose();
    b.ring.geometry.dispose();
    b.ring.material.dispose();
    this.burst = null;
  }

  dispose() {
    this.clearBurst();
    for (const s of [this.tag, this.mark]) {
      unpin(s);
      s.material.map?.dispose();
      s.material.dispose();
    }
  }
}
