import * as THREE from 'three';
import { activeHeld, activeWeapon, canReload, itemOf, reloadSeconds, type GunState, type WeaponDef, type Wear } from '@strike/shared';
import { buildWeaponModel } from './weaponModels';
import { ZOMBIE, ZombieArms, gripToWorld, mixTargets, onZombieArmsReady, type Side } from './zombieArms';
import type { WearPaint } from './paints';
import { FpHands, onFpHandsReady, type HandsLook } from './fphands';
import { ARM_JOINTS, FpPlayer, SoftClock, clipFrame, drawLength, fpData, reloadFrame, reloadPlan, samplePose, shotFrame, stillFrame, turnHands, type Clip, type Frame, type ReloadPlan } from './fpanim';
import { Heft, armDrop, carryOf, drawView, lookFrame, lookOf, reloadHits, reloadKeys, tossAt, track, type Hit, type Key } from './acting';
import { brass, casingGeo, shell } from './casings';
import type { ThemeDef } from './themes';
import type { GiVolume } from './gi/volume';
import { flashAtlas, shuffleFlash } from './flash';
import { kickOf, Shock } from '../recoil';
import { Stride } from './stride';
import { Hold, handlingOf, kickSide } from './handling';
import { MuzzleSmoke } from './muzzleSmoke';

/** Skelettraum (+Z vorn) so vor die Kamera stellen, dass der Griff an seinem Platz im Bild liegt; gibt diesen Platz zurück */
export function placeInView(R: THREE.Object3D, def: WeaponDef, m: { unit: number; grip: number[] }): THREE.Vector3 {
  const [right, down, ahead, pitch = 0, yaw = 0, roll = 0] = PLACE[def.id] ?? (def.category === 'pistol' ? PISTOL : RIFLE), rad = Math.PI / 180;
  const place = new THREE.Vector3(right, -down, -ahead).multiplyScalar(0.01);
  R.rotation.set(pitch * rad, Math.PI + yaw * rad, -roll * rad, 'YXZ');
  R.scale.setScalar(m.unit);
  R.position.fromArray(m.grip).multiplyScalar(-m.unit).applyEuler(R.rotation).add(place);
  return place;
}

/** sichtbare Patronen im Gurt des Maschinengewehrs */
const BELT = 9;

/** Halbe Kantenlänge des Bereichs um Hände und Waffe, der sich selbst beschattet (m) */
const SHADE = 0.55;

export interface PlaceLight {
  gi: GiVolume;
  sun: THREE.DirectionalLight;
  /** Richtung zur Sonne */
  dir: THREE.Vector3;
  /** Kantenlänge der Schattenkarte, 0 = ohne */
  shadow: number;
}

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/** Stärke des Mündungsfeuers (t = 0…1). Nie unter 0: Eine negative Lichtstärke färbt Arme und Waffe ein Bild lang blau-schwarz. */
export const flashLevel = (t: number) => Math.max(0, 1 - t);

/**
 * Sichtfeld der Waffe: Die Einstellung ist wie in CS als waagerechter Winkel bei 4:3 gemeint, die Kamera braucht den
 * senkrechten (68 → 54 Grad). Vorher wurde 68 direkt als senkrechter Winkel benutzt, dadurch war alles um ein Drittel zu klein.
 */
export const verticalFov = (f: number) => (Math.atan(Math.tan((f * Math.PI) / 360) * 0.75) * 360) / Math.PI;

const { smoothstep } = THREE.MathUtils;
const _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _z = new THREE.Vector3(0, 0, 1);
const _add = [0, 0, 0, 0, 0, 0];
let openHand: Float32Array | null = null;

const motionMatrix = (m: THREE.Matrix4, [rx, ry, rz, x, y, z]: number[]) => m.makeRotationFromEuler(_e.set(rx, ry, rz)).setPosition(x, y, z);

/** Lage des Griffs im Bild: rechts, unten, vor dem Auge (cm); Neigung, Drehung nach innen, Verkanten (Grad) */
type Place = [number, number, number, number?, number?, number?];
const RIFLE: Place = [8.6, 15.4, 17.5, 0, 1.5];
const PISTOL: Place = [5.8, 12.2, 26.5, 0, 1.5];
/** Ziehen: wie weit die Waffe anfangs unter ihrer Aufnahme liegt (m); die der Harrier beginnt schon halb im Bild */
const LOW: Record<string, number> = { harrier: 0.26 };
export const PLACE: Record<string, Place> = {
  // große Zielfernrohre etwas tiefer: sie sollen neben dem Fadenkreuz nichts verdecken
  awm: [8.8, 18, 20, 0, 1.5],
  scout: [8.8, 17.4, 19, 0, 1.5],
  m4: [8.8, 15.8, 18.5, 0, 1.5],
  mako: [8.6, 15.8, 23, 0, 1.5],
  wasp: [8.6, 15.4, 21.5, 0, 1.5],
  hornet: [8.6, 15.6, 22.5, 0, 1.5],
  // Lochkimme auf hohem Fuß: tiefer, damit sie neben dem Fadenkreuz bleibt
  bastion: [9.2, 18.2, 21, 0, 1.5],
  falcon: [8.8, 15.8, 19, 0, 1.5],
  knife: [12, 14, 30],
  frag: [8.5, 10.5, 32],
  flash: [8.5, 10.5, 32],
  smoke: [8.5, 10.5, 32],
  fire: [8.5, 10.5, 32],
};

/**
 * Erste-Person-Waffe mit Händen in eigener Szene (wird über die Welt gezeichnet, kein Clipping in Wände).
 * Ziehen, Schuss, Repetieren, Nachladen, Messer, Wurf und Ansehen sind handgemachte Bewegungen (fpanim.ts); obendrauf
 * kommen Laufen/Wippen, Nachschwingen, Rückstoß und Landen sowie Hülsenauswurf und Mündungsfeuer.
 */
/**
 * Bildfüllende Fläche in der größten Tiefe, die nur dort zeichnet, wo schon etwas davor steht: So nimmt sie Waffe und
 * Armen Licht, egal aus welcher Quelle es kommt, und lässt das Bild dahinter in Ruhe.
 */
