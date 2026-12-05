// Herzstück: baut Szene und Systeme auf und führt die Spielschleife aus.
import * as THREE from 'three';
import { BALANCE, QUALITY, QUALITY_ORDER, type QualityLevel } from '../config';
import { Character, separate } from '../entities/Character';
import type { GameContext } from '../game/Context';
import { Crew } from '../game/Crew';
import { bossOutfit } from '../game/Factions';
import { Jobs } from '../game/Jobs';
import { addXp, damageMultiplier, maxHpBonus } from '../game/Progression';
import { saveState, type GameStateData } from '../game/State';
import { Turf } from '../game/Turf';
import { HUD } from '../ui/HUD';
import { City } from '../world/City';
import { LightPool } from '../world/LightPool';
import { Rain } from '../world/Rain';
import { Sky, SKY } from '../world/Sky';
import { setTextureAnisotropy } from '../world/Textures';
import { CameraRig } from './CameraRig';
import { EventBus } from './EventBus';
import { Graphics } from './Graphics';
import { Input } from './Input';

export class Game implements GameContext {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
  readonly bus = new EventBus();
  readonly graphics: Graphics;
  readonly city: City;
  readonly player: Character;
  readonly crew: Character[] = [];
  readonly rivals: Character[] = [];

  private sky: Sky;
  private moon: THREE.DirectionalLight;
  private heroLight: THREE.PointLight;
  private lightPool: LightPool | null = null;
  private rain: Rain | null = null;
  private rig: CameraRig;
  private input: Input;
  private hud: HUD;
  private crewSys: Crew;
  private turf: Turf;
  private jobs: Jobs;

  private timer = new THREE.Timer();
  private running = false;
  private paused = false;
  private saveTimer = 0;
  private koTimer = 0;
  private fpsSamples: number[] = [];
  private autoQualityDone = false;
  private fpsEl = document.getElementById('fps')!;
  private fpsAcc = 0;
  private fpsFrames = 0;

  constructor(canvas: HTMLCanvasElement, public state: GameStateData, quality: QualityLevel) {
    this.graphics = new Graphics(canvas, this.scene, this.camera);
    this.graphics.settings = QUALITY[quality];
    this.graphics.quality = quality;
    setTextureAnisotropy(Math.min(8, this.graphics.maxAnisotropy));

    // --- Atmosphäre: Nachthimmel, Nebel, Umgebungslicht (IBL)
    const s = QUALITY[quality];
    this.sky = new Sky(500);
    this.scene.add(this.sky.mesh);
    this.scene.fog = new THREE.FogExp2(SKY.fog, 2 / s.viewDistance);
    this.scene.background = SKY.fog;
    this.scene.environment = Sky.createEnvironment(this.graphics.renderer);
    this.scene.environmentIntensity = 0.55;

    this.scene.add(new THREE.HemisphereLight(0x2a3a66, 0x1a1008, 0.35));
    this.moon = new THREE.DirectionalLight(0x9db4ff, 0.55);
    this.moon.castShadow = true;
    this.moon.shadow.bias = -0.0004;
    this.moon.shadow.normalBias = 0.04;
    const sc = this.moon.shadow.camera;
    sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 220;
    this.scene.add(this.moon, this.moon.target);
    // Weiches Fülllicht am Boss: Figuren bleiben auf dem kleinen Bildschirm gut lesbar
    this.heroLight = new THREE.PointLight(0xffd6a8, 6, 12, 1.5);
    this.scene.add(this.heroLight);

    // --- Stadt
    const texSize = quality === 'low' ? 256 : quality === 'medium' ? 512 : 1024;
    this.city = new City({ textureSize: texSize });
    this.scene.add(this.city.group);

    // --- Boss (du)
    this.player = new Character('crew', bossOutfit(), BALANCE.player.maxHp + maxHpBonus(state.level), '#ffffff', 'Boss');
    this.player.position.copy(this.city.spawnPoint);
    this.player.heading = Math.PI;
    this.scene.add(this.player.object);

    // --- Systeme
    this.rig = new CameraRig(this.camera, this.city.buildingBoxes);
    this.input = new Input(canvas);
    this.crewSys = new Crew(this);
    this.turf = new Turf(this);
    this.jobs = new Jobs(this);
    this.hud = new HUD(this.bus, this.camera, this.city);

    this.applyQuality(quality);
    this.bus.on('stateChanged', () => this.save());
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
    saveState(this.state);
  }

  // ---------------------------------------------------------------- Grafik

