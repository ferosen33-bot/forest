// Herzstück: baut Solara Bay und alle Systeme auf und führt die Spielschleife aus.
// Zu Fuß: laufen, kämpfen, Jobs. Im Auto: fahren, driften, Taxi. Dazu Verkehr, Passanten,
// Polizei mit Fahndungssternen, Tag-Nacht-Wechsel, Handy und Charakter-Editor.
import * as THREE from 'three';
import { BALANCE, QUALITY, QUALITY_ORDER, type QualityLevel } from '../config';
import { Character, separate } from '../entities/Character';
import type { Outfit } from '../entities/CharacterModel';
import { collideVehicles, setHeadlights, SPECS, Vehicle, type VehicleKind } from '../entities/Vehicle';
import type { GameContext } from '../game/Context';
import { Crew } from '../game/Crew';
import { civilianOutfit } from '../game/Factions';
import { Jobs } from '../game/Jobs';
import { Pedestrians } from '../game/Pedestrians';
import { addXp, damageMultiplier, maxHpBonus } from '../game/Progression';
import { clearState, saveState, type GameStateData } from '../game/State';
import { Taxi } from '../game/Taxi';
import { Traffic } from '../game/Traffic';
import { Turf } from '../game/Turf';
import { Police, type Crime } from '../game/Wanted';
import { CharacterCreator, defaultOutfit } from '../ui/CharacterCreator';
import { HUD } from '../ui/HUD';
import { Phone, SHOP, type PhoneHost } from '../ui/Phone';
import { CITY, City } from '../world/City';
import { LightPool } from '../world/LightPool';
import { Palms } from '../world/Palms';
import { Sky } from '../world/Sky';
import { setTextureAnisotropy } from '../world/Textures';
import { TimeOfDay } from '../world/TimeOfDay';
import { Water } from '../world/Water';
import { GameAudio } from './Audio';
import { CameraRig } from './CameraRig';
import { EventBus } from './EventBus';
import { Graphics } from './Graphics';
import { Input } from './Input';

/** Menge an Verkehr/Passanten je Grafikstufe (CPU + Draw Calls) */
const POPULATION: Record<QualityLevel, { cars: number; peds: number }> = {
  low: { cars: 7, peds: 10 },
  medium: { cars: 11, peds: 16 },
  high: { cars: 15, peds: 22 },
  ultra: { cars: 20, peds: 30 },
};

const tmpV = new THREE.Vector3();
const circ = { x: 0, z: 0 };