function shadeQuad() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, toneMapped: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  m.onBeforeCompile = (s) => (s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position = vec4( position.xy, 1.0, 1.0 );'));
  const q = new THREE.Mesh(g, m);
  q.name = 'shade';
  q.frustumCulled = false;
  q.renderOrder = 8;
  q.visible = false;
  return q;
}

const RIM = new THREE.Vector3(-1, 0.4, -0.6);
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Drehpunkt der Waffe in der Hand; trägt `rig` */
  private holder = new THREE.Group();
  private sway = new THREE.Group();
  /** Raum des Armskeletts: Arme, Waffe und Teile bewegen sich hier */
  private rig = new THREE.Group();
  private pivot = new THREE.Vector3();
  private weapon: THREE.Group | null = null;
  private def: WeaponDef | null = null;
  private hands: FpHands | null = null;
  private player: FpPlayer | null = null;
  private parts: (THREE.Object3D | null)[] = [];
  /** Auswurffenster im Raum der Waffe */
  private port = new THREE.Vector3(0.02, 0.05, -0.1);
  /** Zombie: Klauen mit eigenem Armmodell, Schlag wechselt zwischen rechter und linker Hand */
  private readonly zombie: boolean;
  private claws: ZombieArms | null = null;
  private slashSide: Side = 'l';
  private twitchT = 0;
  private disposed = false;
  private muzzleSprite: THREE.Sprite;
  private muzzleSprite2: THREE.Sprite;
  private muzzleLight: THREE.PointLight;
  private flashT = 1;
  /** Trägheit, Sprung, Landung und Stöße der Handgriffe; neigt auch die Kamera ein wenig */
  readonly heft = new Heft();
  /** Regie des laufenden Nachladens */
  private loadAct: { plan: ReloadPlan; keys: Key[]; hits: Hit[] } | null = null;
  /** Schwerpunkt der Waffe (für Wurf und Fang) und Lage des Abzugsfingers */
  private mass = new THREE.Vector3();
  private finger = new THREE.Vector3();
  /** Waffe in der Luft oder am Finger: Höhe (m), Drehung, offene Hand, Drehpunkt */
  private air = { up: 0, turn: 0, open: 0, about: this.mass };
  /** linke Hand hat losgelassen (0…1) */
  private away = 0;
  /** Rückstoß der Waffe in der Hand: zurück, hoch, Mündung hoch, seitlich, verkantet */
  private kick = { back: new Shock(48, 0.6), up: new Shock(48, 0.7), pitch: new Shock(48, 0.55), yaw: new Shock(40, 0.5), roll: new Shock(36, 0.45) };
  /** Gewicht beim Umsehen, Druck im Dauerfeuer, steigender Lauf, Ausweichen vor Wänden */
  private hold = new Hold();
  private readonly smoke: MuzzleSmoke;
  /** Helligkeit des Ortes für den Rauch aus dem Lauf */
  private level = 1;
  private sinceShot = 9;
  private cycled = true;
  private flashSize = 1;
  private stride = new Stride();
  private lastYaw: number | null = null;
  private lastPitch = 0;
  /** Sekunden seit Schlag und Wurf */
  private slash = 9;
  private throwT = 9;
  private stab = false;
  /** Sekunden, seit der Stift gezogen wird */
  private pinT = 0;
  private duck = 0;
  /** zählt Bewegungen, damit dieselbe zweimal hintereinander neu beginnt */
  private serial = 0;
  /** Ziehen: Sekunden seit Beginn, Dauer der Sperre laut Spiellogik */
  private drawT = new SoftClock();
  private drawLock = 0;
  /** Nachladen: Sekunden seit Beginn; läuft nach dem Ende der Sperre noch kurz weiter */
  private loadT = new SoftClock();
  private load = { len: 0, empty: false, n: 1, before: 0 };
  private idleT = 0;
  private casings: Casing[] = [];
  /** Sekunden seit Beginn des Ansehens */
  private inspectT = 99;
  /** welcher Ablauf (sie wechseln sich ab) */
  private inspectN = 1;
  /** Haltung der Waffe beim Ziehen, Nachladen und Ansehen; folgt weich, damit ein Schuss es ohne Sprung abbricht */
  private look = [0, 0, 0, 0, 0, 0];
  private readonly lookV = [0, 0, 0, 0, 0, 0];
  /** Lage der Waffe im Bild laut Einstellungen: rechts, hoch, vor (m) */
  readonly offset = new THREE.Vector3();
  visible = true;

  private readonly hemi: THREE.HemisphereLight;
  private readonly key: THREE.DirectionalLight;
  private readonly keyBase: number;
  private readonly envBase: number;

  /**
   * Licht an der Kameraposition auf Waffe und Arme übertragen: Einstrahlung von oben und unten (aus dem Lichtvolumen),
   * `level` = Helligkeit im Verhältnis zum Freien, `sun` = Anteil direkter Sonne (0 im Schatten).
   */
  setLight(up: THREE.Color, down: THREE.Color, level: number, sun: number) {
    this.level = Math.min(1, 0.16 + 0.5 * level + 0.25 * sun);
    if (this.place) {
      this.key.intensity = this.place.sun.intensity * sun;
      // im Schatten der Häuser braucht die Waffe keinen eigenen Schatten
      this.key.shadow.autoUpdate = sun > 0.02;
      return;
    }
    // Rest kommt aus der (gedämpften) Umgebungsspiegelung
    this.hemi.intensity = 0.68;
    this.hemi.color.copy(up);
    this.hemi.groundColor.copy(down);
    // Spiegelungen bleiben etwas heller als der Raum, sonst wird Metall im Dunkeln zur schwarzen Fläche
    this.scene.environmentIntensity = this.envBase * Math.min(1.15, 0.22 + 0.78 * level);
    this.key.intensity = this.keyBase * (0.12 + 0.88 * sun);
  }

  private readonly shade = shadeQuad();
  /** Raum ohne Licht: Waffe und Arme abdunkeln (1 = unverändert). Mündungsfeuer bleibt hell */
  dim(k: number) {
    this.level = Math.min(this.level, Math.max(0.03, k));
    this.shade.visible = k < 0.995;
    this.shade.material.color.setScalar(k);
  }

  private place: PlaceLight | null = null;
  private readonly rim: THREE.DirectionalLight;

  /**
   * Licht des wirklichen Ortes: dasselbe Lichtvolumen, derselbe Himmel und dieselben Spiegelaufnahmen wie in der Map, die
   * Sonne aus ihrer echten Richtung und ein eigener kleiner Schatten, damit Hände und Waffe sich gegenseitig beschatten.
   * Die Kamera der Waffe steht dafür an der Stelle der Spielkamera (`follow`). Muss vor dem Übersetzen der Shader gesetzt sein.
   */
  setPlace(p: PlaceLight) {
    if (this.place) return;
    this.place = p;
    this.scene.remove(this.hemi);
    this.scene.add(p.gi.share(), this.key.target);
    // Kantenlicht bleibt im Bild, wo es ist, nur schwächer
    this.camera.add(this.rim, this.rim.target);
    this.rim.intensity = this.rimBase = 0.16;
    this.key.color.copy(p.sun.color);
    if (!p.shadow) return;
    const k = this.key,
      c = k.shadow.camera;
    k.castShadow = true;
    k.shadow.mapSize.set(p.shadow, p.shadow);
    c.left = c.bottom = -SHADE;
    c.right = c.top = SHADE;
    c.near = 0.05;
    c.far = 2 + SHADE;
    k.shadow.bias = -0.0006;
    k.shadow.normalBias = 0.0012;
    k.shadow.radius = 2.5;
  }

  /** Waffenkamera an die Stelle der Spielkamera setzen (nur mit `setPlace`) */
  follow(cam: THREE.Camera, scene: THREE.Scene) {
    const p = this.place;
    if (!p) return;
    this.camera.position.copy(cam.position);
    this.camera.quaternion.copy(cam.quaternion);
    this.scene.environment = scene.environment;
    this.scene.environmentIntensity = scene.environmentIntensity;
    this.key.color.copy(p.sun.color);
    this.key.target.position.set(0.05, -0.1, -SHADE * 0.75).applyQuaternion(cam.quaternion).add(cam.position);
    this.key.position.copy(this.key.target.position).addScaledVector(p.dir, 1 + SHADE);
  }

  constructor(fov: number, theme: ThemeDef | null, team: HandsLook | 'zombie') {
    this.camera = new THREE.PerspectiveCamera(verticalFov(fov), 16 / 9, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.smoke = new MuzzleSmoke(this.camera);
    this.sway.add(this.holder);
    this.holder.add(this.rig);
    // Himmel-/Bodenfarbe nur halb übernehmen (sonst färbt der Himmel die Waffe blau)
    const hemiSky = new THREE.Color(theme?.hemiSky ?? 0xcfe0ff).lerp(new THREE.Color(0xe8e4dc), 0.55);
    const hemi = (this.hemi = new THREE.HemisphereLight(hemiSky, theme?.hemiGround ?? 0x554433, (theme?.hemiIntensity ?? 0.9) * 0.55));
    const key = (this.key = new THREE.DirectionalLight(theme?.sunColor ?? 0xffffff, Math.min(2.6, (theme?.sunIntensity ?? 2) * 0.75 + 0.5)));
    this.keyBase = key.intensity;
    key.position.set(0.6, 1, 0.4);
    const rim = (this.rim = new THREE.DirectionalLight(0xe6ebf2, 0.45));
    rim.position.copy(RIM);
    this.scene.add(hemi, key, rim, this.shade);
    this.scene.environmentIntensity = this.envBase = theme?.night ? 0.35 : 0.55;
    this.zombie = team === 'zombie';
    if (team === 'zombie')
      onZombieArmsReady(() => {
        if (this.disposed) return;
        this.claws = new ZombieArms();
        this.camera.add(this.claws.object);
      });
    else
      onFpHandsReady(() => {
        if (this.disposed) return;
        this.hands = new FpHands(team);
        this.hands.wear(this.worn);
        this.rig.add(this.hands.object);
      });
    this.muzzleSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashAtlas(), color: new THREE.Color(0xffe2b8).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.muzzleSprite2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashAtlas(), color: new THREE.Color(0xffb26a).multiplyScalar(1.6), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.muzzleSprite.visible = this.muzzleSprite2.visible = false;
    this.muzzleSprite.renderOrder = this.muzzleSprite2.renderOrder = 10;
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 2.5, 2);
    this.scene.add(this.muzzleLight);
    this.holder.add(this.muzzleSprite, this.muzzleSprite2);
  }

  /** Beide Klauen vor dem Bild; beim Angriff holt eine Hand aus und reißt quer über das Bild */
  private updateZombieArms(dt: number) {
    this.camera.updateMatrixWorld(true);
    this.twitchT += dt;
    const M = this.holder.matrixWorld;
    const T = this.twitchT;
    const hand = (s: Side) => {
      const m = s === 'r' ? 1 : -1;
      const ph = s === 'r' ? 0 : 2.1;
      const at = (h: (typeof ZOMBIE)['idle' | 'raise' | 'strike']) => {
        // Finger zucken unabhängig voneinander
        const c = Array.from({ length: 17 }, (_, i) => {
          if (i > 14) return 0;
          const f = Math.floor(i / 3);
          const w = Math.sin(T * (1.3 + f * 0.37) + f * 1.9 + ph) * 3 + Math.max(0, Math.sin(T * 0.9 + f * 0.5 + ph) - 0.85) * 60;
          return h.curl * (f === 4 ? 0.4 : 1) + w * (f === 4 ? 0.4 : 1);
        });
        return gripToWorld({ p: [h.p[0] * m, h.p[1], h.p[2]], f: [h.f[0] * m, h.f[1], h.f[2]], t: [h.t[0] * m, h.t[1], h.t[2]], c }, s, M);
      };
      const idle = at(ZOMBIE.idle);
      idle.pos.y += Math.sin(T * 1.6 + ph) * 0.004;
      const k = this.slash * 2.2;
      if (k >= 1 || s !== this.slashSide) return idle;
      const e = (a: number, b: number) => smoothstep(k, a, b);
      return mixTargets(mixTargets(mixTargets(idle, at(ZOMBIE.raise), e(0, 0.22)), at(ZOMBIE.strike), e(0.22, 0.5)), idle, e(0.6, 1));
    };
    this.claws!.update(hand('r'), hand('l'), ZOMBIE.arm);
  }

  setFov(f: number) {
    this.camera.fov = verticalFov(f);
    this.camera.updateProjectionMatrix();
  }

  private worn: WearPaint | null = null;
  /** Handschuhe und Ärmel; darf in jedem Bild aufgerufen werden */
  setWear(w: Wear | undefined) {
    const glove = itemOf(w?.glove)?.paint,
      outfit = itemOf(w?.outfit)?.paint;
    if (glove === this.worn?.glove && outfit === this.worn?.outfit) return;
    this.worn = glove || outfit ? { glove, outfit, full: true } : null;
    this.hands?.wear(this.worn);
  }

  /** Skin je Waffe (eigene Auswahl aus den Einstellungen) */
  skinOf: (weaponId: string) => string | undefined = () => undefined;
  private weaponKey = '';

  private setWeapon(def: WeaponDef) {
    const skin = this.skinOf(def.id);
    const key = `${def.id}:${skin ?? ''}`;
    if (key === this.weaponKey) return;
    this.weaponKey = key;
    this.def = def;
    this.weapon?.removeFromParent();
    this.player = null;
    // Zombie-Klauen: keine Waffe in der Hand – die (infizierten) Hände selbst sind die Waffe
    this.weapon = def.id === 'claws' ? new THREE.Group() : buildWeaponModel(def, true, skin);
    this.rig.add(this.weapon);
    this.attach();
    this.slash = this.throwT = this.sinceShot = 9;
    this.inspectT = 99;
    this.cycled = true;
    this.loadAct = null;
    this.heft.clear();
    this.hold.clear();
    this.air.up = this.air.turn = this.air.open = this.away = 0;
    this.loadT.stop();
    this.drawT.stop();
    for (const k of Object.values(this.kick)) k.v = k.vel = 0;
  }

  /** Bewegungen übernehmen, sobald das Modell geladen ist */
  private attach() {
    const def = this.def!, w = this.weapon!, d = fpData(def.id);
    if (!d || !w.userData.glb) return;
    const M = d.meta;
    this.player = new FpPlayer(d);
    this.parts = M.parts.map((n) => w.getObjectByName(n) ?? null);
    w.scale.setScalar(M.len / (w.userData.length as number));
    const R = this.rig, place = placeInView(R, def, M);
    this.player.apply([], w, this.parts);
    w.updateWorldMatrix(true, true);
    new THREE.Box3().setFromObject(w).getCenter(this.mass);
    w.worldToLocal(this.mass).multiplyScalar(0.6);
    const trigger = this.parts[M.parts.indexOf('trigger')];
    if (trigger) w.worldToLocal(new THREE.Box3().setFromObject(trigger).getCenter(this.finger));
    // Drehpunkt für Rückstoß und Schwanken: hinter dem Griff
    this.pivot.copy(place).add(new THREE.Vector3(0, 0, 0.12));
    R.position.sub(this.pivot);
    // Auswurffenster: rechts oben am Verschluss
    const part = ['bolt', 'slide', 'carrier'].map((n) => w.getObjectByName(n)).find(Boolean) as THREE.Mesh | undefined;
    if (part) {
      const P = part.geometry.getAttribute('position'), I = part.geometry.index!, b = new THREE.Box3(), v = new THREE.Vector3();
      for (let i = 0; i < I.count; i++) b.expandByPoint(v.fromBufferAttribute(P, I.getX(i)));
      this.port.set(Math.min(0.03, b.max.x + 0.005), (b.min.y + b.max.y) / 2, def.category === 'pistol' ? (b.min.z + b.max.z) / 2 : b.min.z * 0.6 + b.max.z * 0.4);
    }
  }

  /** `shot`: der wievielte Schuss der Salve (0 = erster); ohne Angabe zufällig zur Seite */
  onShot(def: WeaponDef, shot = -1) {
    const cat = def.category;
    if (cat === 'knife' || cat === 'grenade') return;
    // Harter Ruck nach hinten, der schon im nächsten Bild zu sehen ist und vor dem nächsten Schuss abklingt
    const k = kickOf(def),
      K = this.kick;
    K.back.w = K.up.w = K.pitch.w = k.w;
    K.yaw.w = k.w * 0.85;
    K.roll.w = k.w * 0.75;
    const side = () => (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.55);
    K.back.hit(k.back * (0.9 + Math.random() * 0.2));
    K.up.hit(k.up);
    K.pitch.hit(k.pitch * (0.85 + Math.random() * 0.3));
    // seitlich dorthin, wohin das Sprühmuster wandert: so liest man es an der Waffe ab
    const to = shot < 0 ? side() : kickSide(def, shot);
    K.yaw.hit(k.yaw * 1.5 * to);
    K.roll.hit(k.roll * (shot < 0 ? side() : to * 0.6 + side() * 0.4));
    this.hold.shot(def);
    this.smoke.shot(handlingOf(def).smoke);
    this.act();
    this.sinceShot = 0;
    this.cycled = !this.player?.clip('cycle');
    this.flashSize = k.flash;
    this.flashT = 0;
    shuffleFlash(this.muzzleSprite.material);
    shuffleFlash(this.muzzleSprite2.material);
    // Repetierer und Pumpflinte werfen erst beim Durchladen aus
    if (this.cycled) this.ejectCasing(cat === 'shotgun');
  }
  /**
   * Mündung in Weltkoordinaten der Spielkamera, genau dort, wo sie im Bild zu sehen ist (die Waffe hat ein eigenes
   * Sichtfeld). null, wenn keine Waffe zu sehen ist (Zielfernrohr).
   */
  muzzleIn(cam: THREE.PerspectiveCamera, out: THREE.Vector3): THREE.Vector3 | null {
    const mz = this.holder.visible ? this.weapon?.getObjectByName('muzzle') : undefined;
    if (!mz) return null;
    mz.getWorldPosition(out).applyMatrix4(this.camera.matrixWorldInverse);
    const f = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((this.camera.fov * Math.PI) / 360);
    out.x *= f;
    out.y *= f;
    cam.updateMatrixWorld();
    return out.applyMatrix4(cam.matrixWorld);
  }
  /** Schlag mit Messer oder Klauen, abwechselnd von beiden Seiten; `heavy` = Stich von oben */
  onMelee(heavy = false) {
    this.act();
    this.slash = 0;
    this.stab = heavy;
    if (!heavy || this.zombie) this.slashSide = this.slashSide === 'r' ? 'l' : 'r';
    // der ganze Körper geht mit dem Schlag mit
    this.heft.push([0, 0, 0, 0, 0, 0], heavy ? [-0.5, 0.35] : [0, this.slashSide === 'r' ? 0.75 : -0.75]);
  }
  /** Abzug auf leerem Magazin: der Schlagbolzen klackt, die Waffe nickt */
  onDry() {
    this.heft.push([-0.014, 0.004, 0.012, 0, -0.0015, -0.001]);
  }
  onThrow() {
    this.act();
    this.throwT = 0;
    this.heft.push([0, 0, 0, 0, 0, 0], [-0.35, 0.6]);
  }
  /** Eine neue Handlung beginnt: alles andere bricht ab (der Übergang bleibt weich) */
  private act() {
    this.serial++;
    this.sinceShot = this.slash = this.throwT = 9;
    this.inspectT = 99;
    this.drawT.stop();
    this.loadT.stop();
  }
  inspect() {
    if (!this.inspecting) {
      this.inspectT = 0;
      this.inspectN++;
      this.serial++;
    }
  }
  /** Beim Ansehen wandert ein Glanzlicht über Waffe und Lack, danach steht das Kantenlicht wieder an seinem Platz */
  private sheen(dt: number) {
    const on = this.inspecting ? 1 : 0;
    this.gleam += (on - this.gleam) * (1 - Math.exp(-dt * (on ? 5 : 9)));
    if (this.gleam < 0.004 && !on) {
      if (this.gleam) this.rim.position.copy(RIM), (this.rim.intensity = this.rimBase), (this.gleam = 0);
      return;
    }
    const a = this.inspectT * 1.25 - 1.1,
      k = this.gleam;
    this.rim.position.set(THREE.MathUtils.lerp(RIM.x, Math.sin(a) * 1.5, k), THREE.MathUtils.lerp(RIM.y, 0.95 + 0.25 * Math.cos(a * 0.7), k), THREE.MathUtils.lerp(RIM.z, 0.75, k));
    this.rim.intensity = this.rimBase + k * 1.15;
  }
  private gleam = 0;
  private rimBase = 0.45;
  private get lookPlan() {
    return this.def && this.player ? lookOf(this.player.d, this.def, this.inspectN) : null;
  }
  private get inspecting() {
    return this.inspectT < (this.lookPlan?.len ?? 0);
  }
  /** Die Waffe wird gerade angesehen: Zeit seit Beginn, Dauer und die Handgriffe, die man dabei hört */
  get looking() {
    const L = this.inspectT < 90 ? this.lookPlan : null;
    return L && this.inspectT < L.len && this.def ? { id: this.def.id, t: this.inspectT, len: L.len, sounds: L.sounds, serial: this.serial } : null;
  }

  /** freies Teil aus dem Vorrat (höchstens 14 gleichzeitig) */
  private casing(geo: THREE.BufferGeometry, mat: THREE.Material): Casing {
    let c = this.casings.find((x) => x.life <= 0);
    if (!c) {
      if (this.casings.length >= 14) c = this.casings[0];
      else {
        c = { mesh: new THREE.Mesh(geo, mat), vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
        this.camera.add(c.mesh);
        this.casings.push(c);
      }
    }
    c.mesh.geometry = geo;
    c.mesh.material = mat;
    c.mesh.scale.setScalar(1);
    c.mesh.visible = true;
    return c;
  }

  /** Hülse aus dem Auswurffenster – im Kameraraum, fliegt nach rechts oben weg. */
  private ejectCasing(shotgun: boolean) {
    if (!this.weapon || !this.def) return;
    const c = this.casing(shotgun ? shell.geo() : casingGeo(), shotgun ? shell.mat : brass);
    if (shotgun) c.mesh.scale.setScalar(shell.len);
    const inst = this.weapon.children[0] ?? this.weapon;
    inst.updateWorldMatrix(true, false);
    this.camera.updateMatrixWorld();
    c.mesh.position.copy(this.port).applyMatrix4(inst.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
    c.mesh.rotation.set(Math.random() * 3, 0, Math.PI / 2);
    c.vel.set(1.1 + Math.random() * 0.5, 0.9 + Math.random() * 0.4, 0.25 + Math.random() * 0.2);
    c.spin.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, 20 + Math.random() * 15);
    c.life = 0.7;
  }

  /** Welche Bewegung läuft gerade, und bei welchem Bild steht sie? */
  private pick(dt: number, def: WeaponDef, gun: GunState): Frame {
    const P = this.player!, m = P.d.meta, mag = activeHeld(gun)?.mag ?? 0;
    // `serial`: dieselbe Bewegung zweimal hintereinander beginnt neu (weich aus der gezeigten Haltung)
    const own = (f: Frame): Frame => ({ ...f, key: f.key + this.serial });
    const play = (c: Clip, t: number, len: number, fade: number) => own(clipFrame(m, c, t, len, fade));
    const load = def.magSize > 0 ? reloadFrame(P.d, def, this.loadT.t, this.load.empty, this.load.n) : null;
    if (load) return own(load);
    if (P.clip('draw')) {
      const len = drawLength(m, def.drawTime);
      if (this.drawT.t < len) return play('draw', this.drawT.t, len, 0);
    }
    if (def.category === 'knife') {
      const c: Clip = this.stab ? 'stab' : this.slashSide === 'r' ? 'slash' : 'slash2', k = this.stab ? 1 : SLASH;
      // Stich: das Messer dreht sich am Ende in einem einzigen Bild zurück in den Vorwärtsgriff → dort langsamer
      const turn = 0.8 * P.length(c), t = this.slash * k, x = this.stab && t > turn ? turn + (t - turn) / 2.4 : t;
      if (x < P.length(c)) return play(c, x, P.length(c), 0.05);
    }
    if (def.category === 'grenade' && P.clip('throw')) {
      if (this.throwT < P.length('throw')) return play('throw', this.throwT, P.length('throw'), 0.06);
      // Stift ziehen, ausholen und so bleiben, bis losgelassen wird
      this.pinT = gun.pin ? this.pinT + dt : 0;
      if (gun.pin) return play('hold', this.pinT, P.length('hold'), 0.1);
    }
    const shot = this.sinceShot < 9 && P.clip('fire') ? shotFrame(P.d, this.sinceShot, def.fireInterval, mag === 0) : null;
    if (shot) {
      if (!this.cycled && shot.key === 'cycle' && shot.frame > P.clip('cycle')![0] * 0.58 + P.clip('cycle')![1] * 0.42) {
        this.cycled = true;
        this.ejectCasing(def.category === 'shotgun');
      }
      return own(shot);
    }
    // Verschluss bleibt nach dem letzten Schuss offen
    const last = P.clip('fireLast');
    if (mag === 0 && last) return stillFrame('open', last[1], 0.1);
    // Ansehen: Hände prüfen Magazin und Verschluss
    const handle = this.inspecting ? lookFrame(P.d, this.lookPlan!, this.inspectT) : null;
    if (handle) return own(handle);
    this.idleT += dt;
    // Ruhe: leises Atmen der Hände, langsam hin und her
    const A = P.clip('ambient');
    if (A && this.stride.go < 0.1) {
      const len = P.length('ambient'), x = 0.5 - 0.5 * Math.cos((this.idleT / (len * 5)) * Math.PI);
      return { key: 'idle', frame: A[0] + (A[1] - A[0]) * 0.5 * x, fade: 0.25, range: A, rate: 0 };
    }
    return stillFrame('still', P.clip('idle')![0], 0.25);
  }

  update(dt: number, t: number, gun: GunState, s: { speed: number; onGround: boolean; yaw: number; pitch: number; duck: number; scoped: boolean; bob: boolean; /** Waffe beim Rennen gesenkt tragen */ carry?: boolean; /** Tempo nach rechts, nach vorn, nach oben (m/s) */ side?: number; fwd?: number; vy?: number; /** Weg seit dem letzten Schrittgeräusch, 0…1 */ step?: number; /** Sekunden seit dem letzten Tick von `gun` */ ahead?: number; /** Rückstoß, den die Kamera nicht zeigt: nach rechts, nach oben (Grad) */ hiddenYaw?: number; hiddenPitch?: number; /** Abstand zur Wand vor dem Auge (m) */ wall?: number }) {
    const ahead = s.ahead ?? 0;
    const lock = gun.drawEnd - gun.time - ahead;
    // Der geworfene Typ ist schon aus dem Inventar, sein Wurf läuft aber noch zu Ende
    const throwing = !!this.def && this.def.category === 'grenade' && this.throwT < (this.player?.length('throw') ?? 0) && gun.active === 4 && lock <= 0;
    const def: WeaponDef | null = throwing ? this.def : (activeWeapon(gun) ?? null);
    if (def && !throwing) this.setWeapon(def);
    if (def && !this.player && !this.zombie) this.attach();
    this.holder.visible = this.visible && !s.scoped && !!def && (this.zombie || !!this.player);
    this.sinceShot += dt;
    this.slash += dt;
    this.throwT += dt;
    this.inspectT += dt;
    // Ziehen: beginnt, sobald die Sperre länger ist als der Rest des laufenden Ziehens
    if (def && lock > 0.02 && lock > this.drawLock - this.drawT.t + 0.12) {
      this.act();
      this.drawT.t = 0;
      this.drawLock = lock;
      if (def && !this.zombie) this.look = drawView(def, 0);
    } else if (this.drawT.t < this.drawLock) this.drawT.follow(dt, this.drawLock - lock);
    else this.drawT.run(dt);
    // Nachladen
    const L = this.load;
    L.before = this.loadT.t;
    if (gun.reloadEnd > 0 && def && canReload(def)) {
      const len = reloadSeconds(def, gun.loadEmpty, gun.loads),
        fast = 1 / (gun.mod?.reload ?? 1); // Verbesserung „schneller nachladen“: dieselbe Bewegung, nur zügiger
      if (this.loadT.follow(dt * fast, len - (gun.reloadEnd - gun.time - ahead) * fast)) {
        const t = this.loadT.t;
        this.act();
        L.before = this.loadT.t = t;
      }
      L.len = len;
      L.empty = gun.loadEmpty;
      L.n = gun.loads;
    } else if (this.loadT.t < L.len - 0.1) this.loadT.stop();
    else this.loadT.run(dt);
    const now = this.loadT.t, loading = now < L.len;
    if (this.player && def) this.player.update(dt, this.pick(dt, def, gun));
    if (!def || !loading) this.loadAct = null;
    else if (!this.loadAct || now < L.before) {
      const plan = reloadPlan(def, L.empty, L.n);
      this.loadAct = { plan, keys: reloadKeys(def, plan, L.len), hits: reloadHits(def, plan) };
    }
    const ev = this.loadAct?.plan ?? null;
    // Magazin raus und rein, Verschluss: Jeder Handgriff gibt der Waffe einen Stoß
    for (const [x, kind, f] of this.loadAct?.hits ?? []) if (L.before < x && now >= x) this.heft.hit(kind, f);
    // (Tempo und Ducken ändern sich nur je Tick, deshalb weich nachgeführt)
    this.duck += (s.duck - this.duck) * (1 - Math.exp(-dt * 22));
    const own = def?.category === 'knife' || def?.category === 'grenade';
    const busy = this.sinceShot < 0.6 || loading || this.drawT.t < this.drawLock || this.slash < 0.7 || this.throwT < 0.9 || this.pinT > 0;
    const run = this.stride.update(dt, { ...s, ready: busy || this.inspecting, now: this.sinceShot < 0.1, light: own || this.zombie, carry: s.carry !== false && def && !this.zombie ? carryOf(def) : null });
    const drawing = this.drawT.t < this.drawLock * 1.15;
    const heft = this.heft.step(dt, { side: s.side ?? 0, fwd: s.fwd ?? 0, vy: s.vy ?? 0, onGround: s.onGround, duck: this.duck }, t, busy ? 0.4 : 1 - 0.6 * Math.min(1, this.stride.go));
    if (!s.bob) this.heft.cam.pitch = this.heft.cam.roll = 0;
    // Umsehen: Tempo statt Weg je Bild, sonst schwankte die Waffe bei 144 Bildern je Sekunde weniger als bei 60
    let dyaw = s.yaw - (this.lastYaw ?? s.yaw);
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const dpitch = this.lastYaw === null ? 0 : s.pitch - this.lastPitch;
    this.lastYaw = s.yaw;
    this.lastPitch = s.pitch;
    const step = Math.max(dt, 1e-4),
      own6 = def ? this.hold.step(dt, def, { yaw: dyaw / step, pitch: dpitch / step, hiddenYaw: s.hiddenYaw ?? 0, hiddenPitch: s.hiddenPitch ?? 0, wall: s.wall ?? 9, busy: busy || this.inspecting }) : [0, 0, 0, 0, 0, 0];
    const K = this.kick;
    for (const s of [K.back, K.up, K.pitch, K.yaw, K.roll]) s.step(dt);
    const pos = this.zombie ? new THREE.Vector3() : this.pivot.clone().add(this.offset);
    pos.x += own6[3];
    pos.y += own6[4] - this.duck * 0.012 + K.up.v;
    pos.z += own6[5] + K.back.v;
    let rx = K.pitch.v + own6[0],
      ry = K.yaw.v + own6[1],
      rz = K.roll.v + own6[2];
    // Ziehen: von unten ins Bild, nie schon im ersten Bild sichtbar
    const rise = def?.category === 'grenade' ? 0 : Math.max(0, 1 - this.drawT.t / 0.16);
    pos.y -= (LOW[def?.id ?? ''] ?? 0.12) * rise * rise;
    if (this.zombie) {
      rx += run[0] + heft[0];
      ry += run[1] + heft[1];
      rz += run[2] + heft[2];
      pos.x += run[3] + heft[3];
      pos.y += run[4] + heft[4];
      pos.z += run[5] + heft[5];
    }
    if (this.zombie && this.slash < 0.45) {
      const k = Math.sin((this.slash / 0.45) * Math.PI) * 0.08;
      ry += k * 1.1;
      rx -= k * 0.4;
      pos.x -= k * 0.12;
      pos.z -= k * 0.08;
    }
    this.holder.position.copy(pos);
    this.holder.rotation.set(rx, ry, rz);
    if (this.zombie) {
      if (this.claws) {
        this.claws.object.visible = this.holder.visible;
        if (this.holder.visible) this.updateZombieArms(dt);
      }
    } else if (this.player && this.weapon) {
      if (this.hands) {
        this.player.apply(this.hands.bones, this.weapon, this.parts);
        // Laufen, Nachladen und Ansehen: Hände und Waffe drehen sich um den Griff, die Schultern bleiben und die Ellbogen geben nach
        const L = def && this.inspecting ? this.lookPlan : null,
          act = this.loadAct;
        const want = def && drawing ? drawView(def, this.drawT.t / (this.drawLock * 1.15)) : act ? track(act.keys, now) : L ? track(L.view, this.inspectT) : null;
        const k = 1 - Math.exp(-dt * (drawing || act ? 34 : 20));
        for (let i = 0; i < 6; i++) {
          const from = this.look[i];
          if (want) this.look[i] += (want[i] - from) * k;
          else {
            // zurück in die Hand wie an einer gedämpften Feder: sofort unterwegs, aber ohne Ruck im ersten Bild
            const w = 36,
              e = Math.exp(-w * dt),
              c = this.lookV[i] + w * from;
            this.look[i] = (from + c * dt) * e;
          }
          this.lookV[i] = (this.look[i] - from) / Math.max(dt, 1e-4);
        }
        const toss = L?.toss.map((x) => tossAt(x, this.inspectT)).find(Boolean) ?? null;
        for (let i = 0; i < 6; i++) _add[i] = run[i] + heft[i];
        if (toss) _add[4] += toss.dip;
        const M = motionMatrix(_m2, _add).multiply(motionMatrix(_m1, this.stride.pose)).multiply(motionMatrix(_m1, this.look));
        this.rig.updateMatrix();
        const inv = _m1.copy(this.rig.matrix).invert();
        const T = M.premultiply(inv).multiply(this.rig.matrix),
          drop = act || drawing ? 0 : armDrop(def?.category, this.look);
        // linke Hand lässt los, solange die Waffe wirbelt
        const go = L?.free ? smoothstep(this.inspectT, L.free[0], L.free[0] + 0.25) * (1 - smoothstep(this.inspectT, L.free[1] - 0.3, L.free[1])) : 0;
        this.away += (go - this.away) * (1 - Math.exp(-dt * 20));
        const apart = !own && this.away > 1e-3;
        turnHands(this.hands.bones, this.weapon, T, own || apart ? 'r' : 'both', drop);
        if (apart) turnHands(this.hands.bones, null, T.premultiply(_m1.makeTranslation(4 * this.away, -17 * this.away, -3 * this.away)), 'l', drop);
        // Messer beim Ziehen aus der Drehung in die Hand
        const flip = def?.category === 'knife' && drawing ? Math.max(0, 1 - this.drawT.t / 0.3) : 0;
        const A = this.air;
        if (toss) (A.up = toss.up), (A.turn = toss.turn), (A.open = toss.open * (toss.finger ? 0.45 : 1)), (A.about = toss.finger ? this.finger : this.mass);
        else if (flip > 0) (A.up = 0), (A.turn = -Math.PI * 2 * flip * flip), (A.open = 0.75 * flip), (A.about = this.mass);
        else {
          // mitten im Wirbeln abgebrochen (Schuss): schnell auf dem kürzesten Weg zurück in die Hand
          const f = Math.exp(-dt * 38);
          A.turn = (A.turn - Math.round(A.turn / (Math.PI * 2)) * Math.PI * 2) * f;
          A.up *= f;
          A.open *= f;
        }
        if (Math.abs(A.turn) + A.up + A.open > 1e-3) this.fly(A.up, A.turn, A.open, A.about);
        if (own) turnHands(this.hands.bones, null, motionMatrix(M, this.stride.left).premultiply(inv).multiply(this.rig.matrix), 'l');
      }
      // Granate verlässt die Hand kurz nach dem Loslassen
      this.weapon.visible = this.throwT < RELEASE || this.throwT >= 9 || def?.category !== 'grenade';
      // leeres Magazin: keine Patrone obenauf, bis das neue da ist
      const top = this.parts[this.player.d.meta.parts.indexOf('bullet')];
      const mag = activeHeld(gun)?.mag ?? 0, fresh = !!ev && now > ((ev.out ?? 0) + ev.in[0]) / 2;
      if (top) top.visible = mag > 0 || fresh;
      // Gurt: die letzten Schuss sieht man weniger werden, vom Kasten her zuerst
      if (def?.category === 'lmg') for (let i = 0; i < BELT; i++) this.weapon.getObjectByName(`bullet${i}`)!.visible = fresh || mag > BELT - 1 - i;
    }
    this.sheen(dt);
    this.camera.updateMatrixWorld(true);
    // Mündungsfeuer
    const mz = this.weapon?.getObjectByName('muzzle');
    this.smoke.step(dt, mz && this.holder.visible ? this.camera.worldToLocal(mz.getWorldPosition(_v)) : null, this.level, dyaw, dpitch);
    if (this.flashT < 1 && mz && this.holder.visible) {
      this.flashT += dt / 0.042;
      const big = this.flashSize;
      const k = flashLevel(this.flashT);
      this.holder.worldToLocal(mz.getWorldPosition(this.muzzleSprite.position));
      this.muzzleSprite.scale.setScalar(0.24 * big * (0.75 + k * 0.35));
      this.muzzleSprite2.position.copy(this.muzzleSprite.position).add(new THREE.Vector3(0, 0, -0.07 * big));
      this.muzzleSprite2.scale.setScalar(0.17 * big);
      this.muzzleSprite.material.opacity = Math.min(1, k * 1.6);
      this.muzzleSprite2.material.opacity = k * 0.7;
      this.muzzleSprite.visible = this.muzzleSprite2.visible = true;
      // sitzt vor der Mündung: ein warmer Schimmer auf Lauf und Hand, keine überstrahlten Arme
      this.muzzleLight.intensity = 0.32 * k * big;
      this.muzzleLight.position.copy(this.muzzleSprite.position).setZ(this.muzzleSprite.position.z - 0.04);
      this.holder.localToWorld(this.muzzleLight.position);
    } else {
      this.muzzleSprite.visible = this.muzzleSprite2.visible = false;
      this.muzzleLight.intensity = 0;
    }
    // Hülsen
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.vel.y -= 9.8 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      c.mesh.visible = c.life > 0 && this.holder.visible;
    }
  }

  /** Waffe löst sich aus der rechten Hand: steigt `up` Meter, dreht sich um ihren Schwerpunkt; die Finger öffnen sich */
  private fly(up: number, turn: number, open: number, about: THREE.Vector3) {
    const w = this.weapon!,
      B = this.hands!.bones,
      d = fpData('frag');
    const c = _v.copy(about).multiply(w.scale).applyQuaternion(w.quaternion).add(w.position);
    // das Messer liegt quer im Bild: es überschlägt sich in der Bildebene
    _q.setFromAxisAngle(this.def!.category === 'knife' ? _z : _x, turn);
    w.position.sub(c).applyQuaternion(_q).add(c);
    w.position.y += up / this.rig.scale.y;
    w.quaternion.premultiply(_q);
    const T = d?.meta.clips.throw;
    if (!T || open <= 0) return;
    // offene Hand: letztes Bild des Wurfs
    if (!openHand) samplePose(d, T[0] + (T[1] - T[0]) * 0.5, (openHand = new Float32Array(d.meta.stride)));
    for (let i = ARM_JOINTS.length / 2 + 4; i < ARM_JOINTS.length; i++) if (B[i]) B[i].quaternion.slerp(_q.fromArray(openHand, i * 4), open);
  }

  dispose() {
    this.disposed = true;
    this.claws?.dispose();
  }
}