  applyQuality(level: QualityLevel): void {
    const s = QUALITY[level];
    this.graphics.setQuality(level);
    this.moon.castShadow = s.shadows;
    this.moon.shadow.mapSize.set(s.shadowMapSize, s.shadowMapSize);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null;
    (this.scene.fog as THREE.FogExp2).density = 2 / s.viewDistance;

    if (this.lightPool) this.scene.remove(this.lightPool.group);
    this.lightPool = new LightPool(this.city.lamps, s.dynamicLights);
    this.scene.add(this.lightPool.group);

    if (this.rain) {
      this.scene.remove(this.rain.mesh);
      this.rain.dispose();
      this.rain = null;
    }
    if (s.rain) {
      this.rain = new Rain(s.rainDrops);
      this.scene.add(this.rain.mesh);
    }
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

  // ---------------------------------------------------------------- Ablauf

  start(): void {
    this.running = true;
    this.hud.show(true);
    this.bus.emit('toast', { text: 'Willkommen in der Stadt, Boss.', kind: 'info' });
    if (this.crew.length === 0) setTimeout(() => this.bus.emit('toast', { text: 'Geh zum goldenen HQ-Schild und rekrutiere deine Crew', kind: 'info' }), 1800);
    this.timer.connect(document);
    const loop = (t: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.timer.update(t);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  setPaused(p: boolean): void {
    this.paused = p;
  }

  stats(): string {
    const s = this.state;
    return [
      `Level: ${s.level}`,
      `Crew: ${this.crew.length} / ${this.crewSys.capacity}`,
      `Reviere: ${this.turf.ownedCount} / ${this.turf.spots.length}`,
      `Einkommen: ${this.turf.incomePerTick()} $ alle ${BALANCE.turf.incomeInterval} s`,
      `Rivalen ausgeschaltet: ${s.totalKos}`,
      `Aufträge erledigt: ${s.jobsDone}`,
    ].join('<br>');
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

    this.updatePlayer(dt);
    this.crewSys.update(dt);
    this.turf.update(dt, (c) => {
      const r = BALANCE.rewards.rivalKo;
      this.state.totalKos++;
      this.reward(r.xp, r.cash, c.position);
    });
    this.jobs.update(dt);
    separate([this.player, ...this.crew, ...this.rivals]);

    // Kamera & Licht folgen dem Boss
    this.rig.update(dt, this.player.position, this.input.consumeLook());
    const p = this.player.position;
    this.moon.position.copy(p).addScaledVector(SKY.moonDir, 100);
    this.moon.target.position.copy(p);
    this.heroLight.position.set(p.x, p.y + 3.2, p.z);
    this.lightPool?.update(p);
    this.rain?.update(dt, this.camera.position);
    this.sky.update(dt, this.camera.position);
    this.city.update(dt);

    this.hud.update(dt, {
      state: this.state,
      player: this.player,
      crew: this.crew,
      crewCapacity: this.crewSys.capacity,
      rivals: this.rivals,
      spots: this.turf.spots,
      ownedSpots: this.turf.ownedCount,
      capture: this.turf.activeCapture,
      action: this.currentAction()?.label ?? null,
      objective: this.objective(),
      cameraYaw: this.rig.yaw,
      jobTarget: this.jobs.active?.target ?? null,
      jobGivers: this.jobs.active ? [] : this.jobs.givers.map((g) => g.position),
      hq: this.city.hqRecruitPoint,
    });

    this.saveTimer += dt;
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      this.save();
    }
    this.graphics.render(dt);
  }

  private updatePlayer(dt: number): void {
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

    // Angriff: automatisch das nächste Ziel vor dem Boss
    if (this.input.attackHeld && pl.canAttack()) {
      let target: Character | null = null;
      let best = (P.attackRange + 0.6) ** 2;
      for (const r of this.rivals) {
        if (!r.alive) continue;
        const d = r.position.distanceToSquared(pl.position);
        if (d < best) { best = d; target = r; }
      }
      const dmg = P.damage * damageMultiplier(this.state.level) * (0.85 + Math.random() * 0.3);
      if (target) {
        pl.attack(target, dmg, P.attackCooldown);
        this.rig.addShake(0.12);
      } else {
        pl.attackCooldown = P.attackCooldown;
        pl.model.punch();
      }
    }

    // Aktion (Rekrutieren, Auftrag ...)
    const action = this.currentAction();
    if (this.input.consumeAction() && action) action.run();

    // Im HQ heilen
    if (pl.position.distanceTo(this.city.hqRecruitPoint) < 6) pl.heal(dt * 25);
    else pl.heal(dt * 1.5);

    const hpBefore = pl.hp;
    pl.update(dt, this.city);
    if (pl.hp < hpBefore) this.rig.addShake(0.2);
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
    return null;
  }

  private objective(): string {
    const job = this.jobs.active;
    const p = this.player.position;
    if (job) return `📦 Lieferung: ${Math.round(job.target.distanceTo(p))} m · ${Math.max(0, Math.ceil(job.timeLeft))} s`;
    if (this.crew.length === 0) return '👥 Geh zum HQ und rekrutiere dein erstes Crew-Mitglied';
    const spot = this.turf.nearestEnemySpot(p);
    if (spot) return `⚑ Revier „${spot.name}“ · ${Math.round(spot.position.distanceTo(p))} m`;
    return '👑 Die ganze Stadt gehört dir!';
  }

  private onPlayerKo(): void {
    this.koTimer = 0;
    document.getElementById('ko-screen')!.classList.remove('hidden');
    const loss = Math.floor(this.state.cash * (BALANCE.koCashLossPercent / 100));
    this.state.cash -= loss;
    this.jobs.cancel();
    if (loss > 0) this.bus.emit('toast', { text: `Du hast ${loss} $ verloren`, kind: 'bad' });
  }

  private respawn(): void {
    document.getElementById('ko-screen')!.classList.add('hidden');
    this.player.position.copy(this.city.spawnPoint);
    this.player.revive(1);
    this.crewSys.regroup(this.city.spawnPoint);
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
      (document.getElementById('menu-quality') as HTMLSelectElement).value = next;
    } else {
      this.autoQualityDone = true;
    }
  }
}