export class Game implements GameContext {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 700);
  readonly bus = new EventBus();
  readonly graphics: Graphics;
  readonly city: City;
  readonly player: Character;
  readonly crew: Character[] = [];
  readonly rivals: Character[] = [];
  readonly tod: TimeOfDay;
  readonly audio = new GameAudio();

  private sky: Sky;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private water: Water;
  private palms: Palms;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envTimer = 0;
  private lightPool: LightPool | null = null;
  private rig: CameraRig;
  private input: Input;
  private hud: HUD;
  private phone: Phone;
  private creator: CharacterCreator;
  private crewSys: Crew;
  private turf: Turf;
  private jobs: Jobs;
  private traffic: Traffic;
  private peds: Pedestrians;
  private police: Police;
  private taxi: Taxi;

  /** Fahrzeug, in dem der Spieler gerade sitzt */
  private car: Vehicle | null = null;
  /** Eigene Autos, die gerade in der Welt stehen (Index = state.ownedVehicles) */
  private ownedCars = new Map<number, Vehicle>();
  /** vom Spieler stehen gelassene fremde Autos (werden irgendwann aufgeräumt) */
  private abandoned: Vehicle[] = [];
  private waypoint: { x: number; z: number } | null = null;
  private waypointMarker: THREE.Mesh;

  private timer = new THREE.Timer();
  private running = false;
  private paused = false;
  private saveTimer = 0;
  private koTimer = 0;
  private koReason: 'ko' | 'busted' = 'ko';
  private fpsSamples: number[] = [];
  private autoQualityDone = false;
  private fpsEl = document.getElementById('fps')!;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private lastHp = 0;

  constructor(canvas: HTMLCanvasElement, public state: GameStateData, quality: QualityLevel) {
    this.graphics = new Graphics(canvas, this.scene, this.camera);
    this.graphics.settings = QUALITY[quality];
    this.graphics.quality = quality;
    setTextureAnisotropy(Math.min(8, this.graphics.maxAnisotropy));
    const s = QUALITY[quality];

    // --- Atmosphäre: Himmel mit Sonne/Mond/Wolken, Nebel, Licht – alles nach Tageszeit
    this.tod = new TimeOfDay(state.hours);
    this.sky = new Sky(560);
    this.scene.add(this.sky.mesh);
    this.fog = new THREE.FogExp2(this.tod.fog.clone(), 1.6 / s.viewDistance);
    this.scene.fog = this.fog;
    this.pmrem = new THREE.PMREMGenerator(this.graphics.renderer);

    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6a5a48, 0.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 300;
    this.scene.add(this.sun, this.sun.target);

    // --- Stadt, Meer, Palmen
    const texSize = quality === 'low' ? 256 : quality === 'medium' ? 512 : 1024;
    this.city = new City({ textureSize: texSize });
    this.scene.add(this.city.group);
    this.water = new Water(CITY.shore);
    this.scene.add(this.water.mesh);
    this.palms = new Palms(this.city.palmSpots);
    this.scene.add(this.palms.group);

    // --- Spielfigur
    this.player = new Character('crew', state.outfit ?? defaultOutfit(), BALANCE.player.maxHp + maxHpBonus(state.level), null, state.playerName);
    this.player.position.copy(this.city.spawnPoint);
    this.player.heading = Math.PI;
    this.scene.add(this.player.object);
    this.lastHp = this.player.hp;

    // GPS-Ziel: Lichtsäule in Pink
    this.waypointMarker = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 1.4, 60, 24, 1, true).translate(0, 30, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 1.4), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }),
    );
    this.waypointMarker.visible = false;
    this.scene.add(this.waypointMarker);

    // --- Systeme
    const pop = POPULATION[quality];
    this.rig = new CameraRig(this.camera, this.city.buildingBoxes);
    this.input = new Input(canvas);
    this.crewSys = new Crew(this);
    this.turf = new Turf(this);
    this.jobs = new Jobs(this);
    this.traffic = new Traffic(this.scene, this.city, pop.cars, quality === 'low' ? 0.35 : 0.6);
    this.peds = new Pedestrians(this.scene, this.city, pop.peds);
    this.police = new Police(this, this.city, this.traffic.graph);
    this.taxi = new Taxi(this);
    this.hud = new HUD(this.bus, this.camera, this.city);
    this.phone = new Phone(this.phoneHost());
    this.creator = new CharacterCreator(
      (o) => this.player.setOutfit(o),
      (name, o) => this.finishCreator(name, o),
    );
    this.traffic.onHonk = (v) => { if (v.position.distanceTo(this.player.position) < 30) this.audio.horn(); };

    // eigene Autos vor dem HQ
    this.state.ownedVehicles.slice(0, 3).forEach((_, i) => this.spawnOwned(i, this.city.spawnPoint, true));

    this.applyQuality(quality);
    this.applyTimeOfDay(0, true);

    this.bus.on('stateChanged', () => this.save());
    this.bus.on('reward', ({ cash }) => { if (cash > 0) this.audio.cash(); });
    this.bus.on('levelUp', () => this.audio.levelUp());
    this.bus.on('toast', ({ kind }) => { if (kind === 'bad') this.audio.bad(); });
  }

  // ---------------------------------------------------------------- GameContext

  reward(xp: number, cash: number, at?: THREE.Vector3): void {
    const s = this.state;
    s.cash += cash;
    const ups = addXp(s, xp);
    this.bus.emit('reward', { xp, cash, at });
    if (ups > 0) {
      const oldMax = this.player.maxHp;
      this.player.maxHp = BALANCE.player.maxHp + maxHpBonus(s.level);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + (this.player.maxHp - oldMax) + 30);
      this.bus.emit('levelUp', { level: s.level });
      this.bus.emit('toast', { text: `Level ${s.level}! Mehr Schlagkraft und Crew-Plätze`, kind: 'level' });
    }
    this.save();
  }

  save(): void {
    this.state.hours = this.tod.hours;
    saveState(this.state);
  }

  // ---------------------------------------------------------------- Grafik

  applyQuality(level: QualityLevel): void {
    const s = QUALITY[level];
    this.graphics.setQuality(level);
    this.sun.castShadow = s.shadows;
    this.sun.shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.fog.density = 1.6 / s.viewDistance;
    if (this.lightPool) this.scene.remove(this.lightPool.group);
    this.lightPool = new LightPool(this.city.lamps, s.dynamicLights);
    this.scene.add(this.lightPool.group);
    const pop = POPULATION[level];
    this.traffic?.setMaxCars(pop.cars);
    this.peds?.setMax(pop.peds);
  }

  setQuality(level: QualityLevel): void {
    this.state.quality = level;
    this.autoQualityDone = true;
    this.applyQuality(level);
    this.save();
  }

  get quality(): QualityLevel {
    return this.graphics.quality;
  }

  /** Himmel, Sonne, Nebel, Belichtung, Fenster/Laternen und Spiegelungen an die Uhrzeit anpassen */
  private applyTimeOfDay(dt: number, force = false): void {
    const t = this.tod;
    this.sky.update(dt, this.camera.position, t);
    this.fog.color.copy(t.fog);
    this.hemi.color.copy(t.zenith).lerp(tmpColor.set('#ffffff'), 0.45);
    this.hemi.groundColor.copy(t.horizon).multiplyScalar(0.45);
    this.hemi.intensity = t.hemiIntensity;
    this.sun.color.copy(t.lightColor);
    this.sun.intensity = t.lightIntensity;
    this.graphics.renderer.toneMappingExposure = t.exposure * 1.05;
    this.city.setNight(t.night);
    setHeadlights(t.night);
    if (this.lightPool) this.lightPool.strength = t.night;
    this.scene.environmentIntensity = 0.35 + (1 - t.night) * 0.55;

    this.envTimer -= dt;
    if (force || this.envTimer <= 0) {
      this.envTimer = 12;
      const old = this.envRT;
      this.envRT = Sky.createEnvironment(t, this.pmrem);
      this.scene.environment = this.envRT.texture;
      old?.dispose();
    }
  }

  // ---------------------------------------------------------------- Ablauf

  start(): void {
    this.running = true;
    this.audio.start();
    if (!this.state.outfit) {
      this.hud.show(false);
      this.creator.show(null, this.state.playerName);
    } else {
      this.hud.show(true);
      this.welcome();
    }
    this.timer.connect(document);
    const loop = (t: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.timer.update(t);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  private welcome(): void {
    this.bus.emit('toast', { text: `Willkommen in Solara Bay, ${this.state.playerName}.`, kind: 'info' });
    setTimeout(() => this.bus.emit('toast', { text: 'Öffne das Handy (oben rechts) für Karte, Jobs und Garage', kind: 'info' }), 2200);
    if (this.crew.length === 0) setTimeout(() => this.bus.emit('toast', { text: 'Dein Sportwagen steht vor dem HQ – steig ein!', kind: 'info' }), 4600);
  }

  private openCreator(): void {
    this.exitVehicle(true);
    this.hud.show(false);
    this.creator.show(this.state.outfit, this.state.playerName);
  }

  private finishCreator(name: string, o: Outfit): void {
    const first = !this.state.outfit;
    this.state.outfit = o;
    this.state.playerName = name;
    this.player.name = name;
    this.save();
    this.hud.show(true);
    if (first) this.welcome();
    else this.bus.emit('toast', { text: 'Neuer Look gespeichert', kind: 'good' });
  }

  setPaused(p: boolean): void {
    this.paused = p;
  }

  private frame(): void {
    const rawDt = this.timer.getDelta();
    const dt = Math.min(0.05, rawDt);
    this.trackFps(rawDt);
    if (this.paused) {
      this.graphics.render(0);
      return;
    }
    this.input.poll();
    this.tod.update(dt);
    this.applyTimeOfDay(dt);

    const inCreator = this.creator.isOpen;
    if (inCreator) {
      this.player.speed = 0;
      this.player.update(dt, this.city);
      this.input.consumeAction();
    } else if (this.car) this.updateDriving(dt);
    else this.updateOnFoot(dt);

    const pp = this.player.position;
    this.crewSys.update(dt);
    this.turf.update(dt, (c) => {
      const r = BALANCE.rewards.rivalKo;
      this.state.totalKos++;
      this.reward(r.xp, r.cash, c.position);
    });
    this.jobs.update(dt);

    // Verkehr, Passanten, Polizei
    const walkers = this.peds.characters;
    const obstacles = [...walkers, ...this.crew, ...this.police.officers];
    if (!this.player.inVehicle) obstacles.push(this.player);
    const otherCars = [...this.police.cars, ...this.traffic.parked];
    if (this.car) otherCars.push(this.car);
    this.traffic.update(dt, pp, obstacles, otherCars);
    this.peds.update(dt, pp);
    const pol = this.police.update(dt, pp, this.car);
    if (pol === 'busted' && this.player.alive) this.onBusted();
    this.taxi.update(dt, this.car);
    this.vehicleCollisions(dt);
    separate([this.player, ...this.crew, ...this.rivals, ...walkers]);

    // Kamera, Licht und Umgebung folgen dem Spieler
    const look = this.input.consumeLook();
    if (inCreator) this.rig.update(dt, pp, look, { mode: 'showcase', heading: this.player.heading });
    else if (this.car) this.rig.update(dt, this.car.position, look, { mode: 'drive', heading: this.car.heading, speed: this.car.speed });
    else this.rig.update(dt, pp, look, { mode: 'foot', heading: this.player.heading });
    this.sun.position.copy(pp).addScaledVector(this.tod.lightDir, 150);
    this.sun.target.position.copy(pp);
    this.lightPool?.update(pp);
    this.water.update(dt, this.tod, this.fog);
    this.palms.update(dt);
    this.city.update(dt);
    this.updateWaypoint(dt);

    // Ton
    let sirenDist = Infinity;
    for (const c of this.police.cars) if (c.siren) sirenDist = Math.min(sirenDist, c.position.distanceTo(pp));
    this.audio.update({
      driving: !!this.car,
      speed: this.car ? Math.abs(this.car.speed) : 0,
      throttle: this.car ? Math.abs(this.input.move.y) : 0,
      sirenDist,
      beachDist: Math.max(0, CITY.shore - pp.x),
      night: this.tod.night,
    });
    if (this.input.consumeRadio()) this.toggleRadio();

    this.hud.update(dt, {
      state: this.state,
      player: this.player,
      crew: this.crew,
      crewCapacity: this.crewSys.capacity,
      rivals: this.rivals,
      spots: this.turf.spots,
      ownedSpots: this.turf.ownedCount,
      capture: this.turf.activeCapture,
      action: this.car || inCreator ? null : this.currentAction()?.label ?? null,
      objective: inCreator ? '' : this.objective(),
      cameraYaw: this.rig.yaw,
      jobTarget: this.jobs.active?.target ?? null,
      jobGivers: this.jobs.active ? [] : this.jobs.givers.map((g) => g.position),
      hq: this.city.hqRecruitPoint,
      clock: this.tod.clock,
      stars: this.police.level.stars,
      starsBlink: this.police.level.stars > 0 && this.police.level.hidden > 0.5,
      vehicle: this.car ? { kmh: this.car.kmh, label: this.car.spec.label, health: this.car.health, radio: this.audio.radio } : null,
      waypoint: this.taxi.waypoint ?? this.waypoint,
      police: this.police.cars.map((c) => c.position),
      cars: this.traffic.moving.map((c) => c.position),
    });
    this.phone.update(dt);

    this.saveTimer += dt;
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      this.save();
    }
    this.graphics.render(dt);
  }

  // ---------------------------------------------------------------- Zu Fuß

  private updateOnFoot(dt: number): void {
    const P = BALANCE.player;
    const pl = this.player;

    if (!pl.alive) {
      this.koTimer += dt;
      if (this.koTimer > 3.2) this.respawn();
      pl.update(dt, this.city);
      return;
    }

    // Bewegung relativ zur Kamera
    const fwd = this.rig.forward(new THREE.Vector3());
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const m = this.input.move;
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const dir = fwd.multiplyScalar(m.y).add(right.multiplyScalar(m.x));
    const run = this.input.runKey || mag > 0.85;
    const speed = mag < 0.05 ? 0 : run ? P.runSpeed : P.walkSpeed * Math.max(0.4, mag);
    pl.move(dir, speed, dt);

    // Angriff: automatisch das nächste Ziel vor dir (Gangs, Polizei, Passanten)
    if (this.input.attackHeld && pl.canAttack()) {
      let target: Character | null = null;
      let best = (P.attackRange + 0.6) ** 2;
      for (const r of [...this.rivals, ...this.peds.characters]) {
        if (!r.alive || r.inVehicle) continue;
        const d = r.position.distanceToSquared(pl.position);
        if (d < best) { best = d; target = r; }
      }
      const dmg = P.damage * damageMultiplier(this.state.level) * (0.85 + Math.random() * 0.3);
      if (target) {
        const ko = pl.attack(target, dmg, P.attackCooldown);
        this.audio.punch();
        this.rig.addShake(0.12);
        if (target.team === 'civilian') {
          this.crime(ko ? 'ko' : 'assault');
          this.peds.panic(target.position, 22);
        } else if (target.team === 'police') {
          this.crime(ko ? 'koPolice' : 'hitPolice');
          if (ko) { this.state.totalKos++; this.reward(10, 0, target.position); }
        } else this.peds.panic(target.position, 16);
      } else {
        pl.attackCooldown = P.attackCooldown;
        pl.model.punch();
        this.audio.whoosh();
      }
    }

    const action = this.currentAction();
    if (this.input.consumeAction() && action) action.run();
    this.input.consumeHorn();

    // Im HQ heilen
    if (pl.position.distanceTo(this.city.hqRecruitPoint) < 6) pl.heal(dt * 25);
    else pl.heal(dt * 1.5);

    pl.update(dt, this.city);
    if (pl.hp < this.lastHp) this.rig.addShake(0.2);
    this.lastHp = pl.hp;
    if (!pl.alive) this.onPlayerKo();
  }

  private currentAction(): { label: string; run: () => void } | null {
    const p = this.player.position;
    if (!this.player.alive) return null;
    if (p.distanceTo(this.city.hqRecruitPoint) < 3.5) {
      const block = this.crewSys.recruitBlocker();
      return {
        label: block && this.crewSys.size >= this.crewSys.capacity ? 'Crew voll' : `Rekrutieren ${this.crewSys.nextCost} $`,
        run: () => this.crewSys.recruit(),
      };
    }
    const giver = this.jobs.giverInRange(p);
    if (giver) return { label: 'Auftrag annehmen', run: () => this.jobs.accept(giver) };
    const v = this.nearestEnterable();
    if (v) return { label: v.owned ? 'Einsteigen' : v.kind === 'police' ? 'Streife klauen' : 'Auto klauen', run: () => this.enterVehicle(v) };
    return null;
  }

  private nearestEnterable(): Vehicle | null {
    let best: Vehicle | null = null;
    let bd = 3.4 * 3.4;
    const p = this.player.position;
    const cands = [...this.traffic.parked, ...this.traffic.moving];
    for (const u of this.police.units) if (u.deployed) cands.push(u.car);
    for (const v of cands) {
      const d = Math.min(v.position.distanceToSquared(p), v.doorPosition(tmpV).distanceToSquared(p));
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }

  private crime(c: Crime): void {
    this.police.report(c);
  }

  // ---------------------------------------------------------------- Fahrzeuge

  private enterVehicle(v: Vehicle): void {
    const moving = this.traffic.moving.includes(v);
    if (moving) {
      // Fahrer aus dem Auto zerren → flüchtet als Passant
      const d = new Character('civilian', civilianOutfit(Math.floor(Math.random() * 1e9)), 40, null, 'Fahrer');
      v.doorPosition(d.position);
      this.city.collision.resolve(d.position, d.radius);
      this.scene.add(d.object);
      this.peds.adopt(d, this.player.position);
      this.crime('carTheft');
      this.peds.panic(v.position, 18);
    } else if (!v.owned) {
      const police = this.police.units.find((u) => u.car === v);
      if (police) {
        // Streifenwagen klauen: Einheit verliert ihr Auto
        this.police.units.splice(this.police.units.indexOf(police), 1);
        for (const o of police.officers) {
          const i = this.rivals.indexOf(o);
          if (i >= 0) this.rivals.splice(i, 1);
          o.dispose();
        }
        this.crime('carTheft');
        this.crime('hitPolice');
      } else if (Math.random() < 0.45 || this.police.active) {
        this.crime('carTheft');
        this.bus.emit('toast', { text: 'Ein Zeuge hat die Polizei gerufen!', kind: 'bad' });
      }
    }
    this.traffic.release(v);
    this.abandoned = this.abandoned.filter((a) => a !== v);
    v.speed = moving ? v.speed * 0.3 : 0;
    v.playerDriven = true;
    v.siren = false;
    this.car = v;
    this.player.inVehicle = true;
    this.player.object.visible = false;
    for (const c of this.crew) { c.inVehicle = true; c.object.visible = false; }
    this.audio.door();
    this.input.reset();
    if (v.kind === 'taxi' && !this.taxi.active) this.bus.emit('toast', { text: '🚕 Taxi-Dienst gestartet', kind: 'info' });
  }

  /** Aussteigen. `instant` = ohne Prüfung (Festnahme, Editor) */
  private exitVehicle(instant = false): void {
    const v = this.car;
    if (!v) return;
    const pos = v.doorPosition(new THREE.Vector3());
    this.city.collision.resolve(pos, 0.4);
    if (!instant && pos.distanceTo(v.position) > 4) pos.copy(v.position).add(new THREE.Vector3(0, 0, 2.5));
    this.player.position.copy(pos);
    this.player.heading = v.heading + Math.PI / 2;
    this.player.inVehicle = false;
    this.player.object.visible = true;
    this.player.update(0.016, this.city);
    v.playerDriven = false;
    v.braking = false;
    this.traffic.park(v);
    if (!v.owned) {
      this.abandoned.push(v);
      this.cleanupAbandoned();
    }
    this.car = null;
    this.crewSys.regroup(pos);
    for (const c of this.crew) { c.inVehicle = false; c.object.visible = true; }
    this.audio.door();
    this.input.reset();
  }

  private cleanupAbandoned(): void {
    while (this.abandoned.length > 5) {
      const old = this.abandoned.shift()!;
      this.traffic.release(old);
      old.dispose();
    }
  }

  private updateDriving(dt: number): void {
    const v = this.car!;
    const m = this.input.move;
    const impact = v.drive(dt, { throttle: m.y, steer: m.x, handbrake: this.input.handbrake }, this.city);
    v.updateVisual(dt, this.city);
    if (impact > 5) {
      this.audio.crash(Math.min(1, impact / 25));
      this.rig.addShake(Math.min(0.5, impact * 0.02));
      this.peds.panic(v.position, 14);
    }
    if (this.input.consumeHorn()) {
      this.audio.horn();
      this.peds.panic(v.position, 8);
    }
    this.input.attackHeld = false;
    this.player.position.copy(v.position);
    this.player.heading = v.heading;
    if (this.input.consumeAction()) this.exitVehicle();
    if (v.health <= 0) {
      this.bus.emit('toast', { text: 'Motorschaden! Das Auto ist hinüber.', kind: 'bad' });
      this.exitVehicle(true);
    }
  }

  /** Autos untereinander, Autos gegen Figuren (Unfälle, Überfahren) */
  private vehicleCollisions(_dt: number): void {
    const pp = this.player.position;
    const near: Vehicle[] = [];
    const pushNear = (v: Vehicle) => { if (Math.abs(v.position.x - pp.x) < 45 && Math.abs(v.position.z - pp.z) < 45) near.push(v); };
    this.traffic.moving.forEach(pushNear);
    this.traffic.parked.forEach((v) => { if (v.object.visible) pushNear(v); });
    this.police.cars.forEach(pushNear);
    if (this.car && !near.includes(this.car)) near.push(this.car);
    const impact = collideVehicles(near);
    if (this.car && impact > 4) {
      // nur Unfälle in der Nähe des Spielers hörbar machen
      this.audio.crash(Math.min(1, impact / 20));
      this.rig.addShake(Math.min(0.5, impact * 0.025));
    }
    for (const v of this.traffic.parked) if (near.includes(v) && v.velocity.lengthSq() > 0.01) v.collide(this.city);

    // Figuren
    const chars = [...this.peds.characters, ...this.crew, ...this.rivals];
    if (!this.player.inVehicle) chars.push(this.player);
    for (const v of near) {
      const vs = Math.hypot(v.velocity.x, v.velocity.z);
      for (const c of chars) {
        if (c.inVehicle) continue;
        if (Math.abs(c.position.x - v.position.x) > 4 || Math.abs(c.position.z - v.position.z) > 4) continue;
        for (const i of [0, 1] as const) {
          v.circle(i, circ);
          const dx = c.position.x - circ.x, dz = c.position.z - circ.z;
          const min = v.radius + c.radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;
          const d = Math.sqrt(d2);
          c.position.x += (dx / d) * (min - d);
          c.position.z += (dz / d) * (min - d);
          if (vs > 4 && c.alive) {
            c.takeDamage(vs * (c === this.player ? 3.5 : 8), tmpV.set(circ.x, 0, circ.z));
            this.peds.panic(c.position, 20);
            if (v === this.car) {
              this.audio.crash(0.25);
              if (c.team === 'civilian') this.crime('runOver');
              else if (c.team === 'police') this.crime(c.alive ? 'hitPolice' : 'koPolice');
              else if (c.team === 'rival' && !c.alive) { this.state.totalKos++; }
            }
            if (c === this.player && !c.alive) this.onPlayerKo();
          }
          break;
        }
      }
    }
  }

  private freeSpotNear(p: THREE.Vector3): { pos: THREE.Vector3; heading: number } {
    // bevorzugt echte Parkplätze, sonst irgendwo frei neben dem Spieler
    const all = [...this.traffic.parked, ...this.traffic.moving];
    const spots = this.city.parkingSpots
      .map((s) => ({ s, d: s.position.distanceTo(p) }))
      .filter((x) => x.d > 4 && x.d < 30)
      .sort((a, b) => a.d - b.d);
    for (const { s } of spots) {
      if (all.some((v) => v.position.distanceToSquared(s.position) < 16)) continue;
      return { pos: s.position.clone(), heading: s.heading };
    }
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      const q = new THREE.Vector3(p.x + Math.sin(ang) * 5, 0, p.z + Math.cos(ang) * 5);
      const before = q.clone();
      this.city.collision.resolve(q, 1.4);
      if (q.distanceTo(before) < 0.01 && !all.some((v) => v.position.distanceToSquared(q) < 12)) return { pos: q, heading: ang + Math.PI / 2 };
    }
    return { pos: p.clone().add(new THREE.Vector3(3, 0, 0)), heading: 0 };
  }

  private spawnOwned(index: number, near: THREE.Vector3, quiet = false): Vehicle | null {
    const data = this.state.ownedVehicles[index];
    if (!data) return null;
    const existing = this.ownedCars.get(index);
    if (existing) {
      if (existing === this.car) return existing;
      this.traffic.release(existing);
      existing.dispose();
    }
    const v = new Vehicle(data.kind, data.color);
    v.owned = true;
    const spot = this.freeSpotNear(near);
    v.position.copy(spot.pos);
    v.heading = spot.heading;
    v.updateVisual(1, this.city);
    this.scene.add(v.object);
    this.traffic.park(v);
    this.ownedCars.set(index, v);
    if (!quiet) {
      this.setWaypoint({ x: v.position.x, z: v.position.z });
      this.bus.emit('toast', { text: `${SPECS[data.kind].label} steht für dich bereit`, kind: 'good' });
    }
    return v;
  }

  // ---------------------------------------------------------------- GPS & Handy

  private setWaypoint(p: { x: number; z: number } | null, label?: string): void {
    this.waypoint = p;
    if (label) this.bus.emit('toast', { text: label, kind: p ? 'info' : 'bad' });
  }

  private updateWaypoint(dt: number): void {
    const wp = this.taxi.waypoint ?? this.waypoint;
    this.waypointMarker.visible = !!wp;
    if (!wp) return;
    this.waypointMarker.position.set(wp.x, 0, wp.z);
    this.waypointMarker.rotation.y += dt;
    // angekommen?
    if (this.waypoint && !this.taxi.waypoint && Math.hypot(this.player.position.x - this.waypoint.x, this.player.position.z - this.waypoint.z) < 6) {
      this.waypoint = null;
      this.bus.emit('toast', { text: 'Ziel erreicht', kind: 'good' });
    }
  }

  private toggleRadio(): void {
    const on = this.audio.toggleRadio();
    this.bus.emit('toast', { text: on ? '📻 Bay FM 88.4 – Synthwave' : 'Radio aus', kind: 'info' });
  }

  private phoneHost(): PhoneHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    const nearest = (list: THREE.Vector3[]) => {
      let best: THREE.Vector3 | null = null;
      let bd = Infinity;
      for (const p of list) {
        const d = p.distanceToSquared(g.player.position);
        if (d < bd) { bd = d; best = p; }
      }
      return best;
    };
    return {
      get state() { return g.state; },
      city: g.city,
      clock: () => g.tod.clock,
      playerPos: () => g.player.position,
      playerHeading: () => (g.car ? g.car.heading : g.player.heading),
      spots: () => g.turf.spots,
      booths: () => g.jobs.givers.map((x) => x.position),
      crewInfo: () => ({ names: g.crew.map((c) => c.name), capacity: g.crewSys.capacity, nextCost: g.crewSys.nextCost }),
      get waypoint() { return g.taxi.waypoint ?? g.waypoint; },
      setWaypoint: (p, label) => g.setWaypoint(p, label),
      nearestEnemySpot: () => g.turf.nearestEnemySpot(g.player.position)?.position ?? null,
      nearestBooth: () => (g.jobs.active ? null : nearest(g.jobs.givers.map((x) => x.position))),
      nearestTaxi: () => nearest([...g.traffic.parked, ...g.traffic.moving].filter((v) => v.kind === 'taxi').map((v) => v.position)),
      deliverVehicle: (i) => {
        const v = g.spawnOwned(i, g.player.position);
        return v ? 'ok' : 'Fahrzeug nicht gefunden';
      },
      buyVehicle: (kind: VehicleKind, color: string) => {
        const price = SHOP.find((o) => o.kind === kind)?.price ?? Infinity;
        if (g.state.cash < price) {
          g.bus.emit('toast', { text: 'Nicht genug Geld', kind: 'bad' });
          return 'Nicht genug Geld';
        }
        g.state.cash -= price;
        g.state.ownedVehicles.push({ kind, color });
        g.audio.cash();
        g.bus.emit('toast', { text: `${SPECS[kind].label} gekauft! Wird geliefert …`, kind: 'good' });
        g.spawnOwned(g.state.ownedVehicles.length - 1, g.player.position, true);
        g.save();
        return 'ok';
      },
      openCreator: () => g.openCreator(),
      get quality() { return g.quality; },
      setQuality: (q) => g.setQuality(q),
      get muted() { return g.audio.muted; },
      setMuted: (m) => g.audio.setMuted(m),
      get radio() { return g.audio.radio; },
      toggleRadio: () => g.toggleRadio(),
      incomeInfo: () => `Einkommen: ${g.turf.incomePerTick()} $ alle ${BALANCE.turf.incomeInterval} s.`,
      reset: () => { clearState(); g.running = false; location.reload(); },
      click: () => g.audio.click(),
    };
  }

  // ---------------------------------------------------------------- K.O. & Festnahme

  private objective(): string {
    const p = this.player.position;
    const stars = this.police.level.stars;
    if (stars > 0) {
      const hide = this.police.level.hidden;
      return hide > 0.5 ? `🚨 Außer Sicht bleiben … ${Math.max(0, Math.ceil(this.police.level.escapeTime - hide))} s` : '🚨 Hänge die Polizei ab!';
    }
    if (this.taxi.phase === 'pickup') return `🚕 Fahrgast abholen · ${Math.round(this.taxi.waypoint!.distanceTo(p))} m`;
    if (this.taxi.phase === 'ride') return `🚕 Zum Ziel: ${Math.round(this.taxi.target.distanceTo(p))} m · ${Math.max(0, Math.ceil(this.taxi.timer))} s`;
    const job = this.jobs.active;
    if (job) return `📦 Lieferung: ${Math.round(job.target.distanceTo(p))} m · ${Math.max(0, Math.ceil(job.timeLeft))} s`;
    if (this.waypoint) return `📍 GPS: ${Math.round(Math.hypot(this.waypoint.x - p.x, this.waypoint.z - p.z))} m`;
    if (this.crew.length === 0) return '👥 Am HQ-Schild rekrutierst du deine Crew';
    const spot = this.turf.nearestEnemySpot(p);
    if (spot) return `⚑ Revier „${spot.name}“ · ${Math.round(spot.position.distanceTo(p))} m`;
    return '👑 Solara Bay gehört dir!';
  }

  private showKo(title: string, text: string): void {
    document.getElementById('ko-title')!.textContent = title;
    document.getElementById('ko-text')!.textContent = text;
    document.getElementById('ko-screen')!.classList.remove('hidden');
  }

  private onPlayerKo(): void {
    if (this.police.active) { this.onBusted(); return; }
    this.koTimer = 0;
    this.koReason = 'ko';
    this.showKo('K.O.!', 'Deine Crew bringt dich zurück ins HQ …');
    const loss = Math.floor(this.state.cash * (BALANCE.koCashLossPercent / 100));
    this.state.cash -= loss;
    this.jobs.cancel();
    this.taxi.cancel();
    if (loss > 0) this.bus.emit('toast', { text: `Du hast ${loss} $ verloren`, kind: 'bad' });
  }

  private onBusted(): void {
    this.exitVehicle(true);
    if (this.player.alive) this.player.knockOut();
    this.koTimer = 0;
    this.koReason = 'busted';
    const fine = Math.floor(this.state.cash * 0.15) + this.police.level.stars * 50;
    const paid = Math.min(this.state.cash, fine);
    this.state.cash -= paid;
    this.showKo('VERHAFTET', `Kaution: ${paid} $ · Du kommst vor dem Revier frei …`);
    this.jobs.cancel();
    this.taxi.cancel();
    this.audio.bad();
  }

  private respawn(): void {
    document.getElementById('ko-screen')!.classList.add('hidden');
    const at = this.koReason === 'busted' ? this.city.policePoint : this.city.spawnPoint;
    if (this.koReason === 'busted') this.police.clear();
    this.player.position.copy(at);
    this.player.revive(1);
    this.lastHp = this.player.hp;
    this.crewSys.regroup(at);
    this.save();
  }

  /** Misst die Bildrate der ersten Sekunden und senkt bei Bedarf automatisch die Grafikstufe. */
  private trackFps(rawDt: number): void {
    this.fpsAcc += rawDt;
    this.fpsFrames++;
    if (this.fpsAcc > 1) {
      this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} FPS · ${this.graphics.quality}`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    if (this.autoQualityDone || this.state.quality) return;
    this.fpsSamples.push(rawDt);
    if (this.fpsSamples.length < 240) return;
    const recent = this.fpsSamples.slice(60); // Ladeschluckauf am Anfang ignorieren
    const avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const fps = 1 / avg;
    this.fpsSamples = [];
    const idx = QUALITY_ORDER.indexOf(this.graphics.quality);
    if (fps < 28 && idx > 0) {
      const next = QUALITY_ORDER[idx - 1];
      this.applyQuality(next);
      this.bus.emit('toast', { text: `Grafik automatisch auf „${next}“ gesenkt (${Math.round(fps)} FPS)`, kind: 'info' });
    } else {
      this.autoQualityDone = true;
    }
  }
}

const tmpColor = new THREE.Color();