/** Tempo der Messerschläge gegenüber der Aufnahme */
const SLASH = 1.35;
/** Granate fliegt so lange nach dem Loslassen aus der Hand (s) */
const RELEASE = 0.08;

let vmEnv: THREE.Texture | null = null;
/**
 * Studio-Umgebung für die Waffe in der Hand: dunkler Raum mit Lichtwannen von oben, seitlich und einer schmalen Kante
 * von hinten. Lack und Metall bekommen dadurch klare Glanzkanten; mit gleichmäßig hellem Himmel sähe alles nach Plastik aus.
 * Einmal erzeugt, für alle Ansichten geteilt.
 */
export function viewmodelEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (vmEnv) return vmEnv;
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  const add = (color: number, level: number, size: [number, number, number], at: [number, number, number], side: THREE.Side = THREE.FrontSide) => {
    const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(level), side }));
    m.scale.set(...size);
    m.position.set(...at);
    room.add(m);
  };
  add(0x8a8d92, 0.32, [20, 12, 20], [0, 0, 0], THREE.BackSide);
  add(0x5c5a57, 0.3, [20, 0.1, 20], [0, -5.8, 0]);
  add(0xfff4e6, 9, [5, 0.1, 9], [1.5, 5.6, -1]);
  add(0xf2f6ff, 6, [0.1, 3.4, 6], [-9.6, 2.4, -2]);
  add(0xfff1e0, 5, [0.1, 2.6, 4], [9.6, 1.6, 1]);
  add(0xffffff, 5, [7, 0.7, 0.1], [0, 3.8, -9.6]);
  add(0xeaf0ff, 3, [6, 2, 0.1], [0, 3, 9.6]);
  const pm = new THREE.PMREMGenerator(renderer);
  vmEnv = pm.fromScene(room, 0.02).texture;
  room.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
  box.dispose();
  pm.dispose();
  return vmEnv;
}
