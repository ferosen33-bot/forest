// Herzstück: baut Solara Bay und alle Systeme auf und führt die Spielschleife aus.
// Zu Fuß: laufen, kämpfen, Jobs. Im Auto: fahren, driften, Taxi. Dazu Verkehr, Passanten,
// Polizei mit Fahndungssternen, Tag-Nacht-Wechsel, Handy und Charakter-Editor.
import * as THREE from 'three';
import { BALANCE, QUALITY, QUALITY_ORDER, type QualityLevel } from '../config';
import { Character, separate, type Ground } from '../entities/Character';
import type { Outfit } from '../entities/CharacterModel';
import { HumanModel } from '../entities/HumanModel';
import { collideVehicles, defaultTune, setHeadlights, SPECS, Vehicle, type VehicleKind, setCarDetail } from '../entities/Vehicle';
import type { GameContext } from '../game/Context';
import { Crew } from '../game/Crew';
import { civilianOutfit } from '../game/Factions';
import { Jobs } from '../game/Jobs';
import { Pedestrians } from '../game/Pedestrians';
import { Hangouts } from '../game/Hangouts';
import { Birds } from '../world/Birds';
import { forced, lightningIn, weatherAt, whash, WEATHER_ICON, WEATHER_NAME, type WeatherKind, type WeatherState } from '../world/Weather';
import { Rain } from '../world/Rain';
import { Fireworks, fireworksOn } from '../world/Fireworks';
import { Particles } from '../world/Particles';
import { Mirror } from '../world/Mirror';
import { COVER } from '../world/Cover';
import { Properties } from '../game/Properties';
import { addXp, damageMultiplier, maxHpBonus } from '../game/Progression';
import { clearState, saveState, type GameStateData } from '../game/State';
import type { Cloud } from '../net/Cloud';
import { Taxi } from '../game/Taxi';
import { Gunplay, type GunHost } from '../game/Gunplay';
import { WORK_DEFS, WORK_IDS, WorkJobs, workLocked, PAY as WORK_PAY, type WorkHost, type WorkId } from '../game/WorkJobs';
import { Traffic } from '../game/Traffic';
import { DIRS } from '../world/RoadGraph';
import type { CollisionWorld } from '../world/Collision';
import { Turf } from '../game/Turf';
import { Desktop, isDesktop } from '../ui/Desktop';
import { sameGang } from '../game/Gang';
import { Police, type Crime } from '../game/Wanted';
import { CharacterCreator, defaultOutfit } from '../ui/CharacterCreator';
import { HUD } from '../ui/HUD';
import { Phone, SHOP, type PhoneBag, type PhoneHost, type PhonePlayer, type PhoneSms, type PhoneStaff } from '../ui/Phone';
import { Inbox } from '../game/Messages';
import { TuningShop, type TuningResult } from '../ui/TuningShop';
import { CITY, City, type PropertyDef } from '../world/City';
import { Interior, type InteriorPointKind } from '../world/Interior';
import { openForm } from '../ui/FormDialog';
import { adminKey, saveAdminKey, answersComplete, JOB_TITLE, MAX_ANSWER, QUESTIONS, type StaffJob } from '../net/Staff';
import { BUILDING_NAME, BUILDING_ROOM, PublicInterior, type BuildingKind } from '../world/PublicInterior';
import { BuildingInterior, GREETING, companyName } from '../world/BuildingInterior';
import { IndoorRaid } from '../game/IndoorRaid';
import type { Crowd } from '../world/Crowd';
import { chatLine } from '../world/Smalltalk';
import type { BuildingDoor } from '../world/Doors';
import { LightPool } from '../world/LightPool';
import { Palms } from '../world/Palms';
import { Sky, SkyPhotos } from '../world/Sky';
import { Smoke } from '../world/Smoke';
import { setTextureAnisotropy } from '../world/Textures';
import { ATMOS, installAtmosphere } from '../world/Atmosphere';
import { TimeOfDay } from '../world/TimeOfDay';
import { Water } from '../world/Water';
import { GameAudio } from './Audio';
import { Benchmark, GpuTimer, showBenchResult, type BenchPhase, type BenchResult } from './Benchmark';
import { CameraRig } from './CameraRig';
import { EventBus } from './EventBus';
import { Graphics } from './Graphics';
import { Input } from './Input';
import { Multiplayer, type MpLocal } from '../net/Multiplayer';
import { MAX_TEXT, phoneNumber, type JobId, roomKey } from '../net/Protocol';
import { JOB_INFO, type RemotePlayer } from '../net/RemotePlayer';
import { adminOutfit, JOB_DEFS, Roleplay, type RpHost } from '../game/Roleplay';
import { Robbery, type RobHost } from '../game/Robbery';
import { affordable, burn, fillCost, FUEL_LOW, GRADE_NAME, gradesFor, litersTo, mixPlus, pricePerLiter, tankOf, type FuelGrade } from '../game/Fuel';
import { NpcDrivers } from '../game/Drivers';
import { Race, formatTime, type RaceHost } from '../game/Race';
import { FENCE_PRICE, ITEMS, ITEM_IDS, MAX_STACK, SHOP_ITEMS, addItem, bailFor, count, itemByIndex, jailTime, takeItem, type ItemId, decodeOffer, encodeOffer, offerPrices } from '../game/Items';
import { EmotePanel } from '../ui/Emotes';
import { Boomboxes } from '../world/Boombox';
import { drunkStage, DRUNK_MAX, SOBER_RATE } from '../game/Drunk';
import type { MenuItem } from '../ui/Chat';
import type { RobSpot, Service } from '../world/City';
import { Chat } from '../ui/Chat';
import { saveServerUrl, normalizeServer, serverUrl } from '../net/Transport';

/** Menge an Verkehr/Passanten je Grafikstufe (CPU + Draw Calls) */
const POPULATION: Record<QualityLevel, { cars: number; peds: number; drivers: number; hang: number }> = {
  low: { cars: 7, peds: 12, drivers: 2, hang: 6 },
  medium: { cars: 11, peds: 20, drivers: 4, hang: 12 },
  high: { cars: 15, peds: 28, drivers: 6, hang: 18 },
  ultra: { cars: 20, peds: 38, drivers: 8, hang: 26 },
};

/** Behandlung in der Klinik */
const TREAT_COST = 120;
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const BOLT_SEGS = 110;
const UMBRELLA_COLORS = ['#20242c', '#b8323a', '#2e5c9a', '#e2c044', '#3a7d5c', '#e8e2d6', '#7a3e8e', '#d9692b'];
const tmpV2d = new THREE.Vector2();
const UP = new THREE.Vector3(0, 1, 0);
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
  /** Leute auf Bänken, an Haltestellen, vor Läden und in Straßencafés */
  private hangouts: Hangouts;
  private birds: Birds;
  // Wetter (für alle gleich), Regen, Blitze, Feuerwerk, Funken
  weather: WeatherState = forced('clear');
  weatherForce: WeatherKind | null = null;
  private lastWeather: WeatherKind | null = null;
  private rain!: Rain;
  private fireworks!: Fireworks;
  private fx = new Particles(700, 0.13);
  /** Wassertropfen (Gischt der Reifen, Spritzer aus Pfützen): normal gemischt, nicht leuchtend */
  private drops = (() => {
    const p = new Particles(500, 0.055);
    const m = p.points.material as THREE.PointsMaterial;
    m.blending = THREE.NormalBlending;
    m.opacity = 0.7;
    return p;
  })();
  private mirror = new Mirror();
  private boltSlot = -1;
  private boltAt = -1;
  private boltDist = 0;
  /** Richtung zum letzten Blitz (für das Blitzlicht mit Schatten) */
  private boltDir = new THREE.Vector3(0, 1, 0);
  private flashK = 0;
  private bolt!: THREE.Mesh;
  private umbrellaT = 0;
  private wDay = 0;
  private wPrevHours = 0;
  /** Zeitlupe (echte Sekunden, die noch übrig sind) */
  private slowmo = 0;
  /** Treffer-Puls fürs Bild (K.o. eines Gegners, eigene Verletzung) */
  private hitFx = 0;
  private fxHp = 0;
  private police: Police;
  /** Polizei, die dem Spieler in Gebäude folgt */
  private raid!: IndoorRaid;
  private taxi: Taxi;
  /** Jobcenter-Touren und Angeln */
  private work!: WorkJobs;
  private gun!: Gunplay;
  private properties: Properties;
  private tuning: TuningShop;
  /** Innenraum der Wohnung, in der man gerade ist */
  private interior: Interior | PublicInterior | BuildingInterior | null = null;
  /** Tür, durch die man den Laden/das Haus betreten hat */
  private visit: BuildingDoor | null = null;
  /** im Revier / Krankenhaus */
  private building: BuildingKind | null = null;
  private home: PropertyDef | null = null;
  private roomLights: THREE.PointLight[] = [];
  private savedRigDist = 7.5;
  /** Admin trägt den Admin-Anzug (nur außerhalb des Dienstes) */
  private adminSkin = (() => { try { return localStorage.getItem('crew-empire-admin-skin') === '1'; } catch { return false; } })();
  private fading = false;
  private tuningLatch = false;
  private tuningStop = 0;
  private showT = 0;
  /** Kino-Intro: Kameraflug über die Stadt beim Start */
  private intro: { t0: number; frames: number; done: () => void; pos: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3; el: HTMLElement; ending: boolean } | null = null;
  private introFocus = new THREE.Vector3();

  /** Fahrzeug, in dem der Spieler gerade sitzt */
  private car: Vehicle | null = null;
  /** Eigene Autos, die gerade in der Welt stehen (Index = state.ownedVehicles) */
  private ownedCars = new Map<number, Vehicle>();
  /** vom Spieler stehen gelassene fremde Autos (werden irgendwann aufgeräumt) */
  private abandoned: Vehicle[] = [];
  /** Einsteigen: so lange ist die Figur noch an der Tür zu sehen */
  private boardTimer = 0;
  // ---- Mehrspieler & Rollenspiel
  readonly mp: Multiplayer;
  readonly chat: Chat;
  readonly rp: Roleplay;
  readonly robbery: Robbery;
  /** echte Fahrer in den nächsten KI-Autos */
  private drivers!: NpcDrivers;
  readonly race: Race;
  private jailSave = 0;
  /** Raum, in dem ich bin ('' = draußen) */
  private roomNow = '';
  /** Einladung/geöffnete Tür: bei wem, welche Wohnung, bis wann */
  private guestOf: { host: string; name: string; key: string; prop: number; until: number } | null = null;
  private hostGone = 0;
  /** meine offenen Verkaufsangebote (an Peer-ID) */
  private offers = new Map<string, { n: number; until: number }>();
  /** bezahlt, warte auf Ware */
  private pendingBuy: { from: string; n: number; until: number } | null = null;
  /** Alkoholpegel */
  private drunk = 0;
  private drunkStageNow = 0;
  private emotes!: EmotePanel;
  private boomboxes!: Boomboxes;
  /** meine aufgestellte Boombox */
  private boombox: THREE.Vector3 | null = null;
  private boomboxRoom = '';
  private knockT = 0;
  /** Handy-Nachrichten dieser Sitzung */
  private inbox = new Inbox();
  private smsSent = 0;
  /** Cloud-Speicher (nur in der Artifact-Version mit Anmeldung) */
  cloud: Cloud | null = null;
  /** Mitfahrer im Auto eines anderen Spielers */
  private riding: RemotePlayer | null = null;
  private dutyCar: Vehicle | null = null;
  private mpUiT = 0;
  private runOverHit = new Map<string, number>();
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
  /** laufende Anpassung: Anteil der Passanten/Leute (1 = voll), sinkt bei dauerhaft niedriger Bildrate */
  private crowdScale = 1;
  private loadAcc = 0;
  private loadFrames = 0;
  private loadLow = 0;
  private loadHigh = 0;
  private fpsFrames = 0;
  private cpuAcc = 0;
  private bench: Benchmark | null = null;
  private gpuTimer!: GpuTimer;
  private lastHp = 0;
  private stepAcc = 0;
  private smoke = new Smoke();

  constructor(canvas: HTMLCanvasElement, public state: GameStateData, quality: QualityLevel) {
    this.graphics = new Graphics(canvas, this.scene, this.camera);
    this.graphics.settings = QUALITY[quality];
    this.graphics.quality = quality;
    this.gpuTimer = new GpuTimer(this.graphics.renderer.getContext() as WebGL2RenderingContext);
    setCarDetail(quality === 'low' ? 1 : 2);
    setTextureAnisotropy(Math.min(8, this.graphics.maxAnisotropy));
    const s = QUALITY[quality];
    installAtmosphere();

    // --- Atmosphäre: Himmel mit Sonne/Mond/Wolken, Nebel, Licht – alles nach Tageszeit
    this.tod = new TimeOfDay(state.hours);
    this.sky = new Sky(560);
    SkyPhotos.init(quality === 'low');
    this.scene.add(this.smoke.points);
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
    this.city = new City({ textureSize: texSize, lite: quality === 'low' });
    this.scene.add(this.city.group);
    this.water = new Water(CITY.shore);
    this.scene.add(this.water.mesh);
    this.palms = new Palms(this.city.palmSpots, 5, quality === 'low');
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
    this.drivers = new NpcDrivers(pop.drivers);
    this.rig = new CameraRig(this.camera, this.city.buildingBoxes);
    this.input = new Input(canvas);
    this.crewSys = new Crew(this);
    this.turf = new Turf(this);
    this.turf.gangHooks = {
      defended: (spot, gang) => [...this.mp.remotes.values()].some((r) => r.sameRoom && !r.state.ko && sameGang(r.state.g, gang)
        && Math.hypot(r.position.x - spot.position.x, r.position.z - spot.position.z) < BALANCE.turf.captureRadius * 1.6),
      claimed: (spot) => this.mp.world('turf', '', spot.id, spot.position),
    };
    this.jobs = new Jobs(this);
    this.traffic = new Traffic(this.scene, this.city, pop.cars, quality === 'low' ? 0.35 : 0.6);
    this.peds = new Pedestrians(this.scene, this.city, pop.peds);
    this.hangouts = new Hangouts(this.scene, this.city, pop.hang, (c, at) => this.peds.adopt(c, at));
    this.birds = new Birds(this.city.hangSpots, (x, z) => this.city.groundHeight(x, z), CITY.shore);
    this.scene.add(this.birds.group);
    this.rain = new Rain(quality === 'low' ? 1400 : 2600, (x, z) => this.city.groundHeight(x, z), (x, z, g) => COVER.landing(x, z, g));
    this.scene.add(this.rain.group);
    this.fireworks = new Fireworks(CITY.shore);
    this.scene.add(this.fireworks.group, this.fx.points, this.drops.points);
    this.mirror.hide = [this.rain.group, this.fx.points, this.drops.points];
    this.fireworks.onLaunch = (at) => this.audio.launch(at.distanceTo(this.camera.position));
    this.fireworks.onBurst = (at, big) => this.audio.firework(at.distanceTo(this.camera.position), big);
    {
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_SEGS * 6 * 3), 3));
      // helles Band (HDR-Farbe → leuchtet im Bloom), immer zur Kamera gedreht
      this.bolt = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.8, 3.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      this.bolt.frustumCulled = false;
      this.bolt.visible = false;
      this.scene.add(this.bolt);
    }
    const wq = new URLSearchParams(location.search).get('weather');
    if (wq && wq in WEATHER_NAME) this.weatherForce = wq as WeatherKind;
    this.peds.onPanic = (at, r) => { this.hangouts.panic(at, r); this.birds.scare(at, r); };
    this.police = new Police(this, this.city, this.traffic.graph);
    this.taxi = new Taxi(this);
    this.work = new WorkJobs(this.workHost());
    this.hud = new HUD(this.bus, this.camera, this.city);
    this.phone = new Phone(this.phoneHost());
    this.creator = new CharacterCreator(
      (o) => this.player.setOutfit(o),
      (name, o) => this.finishCreator(name, o),
    );
    this.properties = new Properties(this, this.city);
    this.tuning = new TuningShop((r) => this.onTuningPaid(r), () => this.hud.show(true), () => this.audio.click());
    this.mp = new Multiplayer(this.scene, this.city);
    this.chat = new Chat((c) => (c.kind === 'race' ? this.race.command(c.start) : this.rp.command(c)), () => this.audio.click());
    if (isDesktop()) this.desktop = new Desktop({
      openMap: () => this.phone.openPhone('map'),
      busy: () => this.chat.isOpen || !document.getElementById('phone')!.classList.contains('hidden') || !document.getElementById('tuning')!.classList.contains('hidden') || !document.getElementById('creator')!.classList.contains('hidden'),
    });
    this.emotes = new EmotePanel((p) => this.rp.command({ kind: 'emote', pose: p }), () => this.rp.pose, () => this.audio.click());
    this.boomboxes = new Boomboxes(this.scene);
    document.getElementById('call-end')!.addEventListener('click', () => { this.audio.click(); this.rp.hangUp(); });
    this.rp = new Roleplay(this.rpHost());
    this.robbery = new Robbery(this.robHost());
    this.race = new Race(this.raceHost());
    this.gun = new Gunplay(this.gunHost());
    // KI-Polizei und bewaffnete Gang-Wachen: Leuchtspur und Knall
    const npcShot = (o: Character, to: THREE.Vector3, hit: boolean) => {
      const from = o.muzzle(new THREE.Vector3());
      this.gun.tracers.shot(from, new THREE.Vector3(to.x + (hit ? 0 : (Math.random() - 0.5) * 2), to.y + 1.1 + (hit ? 0 : Math.random() * 0.6), to.z + (hit ? 0 : (Math.random() - 0.5) * 2)), true);
      this.audio.gunshot('pistol', Math.max(0.2, 1 - o.position.distanceTo(this.player.position) / 80));
      if (hit && to.distanceTo(this.player.position) < 1) this.rig.addShake(0.15);
      this.panicAt(o.position, 30);
    };
    this.police.onShot = npcShot;
    this.turf.onShot = npcShot;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    this.raid = new IndoorRaid({
      scene: this.scene,
      get player() { return g.player; },
      get rivals() { return g.rivals; },
      police: this.police,
      room: () => {
        const it = g.interior;
        if (!it) return null;
        return { key: it, ground: it, collision: it.collision, entry: it.spawn };
      },
      surrendering: () => g.rp.pose === 'handsup' || g.rp.cuffed,
      onDuty: () => g.rp.job === 'police',
      busted: () => g.onBusted(),
      toast: (text, kind) => g.bus.emit('toast', { text, kind }),
      shot: npcShot,
      siren: () => { g.audio.door(); g.roomCrowd()?.alarm(g.interior?.spawn); },
    });
    this.mp.onPm = (from, tx) => {
      const open = this.phone.isOpen && this.phone.viewing('sms', from.id);
      this.inbox.received(from.id, from.name, tx, this.tod.clock, open);
      this.audio.sms();
      if (!open) this.bus.emit('toast', { text: `💬 ${from.name}: ${tx.length > 48 ? tx.slice(0, 47) + '…' : tx}`, kind: 'info' });
      this.phone.refresh('sms');
      this.updateSmsBadge();
    };
    this.rp.onStaffChange = () => {
      this.refreshDress();
      for (const a of ['admin', 'duty', 'home'] as const) this.phone.refresh(a);
    };
    this.rp.onPost = (p) => {
      const tab = this.phone.viewing('birdy') && this.phone.birdyDark === p.dark;
      if (tab) this.rp.feed.read(p.dark);
      else this.bus.emit('toast', { text: `${p.dark ? '🕶️ Dark' : `🐦 ${p.name}`}: ${p.tx.length > 54 ? p.tx.slice(0, 53) + '…' : p.tx}`, kind: 'info' });
      this.audio.sms();
      this.phone.refresh('birdy');
      this.updateSmsBadge();
    };
    this.mp.onWorld = (from, w, s, n, at) => {
      if (from.muted) return;
      this.robbery.heard(from, w, s, n);
      this.race.heard(from, w, s, n, at);
      if (w === 'turf' && from.state.g) {
        const spot = this.turf.spots[n];
        if (spot) this.chat.add('sys', `🏴 „${from.state.g}“ hat das Revier „${spot.name}“ übernommen.`);
      }
    };
    document.getElementById('ko-giveup')!.addEventListener('click', () => { if (this.rp.downed) this.koTimer = 999; });
    // feste Anzahl Raumlichter (Intensität 0 draußen) → keine Shader-Neukompilierung beim Betreten
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffd9b0, 0, 10, 1.6);
      this.roomLights.push(l);
      this.scene.add(l);
    }
    this.traffic.onHonk = (v) => {
      const d = v.position.distanceTo(this.player.position);
      if (d < 40) this.audio.horn(Math.max(0.15, 1 - d / 40) * 0.7);
    };

    // eigene Autos vor dem HQ
    this.state.ownedVehicles.slice(0, 3).forEach((_, i) => this.spawnOwned(i, this.city.spawnPoint, true));

    // Dächer für den Regen: Gebäude, Markisen, Vordächer, Haltestellen, Tankstellen, Sonnenschirme
    for (const b of this.city.buildingBoxes) COVER.addBox(b, false);
    COVER.collect(this.scene);
    this.hangouts.covered = (h) => COVER.covered(h.x, h.y, h.z);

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

  attachCloud(c: Cloud): void {
    if (this.cloud) return;
    this.cloud = c;
    c.onBoard = () => this.phone.refresh('players');
    c.watchBoard();
    c.push(this.state);
  }

  save(): void {
    this.state.hours = this.tod.hours;
    saveState(this.state);
    this.cloud?.push(this.state);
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
    this.applyCrowd();
  }

  /** Menschen und Autos nach Grafikstufe und laufender Last (`crowdScale`) */
  private applyCrowd(): void {
    const pop = POPULATION[this.graphics.quality];
    const k = this.crowdScale;
    this.traffic?.setMaxCars(Math.round(pop.cars * Math.max(0.6, k)));
    this.peds?.setMax(Math.round(pop.peds * k));
    this.hangouts?.setMax(Math.round(pop.hang * k));
    if (this.drivers) this.drivers.max = pop.drivers;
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

  /** Reifenrauch an den Hinterrädern, wenn das Auto rutscht */
  private updateSmoke(dt: number): void {
    const v = this.car;
    if (v && v.slip > 3 && Math.abs(v.speed) > 3) {
      const k = Math.min(1, (v.slip - 3) / 6);
      const s = v.spec;
      const wx = s.width / 2 - 0.1, wz = -(s.length / 2 - s.wheelR - 0.35);
      const ch = Math.cos(v.heading), sh = Math.sin(v.heading);
      for (const x of [-wx, wx]) {
        if (Math.random() > 0.35 + k * 0.6) continue;
        this.smoke.emit(v.position.x + x * ch + wz * sh, 0.25, v.position.z - x * sh + wz * ch, v.velocity.x, v.velocity.z, 0.4 + k);
      }
    }
    // Gischt: auf nasser Straße wirbeln schnelle Autos feinen Sprühnebel hinter den Rädern auf
    const wetK = this.interior ? 0 : this.weather.wet;
    if (wetK > 0.25) {
      const cp = this.camera.position;
      const dl = 0.35 + (1 - this.tod.night) * 0.6;
      const spray = (c: Vehicle) => {
        const sp = Math.abs(c.speed);
        if (sp < 7 || c.position.distanceToSquared(cp) > 70 * 70) return;
        const k = Math.min(1, (sp - 7) / 20) * wetK;
        const s = c.spec;
        const wx = s.width / 2 - 0.15, ch = Math.cos(c.heading), sh = Math.sin(c.heading);
        for (const wz of [-(s.length / 2 - s.wheelR - 0.35), s.length / 2 - s.wheelR - 0.45]) {
          for (const x of [-wx, wx]) {
            const bx = c.position.x + x * ch + wz * sh, bz = c.position.z - x * sh + wz * ch;
            // einzelne Tropfen, die vom Reifen hochgeschleudert werden und zurückfallen
            const nd = Math.random() < k * 1.6 ? 1 + (Math.random() < k ? 1 : 0) : 0;
            for (let d = 0; d < nd; d++) {
              const out = x > 0 ? 1 : -1;
              this.drops.emit(bx, c.position.y + 0.12, bz,
                c.velocity.x * 0.3 + (Math.random() - 0.5) * 1.6 + ch * out * 0.8, 1.2 + Math.random() * 2.4 * k, c.velocity.z * 0.3 + (Math.random() - 0.5) * 1.6 - sh * out * 0.8,
                dl * 0.8, dl * 0.84, dl * 0.9, 0.35 + Math.random() * 0.35, 9.8, 0.4);
            }
            if (Math.random() > k * 0.7) continue;
            this.smoke.emit(bx, c.position.y + 0.15, bz, c.velocity.x * 0.5, c.velocity.z * 0.5, 0.25 + k * 0.6, 0.35);
          }
        }
      };
      if (this.car) spray(this.car);
      for (const c of this.traffic.moving) spray(c);
    }
    this.smoke.setViewport(this.graphics.renderer.domElement.height);
    this.smoke.setLight(Math.max(0.2, 1 - this.tod.night * 0.8));
    this.smoke.update(dt);
  }

  /** Wetter aus der gemeinsamen Uhr: Regen, Nässe, Wolken, Blitz und Donner, Schirme */
  private updateWeather(dt: number): void {
    // online: gemeinsame Uhr (wie die Uhrzeit); offline: eigene Spielzeit, Tage mitgezählt
    if (this.tod.hours < this.wPrevHours - 12) this.wDay++;
    this.wPrevHours = this.tod.hours;
    const at = this.mp.online ? (Date.now() / 1000) * this.tod.speed + 9 : (this.wDay + Math.floor(Date.now() / 86400000)) * 24 + this.tod.hours;
    const w = this.intro ? forced('clear') : this.weatherForce ? forced(this.weatherForce) : weatherAt(at);
    this.weather = w;
    if (this.lastWeather && w.kind !== this.lastWeather && !this.intro) {
      this.bus.emit('toast', { text: `${WEATHER_ICON[w.kind]} Wetter: ${WEATHER_NAME[w.kind]}`, kind: 'info' });
    }
    if (!this.intro) this.lastWeather = w.kind;
    const outside = !this.interior;
    // Wind: Grundbrise vom Meer, bei Sturm kräftig und böig (gemeinsame Uhr → alle sehen dasselbe)
    const gustT = Date.now() / 1000;
    const gust = 0.75 + 0.25 * Math.sin(gustT * 0.31) * Math.sin(gustT * 0.13 + 2);
    const windK = Math.min(1, (0.12 + w.storm * 0.8 + w.rain * 0.15) * gust);
    ATMOS.wind.value.set(-0.94, 0.34, windK);
    // Regen fällt mit dem Wind (vom Meer landeinwärts); Dächer werfen den Regenschatten in dieselbe Richtung
    const slant = 0.06 + w.storm * 0.26 * gust + w.rain * 0.03;
    this.rain.set(outside ? w.rain : 0, 0.94 * slant, -0.34 * slant);
    ATMOS.drySlant.value.set(0.94 * slant, -0.34 * slant);
    if (outside && w.rain > 0.01) this.rain.update(dt, this.camera.position);
    ATMOS.wet.value = outside ? w.wet : 0;
    if (outside && w.wet > 0.01) COVER.bake(this.camera.position.x, this.camera.position.z);
    // von Markisen, Vordächern und Balkonen tropft es bei Regen an den Kanten
    if (outside && w.rain > 0.2) {
      const cp = this.camera.position, n = Math.round(w.rain * 14 * Math.min(1, dt * 60));
      const dl = 0.4 + (1 - this.tod.night) * 0.55;
      for (let i = 0; i < n; i++) {
        if (!COVER.dripPoint(tmpV, cp.x, cp.z, 30)) continue;
        const h = tmpV.y - this.city.groundHeight(tmpV.x, tmpV.z);
        if (h < 0.5) continue;
        // so lange leben, bis der Tropfen unten ankommt
        this.drops.emit(tmpV.x, tmpV.y - 0.02, tmpV.z, 0, -0.5, 0, dl * 0.8, dl * 0.85, dl * 0.92, Math.min(2.6, Math.sqrt((2 * h) / 9.8)), 9.8, 0.02);
      }
    }
    this.hangouts.rain = w.rain;
    ATMOS.rain.value = outside ? w.rain : 0;
    Vehicle.rain = w.rain;
    ATMOS.time.value = (ATMOS.time.value + dt) % 1000;
    Sky.weather.overcast = THREE.MathUtils.smoothstep(w.cloud, 0.2, 0.9);

    // Blitze: feste Zeitfenster der echten Uhr → alle sehen denselben Blitz
    const slot = Math.floor(Date.now() / 1600);
    if (slot !== this.boltSlot) {
      this.boltSlot = slot;
      const off = this.intro ? -1 : lightningIn(slot, w.storm);
      this.boltAt = off >= 0 ? slot * 1.6 + off : -1;
    }
    const now = Date.now() / 1000;
    if (this.boltAt > 0 && now >= this.boltAt) {
      const s0 = Math.floor(this.boltAt * 10);
      this.boltAt = -1;
      this.flashK = 1;
      this.boltDist = 300 + whash(s0, 7) * 600;
      if (outside) this.strike(s0);
      this.audio.thunder(this.boltDist, !outside);
    }
    // doppeltes Flackern, dann schnell weg
    this.flashK = Math.max(0, this.flashK - dt * 3.2);
    const fk = this.flashK;
    const flick = fk > 0 ? fk * (0.55 + 0.45 * Math.abs(Math.sin(fk * 23))) : 0;
    const fl = outside ? flick * (1 - this.boltDist / 1400) : flick * 0.12;
    ATMOS.flash.value = fl;
    Sky.weather.flash = outside ? flick : 0;
    this.bolt.visible = outside && fk > 0.55;
    (this.bolt.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (fk - 0.55) * 4);

    // Schirme: bei Regen spannen viele einen auf – nicht unter Dächern; Polizei nie
    this.umbrellaT -= dt;
    if (this.umbrellaT <= 0) {
      this.umbrellaT = 0.5;
      const wet = outside && w.rain > 0.25;
      const pick = (c: Character, share: number) => {
        let h = 0;
        for (let i = 0; i < c.name.length; i++) h = (h * 31 + c.name.charCodeAt(i)) | 0;
        const p = c.position;
        const on = wet && whash(h, 5) < share && !c.inVehicle && !COVER.covered(p.x, p.y, p.z);
        c.model.setUmbrella?.(on ? UMBRELLA_COLORS[Math.floor(whash(h, 6) * UMBRELLA_COLORS.length)] : null);
      };
      for (const c of this.peds.characters) pick(c, 0.7);
      for (const c of this.crew) pick(c, 0.8);
      for (const c of this.mp.characters()) pick(c, 0.9);
      // eigener Schirm: automatisch bei Regen zu Fuß (Waffe, Emotes und Sitzen haben Vorrang)
      pick(this.player, 1);
    }
  }

  /** gezackter Blitz am Himmel (Richtung und Form aus dem Zeitfenster), als Band zur Kamera */
  private strike(seed: number): void {
    const pos = this.bolt.geometry.getAttribute('position') as THREE.BufferAttribute;
    const cam = this.camera.position;
    const a = whash(seed, 8) * Math.PI * 2;
    this.boltDir.set(Math.cos(a), 0.9, Math.sin(a)).normalize();
    // Pfad: Hauptstrahl von der Wolke bis zum Boden, ab und zu ein Seitenast
    const segs: number[][] = [];
    let x = cam.x + Math.cos(a) * this.boltDist, y = 380, z = cam.z + Math.sin(a) * this.boltDist;
    for (let i = 0; i < 90 && segs.length < BOLT_SEGS && y > 5; i++) {
      const nx = x + (whash(seed, 20 + i) - 0.5) * 22, ny = y - 6 - whash(seed, 200 + i) * 8, nz = z + (whash(seed, 400 + i) - 0.5) * 22;
      segs.push([x, y, z, nx, ny, nz, 1]);
      if (whash(seed, 600 + i) < 0.12 && segs.length < BOLT_SEGS - 6) {
        let bx = nx, by = ny, bz = nz;
        const dx = (whash(seed, 800 + i) - 0.5) * 30, dz = (whash(seed, 900 + i) - 0.5) * 30;
        for (let k = 0; k < 5; k++) {
          const ex = bx + dx + (whash(seed, 1000 + i * 7 + k) - 0.5) * 14, ey = by - 7, ez = bz + dz + (whash(seed, 1500 + i * 7 + k) - 0.5) * 14;
          segs.push([bx, by, bz, ex, ey, ez, 0.45]);
          bx = ex; by = ey; bz = ez;
        }
      }
      x = nx; y = ny; z = nz;
    }
    const d = new THREE.Vector3(), side = new THREE.Vector3(), mid = new THREE.Vector3();
    let n = 0;
    for (const s of segs) {
      d.set(s[3] - s[0], s[4] - s[1], s[5] - s[2]);
      mid.set((s[0] + s[3]) / 2 - cam.x, (s[1] + s[4]) / 2 - cam.y, (s[2] + s[5]) / 2 - cam.z);
      side.crossVectors(d, mid).normalize().multiplyScalar(1.6 * s[6] * (this.boltDist / 500));
      const q = [s[0] - side.x, s[1] - side.y, s[2] - side.z, s[0] + side.x, s[1] + side.y, s[2] + side.z,
        s[3] + side.x, s[4] + side.y, s[5] + side.z, s[3] - side.x, s[4] - side.y, s[5] - side.z];
      for (const k of [0, 1, 2, 0, 2, 3]) pos.setXYZ(n++, q[k * 3], q[k * 3 + 1], q[k * 3 + 2]);
    }
    this.bolt.geometry.setDrawRange(0, n);
    pos.needsUpdate = true;
  }

  /** Feuerwerk, Funken, Linsen-Effekte (Tropfen, Tempo, Sonnenreflex) */
  private updateSky(dt: number): void {
    const outside = !this.interior;
    const hr = this.tod.hours % 24;
    this.fireworks.update(dt, outside && !this.intro && fireworksOn(hr, this.weather.rain), this.player.position);
    // Licht der letzten drei Explosionen auf die (draußen freien) Raumlichter legen
    this.fireworks.flashes.forEach((f, i) => {
      const fl = this.roomLights[i];
      if (!outside) return;
      if (f.k < 0.01) { fl.intensity = 0; return; }
      fl.position.copy(f.pos);
      fl.color.copy(f.color).multiplyScalar(1 / Math.max(f.color.r, f.color.g, f.color.b, 1e-3));
      fl.distance = 0;
      fl.decay = 2; // physikalisch: aus 120 m Entfernung nur ein farbiger Schimmer
      fl.intensity = f.k * 9000;
    });
    this.fx.update(dt);
    this.drops.update(dt);

    // Linse: Tropfen nur draußen und nicht unter dem Schirm-Dach eines Autos (im Auto: Scheibe)
    const v = this.car ?? this.riding?.car ?? null;
    const pp = this.player.position;
    const dry = !v && (COVER.covered(pp.x, pp.y, pp.z) || COVER.covered(this.camera.position.x, this.camera.position.y - 1.5, this.camera.position.z));
    const lensRain = outside && !dry ? this.weather.rain * (v ? 0.55 : 0.85) : 0;
    const speed = v ? THREE.MathUtils.clamp((Math.abs(v.speed) - 22) / 30, 0, 0.8) : 0;
    tmpV.copy(this.camera.position).addScaledVector(this.tod.sunDir, 1000).project(this.camera);
    const behind = tmpV.z > 1;
    const sunOn = outside && !behind && this.tod.elevation > -0.02
      ? (1 - Sky.weather.overcast) * Math.min(1, (this.tod.elevation + 0.02) * 12) * (1 - this.weather.fog) : 0;
    this.graphics.setLens(lensRain, speed, tmpV.x * 0.5 + 0.5, tmpV.y * 0.5 + 0.5, sunOn);
  }

  /** Spiegelbild für Pfützen (nur Hoch/Ultra, nur bei Nässe, nur draußen) */
  private renderMirror(): void {
    const s = this.graphics.settings;
    // nur auf der schwächsten Stufe und bei großer Last ganz aus; sonst bei Last kleiner und kürzer
    const low = this.graphics.quality === 'low';
    if (!(s.reflections > 0) || this.interior || ATMOS.wet.value < 0.05 || (low && this.crowdScale < 0.55)) { this.mirror.off(); return; }
    const load = Math.round(Math.max(0.45, Math.min(1, this.crowdScale)) * 10) / 10;
    const r = this.graphics.renderer;
    r.getDrawingBufferSize(tmpV2d);
    this.mirror.setSize(Math.max(64, tmpV2d.x * s.reflections * load), Math.max(36, tmpV2d.y * s.reflections * load));
    this.mirror.far = Math.min(260, s.viewDistance * (low ? 0.5 : 0.85)) * (0.6 + 0.4 * load);
    // Spiegelebene: Boden dort, wo man hinschaut (an Hängen passt sie so im Bildmittelpunkt)
    const cp = this.camera.position;
    this.camera.getWorldDirection(tmpV);
    const fx = cp.x + tmpV.x * 12, fz = cp.z + tmpV.z * 12;
    const gy = Math.min(cp.y - 0.3, this.city.groundHeight(fx, fz));
    this.mirror.render(r, this.scene, this.camera, gy);
  }

  /** Funken (Metall) oder Glassplitter */
  private spawnFx(kind: 'sparks' | 'glass', at: THREE.Vector3, dir: THREE.Vector3 | null, n = 14): void {
    if (at.distanceToSquared(this.camera.position) > 70 * 70) return;
    if (kind === 'glass') this.fx.glass(at, dir, n);
    else this.fx.sparks(at, dir, n);
  }

  /** Zeitlupe nach einem K.o. (Kopfschuss länger) */
  private knockSlowmo(head: boolean): void {
    this.hitFx = Math.max(this.hitFx, head ? 1 : 0.75);
    if (this.mp.online) { this.rig.addShake(0.25); return; } // online: nur Bildpuls, Zeitlupe ginge nur bei einem selbst
    this.slowmo = Math.max(this.slowmo, head ? 1.1 : 0.8);
    this.rig.addShake(0.2);
  }

  /** Himmel, Sonne, Nebel, Belichtung, Fenster/Laternen und Spiegelungen an die Uhrzeit anpassen */
  private applyTimeOfDay(dt: number, force = false): void {
    const t = this.tod;
    this.sky.update(dt, this.camera.position, t);
    this.fog.color.copy(t.fog);
    if (SkyPhotos.fade > 0) {
      // Dunst in der Farbe des echten Horizonts, sonst entsteht eine Kante zwischen Stadt und Himmel
      SkyPhotos.color(tmpColor, 'horizon');
      const l = tmpColor.r * 0.3 + tmpColor.g * 0.5 + tmpColor.b * 0.2;
      if (l > 0.9) tmpColor.multiplyScalar(0.9 / l);
      this.fog.color.lerp(tmpColor, 0.75 * SkyPhotos.fade);
    }
    this.hemi.color.copy(t.zenith).lerp(tmpColor.set('#ffffff'), 0.45);
    this.hemi.groundColor.copy(t.horizon).multiplyScalar(0.45);
    this.hemi.intensity = t.hemiIntensity;
    this.sun.color.copy(t.lightColor);
    this.sun.intensity = t.lightIntensity;
    this.graphics.renderer.toneMappingExposure = t.exposure * 1.05;
    // Sonne im Dunst: golden leuchtender Gegenlicht-Schleier (nachts aus)
    ATMOS.sunDir.value.copy(t.sunDir);
    ATMOS.sunColor.value.copy(t.lightColor).multiplyScalar(t.glow * Math.max(0, Math.min(1, (t.elevation + 0.06) * 8)));
    this.city.setNight(t.night);
    this.graphics.setMood(t.night);
    // bei Regen, Gewitter und Nebel fahren alle auch tagsüber mit Licht
    setHeadlights(t.night, Math.max(t.night, this.interior ? 0 : Math.min(1, this.weather.rain * 1.2 + this.weather.fog * 1.5) * 0.85));
    if (this.lightPool) this.lightPool.strength = t.night;
    this.scene.environmentIntensity = 0.35 + (1 - t.night) * 0.55;
    if (this.interior) {
      // drinnen: kein direktes Sonnenlicht, wenig Himmelslicht, kein Dunst
      this.sun.intensity *= 0.05;
      this.hemi.intensity *= 0.2;
      this.scene.environmentIntensity = 0.16;
      this.fog.density = 0.0004;
    } else {
      this.fog.density = (1.25 + 0.35 * t.night) * t.haze * (this.intro ? 0.5 : 1) / QUALITY[this.graphics.quality].viewDistance; // tagsüber klarere Luft
      // Wetter: Wolken schlucken die Sonne, Regen und Nebel machen die Luft dicht und grau
      const w = this.weather;
      const oc = Sky.weather.overcast;
      this.sun.intensity *= 1 - 0.82 * oc;
      ATMOS.sunColor.value.multiplyScalar(1 - oc);
      this.hemi.intensity *= 1 + 0.15 * oc;
      this.hemi.color.lerp(tmpColor.setRGB(0.62, 0.66, 0.72), oc * 0.6);
      this.scene.environmentIntensity *= 1 - 0.25 * oc;
      this.fog.density *= 1 + 1.6 * w.rain + 4.5 * w.fog;
      const grey = (0.55 - 0.45 * t.night) * (0.85 + 0.15 * (1 - w.storm));
      this.fog.color.lerp(tmpColor.setRGB(grey * 0.92, grey * 0.97, grey * 1.04), Math.min(0.85, oc * 0.55 + w.fog * 0.5));
      // Blitz: das Sonnenlicht kommt kurz kalt und hell aus der Richtung des Blitzes (mit echten Schatten)
      const fl = ATMOS.flash.value;
      if (fl > 0.02) {
        this.sun.color.lerp(tmpColor.setRGB(0.8, 0.86, 1), Math.min(1, fl * 1.5));
        this.sun.intensity += fl * 7;
      }
      this.graphics.renderer.toneMappingExposure *= (1 - 0.12 * oc - 0.14 * w.storm) * (1 - t.night) + t.night * (1 - 0.1 * w.storm);
    }
    ATMOS.height.value = 34 + this.weather.fog * 60;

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
    if (this.state.outfit) void this.mp.start();
    this.hud.show(false);
    const begin = () => {
      if (!this.state.outfit) this.creator.show(null, this.state.playerName);
      else {
        this.hud.show(true);
        this.welcome();
      }
    };
    if (this.state.jail > 0 || new URLSearchParams(location.search).has('nointro')) begin();
    else this.playIntro(begin);
    // Haft läuft nach dem Neuladen weiter
    if (this.state.jail > 0) this.toJail();
    this.timer.connect(document);
    const loop = (t: number) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.timer.update(t);
      this.frame();
    };
    requestAnimationFrame(loop);
  }

  /**
   * Kameraflug im Sonnenuntergang: vom Meer über Strand und Art-déco-Hotels die Allee entlang
   * Richtung Downtown, dann hinunter zur eigenen Figur. Tippen/Taste überspringt.
   */
  private playIntro(done: () => void): void {
    const p = this.player.position;
    const rc = this.city.roadCenters;
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const pos = new THREE.CatmullRomCurve3([
      v(262, 58, -150), v(240, 34, -70), v(205, 16, rc[3] - 14), v(150, 9, rc[3]), v(70, 11, rc[3] + 2),
      v(p.x + 14, p.y + 9, p.z + 16), v(p.x + 3.5, p.y + 2.6, p.z + 6.5),
    ], false, 'centripetal');
    const look = new THREE.CatmullRomCurve3([
      v(60, 18, 0), v(110, 18, 0), v(110, 12, rc[3]), v(20, 14, rc[3]), v(-60, 20, rc[3]),
      v(p.x, p.y + 2, p.z), v(p.x, p.y + 1.5, p.z),
    ], false, 'centripetal');
    const el = document.createElement('div');
    el.id = 'intro';
    el.innerHTML = '<div class="intro-title"><span class="intro-crew">CREW EMPIRE</span><span class="intro-name">SOLARA BAY</span></div><div class="intro-skip">Tippen zum Überspringen</div><div class="intro-fade"></div>';
    document.body.appendChild(el);
    this.intro = { t0: performance.now(), frames: 0, done, pos, look, el, ending: false };
    this.graphics.letterbox = 0.11;
    const skip = () => this.endIntro();
    el.addEventListener('pointerdown', skip);
    const key = (e: KeyboardEvent) => { if (this.intro) { e.stopPropagation(); e.preventDefault(); skip(); } window.removeEventListener('keydown', key, true); };
    window.addEventListener('keydown', key, true);
  }

  private endIntro(): void {
    const it = this.intro;
    if (!it || it.ending) return;
    it.ending = true;
    it.el.classList.add('out');
    setTimeout(() => {
      it.el.remove();
      this.intro = null;
      this.graphics.letterbox = 0;
      this.envTimer = 0;
      it.done();
    }, 450);
  }

  private updateIntro(): void {
    const it = this.intro!;
    const DUR = 14;
    // Uhr erst nach den ersten Bildern starten (Shader-Kompilierung kann Sekunden dauern)
    if (++it.frames < 4) it.t0 = performance.now();
    else if (it.frames === 4) it.el.classList.add('run');
    const raw = Math.min(1, (performance.now() - it.t0) / 1000 / DUR);
    // weich anfahren, in der Mitte gleiten, zum Schluss sanft abbremsen
    const k = raw < 0.5 ? 2 * raw * raw * (1.5 - raw) : 1 - 2 * (1 - raw) * (1 - raw) * (0.5 + (1 - raw));
    const t = THREE.MathUtils.clamp(k, 0, 1);
    it.pos.getPoint(t, this.camera.position);
    it.look.getPoint(Math.min(1, t + 0.02), this.introFocus);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.introFocus);
    // leichtes Rollen in der Kurve
    this.camera.rotateZ(Math.sin(t * Math.PI * 2) * 0.04);
    if (raw >= 1) this.endIntro();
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
    if (this.rp.job !== 'civ') this.player.setOutfit(this.rp.outfitChanged(o));
    else { this.wearingAdmin = false; this.refreshDress(); }
    this.save();
    this.hud.show(true);
    if (first) { this.welcome(); void this.mp.start(); }
    else this.bus.emit('toast', { text: 'Neuer Look gespeichert', kind: 'good' });
  }

  setPaused(p: boolean): void {
    this.paused = p;
  }

  /** Ein Bild: misst CPU-Zeit (Logik + Render-Befehle) und – wenn möglich – GPU-Zeit */
  private frame(): void {
    const t0 = performance.now();
    const info = this.graphics.renderer.info;
    info.autoReset = false; // Nachbearbeitung rendert mehrfach → pro Bild zählen
    info.reset();
    const rawDt = this.frameInner();
    const cpu = performance.now() - t0;
    this.cpuAcc += cpu;
    this.bench?.sample(rawDt, cpu, this.gpuTimer.last, info.render.calls, info.render.triangles);
  }

  private renderFrame(dt: number): void {
    this.gpuTimer.begin();
    this.renderMirror();
    this.graphics.render(dt);
    this.gpuTimer.end();
  }

  private frameInner(): number {
    const rawDt = this.timer.getDelta();
    let dt = Math.min(0.05, rawDt);
    if (this.slowmo > 0) {
      // Zeitlupe nach K.o./Kopfschuss: kurz stark gebremst, dann weich zurück
      this.slowmo = Math.max(0, this.slowmo - dt);
      dt *= 0.22 + 0.78 * Math.min(1, Math.max(0, (0.5 - this.slowmo) / 0.5) ** 2);
    }
    this.hitFx = Math.max(0, this.hitFx - rawDt * 2.2);
    // eigene Verletzung: Puls je nach Schaden
    const hpNow = this.player.hp;
    if (hpNow < this.fxHp - 0.5) this.hitFx = Math.max(this.hitFx, Math.min(0.85, 0.3 + (this.fxHp - hpNow) / 40));
    this.fxHp = hpNow;
    this.graphics.hit = this.hitFx * this.hitFx;
    this.trackFps(rawDt);
    if (this.paused) {
      this.renderFrame(0);
      return rawDt;
    }
    this.input.poll();
    this.bench?.step(dt);
    if (this.intro) {
      // Intro immer zur goldenen Stunde – danach gilt wieder die echte (gemeinsame) Uhrzeit
      this.tod.hours = 18.05 + Math.min(1, (performance.now() - this.intro.t0) / 14000) * 0.35;
      this.tod.compute();
    } else if (this.mp.online) {
      // Mehrspieler: alle haben dieselbe Uhrzeit (aus der echten Uhr, ein Spieltag = 24 Minuten)
      this.tod.hours = sharedHours(this.tod.speed);
      this.tod.compute();
    } else this.tod.update(dt);
    this.updateWeather(dt);
    this.applyTimeOfDay(dt);

    const inCreator = this.creator.isOpen;
    if (inCreator || this.intro) {
      this.player.speed = 0;
      this.player.update(dt, this.ground());
      this.input.consumeAction();
    } else if (this.riding) this.updateRiding(dt);
    else if (this.car) this.updateDriving(dt);
    else this.updateOnFoot(dt);
    this.rp.update(dt);
    this.updateJail(dt);
    this.updateVisit(dt);
    this.updateDrunk(dt);
    this.updateBoombox(dt);
    if (this.car || this.riding) this.emotes.close();
    this.updateCallBar();
    this.robbery.update(dt);
    this.race.update(dt);
    this.syncSeats();
    if (!this.player.seated) this.player.model.setPose(this.player.alive ? this.rp.pose : 'none');
    this.mp.update(dt, this.mpLocal());
    this.updateGangTurf(dt);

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
    const remoteChars = this.mp.characters();
    const obstacles = [...walkers, ...this.crew, ...this.police.officers, ...remoteChars];
    if (!this.player.inVehicle) obstacles.push(this.player);
    const otherCars = [...this.police.cars, ...this.traffic.parked, ...this.mp.vehicles()];
    if (this.car) otherCars.push(this.car);
    this.traffic.update(dt, pp, obstacles, otherCars);
    this.peds.update(dt, pp);
    const hr = this.tod.hours % 24;
    this.hangouts.update(dt, pp, this.tod.hours);
    this.birds.update(dt, pp, this.traffic.moving, !this.interior && (hr >= 6 && hr < 20.5));
    const pol = this.police.update(dt, pp, this.car, this.interior && this.rp.job !== 'police' ? { seen: this.raid.active } : undefined);
    this.drivers.update(dt, this.camera.position, this.traffic.moving, this.police.units.filter((u) => !u.deployed).map((u) => u.car));
    if (pol === 'busted' && this.player.alive) this.onBusted();
    this.taxi.update(dt, this.car);
    this.work.update(dt);
    this.gun.update(dt, !this.car && !this.riding);
    this.checkRedLight();
    this.vehicleCollisions(dt);
    if (this.interior instanceof PublicInterior || this.interior instanceof BuildingInterior) this.interior.update(dt, this.tod, this.player.position);
    else this.interior?.update(dt, this.tod);
    this.raid.update(dt);
    if (this.interior instanceof BuildingInterior) {
      const a = this.robbery.active;
      this.interior.panic = !!a && !!this.visit?.rob && a.spot.id === this.visit.rob;
    }
    this.properties.update(dt, !this.interior);
    this.checkTuningZone(dt);
    separate([this.player, ...this.crew, ...this.rivals, ...walkers, ...remoteChars, ...this.hangouts.characters]);

    // Kamera, Licht und Umgebung folgen dem Spieler
    const look = this.input.consumeLook();
    this.showT += dt;
    if (inCreator) this.rig.update(dt, pp, look, { mode: 'showcase', heading: this.player.heading });
    else if (this.tuning.isOpen && this.car) this.rig.update(dt, this.car.position, look, { mode: 'showcase', heading: this.car.heading + 2.3 + this.showT * 0.22, dist: 7.2, height: 0.5, side: 0 });
    else if (this.car) this.rig.update(dt, this.car.position, look, { mode: 'drive', heading: this.car.heading, speed: this.car.speed });
    else if (this.riding?.car) this.rig.update(dt, this.riding.car.position, look, { mode: 'drive', heading: this.riding.car.heading, speed: this.riding.car.speed });
    else this.rig.update(dt, pp, look, { mode: 'foot', heading: this.player.heading, aim: this.gun.aimMode });
    if (this.drunk > 0.25 && !inCreator) { this.camera.rotateZ(this.sway(0.9, 0.085)); this.camera.rotateY(this.sway(0.55, 0.04)); }
    if (this.intro) this.updateIntro();
    // Schatten und Laternenlichter folgen dem, was man sieht (im Intro dem Blickpunkt der Kamera)
    const focus = this.intro ? this.introFocus : pp;
    this.sun.position.copy(focus).addScaledVector(ATMOS.flash.value > 0.02 && !this.interior ? this.boltDir : this.tod.lightDir, 150);
    this.sun.target.position.copy(focus);
    this.lightPool?.update(focus);
    this.water.update(dt, this.tod, this.fog);
    this.palms.update(dt);
    this.city.update(dt);
    this.city.towns.update(dt, this.camera.position, 1 - this.tod.night);
    this.city.towns.updatePrices(this.tod.hours);
    this.updateSmoke(dt);
    this.updateSky(dt);
    this.updateWaypoint(dt);
    if (this.interior) this.waypointMarker.visible = false;

    // Ton
    let sirenDist = Infinity;
    for (const c of this.police.cars) if (c.siren) sirenDist = Math.min(sirenDist, c.position.distanceTo(pp));
    this.audio.update({
      driving: !!this.car,
      speed: this.car ? Math.abs(this.car.speed) : 0,
      throttle: this.car ? Math.abs(this.input.move.y) : 0,
      slip: this.car ? this.car.slip : 0,
      diesel: !!this.car && (this.car.kind === 'van' || this.car.kind === 'suv' || this.car.kind === 'taxi'),
      sirenDist,
      beachDist: this.interior ? 999 : Math.max(0, CITY.shore - pp.x),
      night: this.tod.night,
      indoor: !!this.interior,
      rain: this.weather.rain * (this.interior ? 0.35 : 1),
      gust: Math.max(0, ATMOS.wind.value.z - 0.3) * 1.4,
      wet: this.weather.wet,
    });
    // Schritte im Takt der Bewegung (Schrittlänge wächst beim Rennen)
    if (!this.car && this.player.alive && this.player.speed > 0.5) {
      this.stepAcc += this.player.speed * dt;
      const stride = this.player.speed > 5 ? 1.5 : 1.05;
      if (this.stepAcc > stride) {
        this.stepAcc -= stride;
        this.audio.footstep(this.player.speed > 5);
      }
    } else this.stepAcc = 0.6;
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
      captureLabel: this.turf.captureLabel,
      captureProgress: this.turf.captureProgress,
      action: this.car || inCreator || this.fading ? null : this.currentAction()?.label ?? null,
      objective: inCreator ? '' : this.objective(),
      cameraYaw: this.rig.yaw,
      jobTarget: this.jobs.active?.target ?? null,
      jobGivers: this.jobs.active ? [] : this.jobs.givers.map((g) => g.position),
      hq: this.city.hqRecruitPoint,
      clock: this.tod.clock,
      stars: this.police.level.stars,
      starsBlink: this.police.level.stars > 0 && this.police.level.hidden > 0.5,
      vehicle: this.car ? { kmh: this.car.kmh, label: this.car.spec.label, health: this.car.health, radio: this.audio.radio, fuel: this.car.fleet || this.car.kind === 'police' ? -1 : this.car.fuel }
        : this.riding?.car ? { kmh: this.riding.car.kmh, label: `Mitfahrer · ${this.riding.name}`, health: this.riding.car.health, radio: this.audio.radio, fuel: -1 } : null,
      waypoint: this.taxi.waypoint ?? this.work.waypoint ?? this.waypoint,
      route: this.gps.route,
      police: this.police.cars.map((c) => c.position),
      players: [...this.mp.remotes.values()].filter((r) => r.shown).map((r) => ({ x: r.position.x, z: r.position.z, color: r.state.job === 'civ' ? '#ffffff' : JOB_INFO_COLOR[r.state.job] })),
      cars: this.traffic.moving.map((c) => c.position),
      pois: this.pois(),
    });
    this.phone.update(dt);
    this.camera.updateMatrixWorld();
    this.mp.updateTags(this.camera, this.camera.position, this.rp.job);
    this.chat.update();
    if (performance.now() > this.mpUiT) {
      this.mpUiT = performance.now() + 500;
      const st = this.mp.status;
      this.chat.setAvailable(st !== 'offline');
      this.chat.setOnline(this.mp.count, this.mp.label, st);
    }

    this.saveTimer += dt;
    if (this.saveTimer > 10) {
      this.saveTimer = 0;
      this.save();
    }
    HumanModel.viewer.copy(this.camera.position);
    Vehicle.updateLods(this.camera.position);
    this.renderFrame(dt);
    return rawDt;
  }

  // ---------------------------------------------------------------- Leistungstest

  /** Fährt eine feste Strecke ab und misst die Leistung (Handy → Einstellungen → Leistungstest). */
  startBenchmark(): void {
    if (this.bench) return;
    if (this.interior || this.creator.isOpen || !this.player.alive) {
      this.bus.emit('toast', { text: 'Leistungstest geht nur draußen auf der Straße', kind: 'info' });
      return;
    }
    if (this.car) this.exitVehicle(true);
    const savedHours = this.tod.hours;
    const savedPos = this.player.position.clone();
    let v = [...this.ownedCars.values()][0] as Vehicle | undefined;
    const temp = !v;
    if (!v) { v = new Vehicle('sport'); v.owned = true; this.scene.add(v.object); }
    const car = v;
    const carPos = car.position.clone(), carHeading = car.heading;
    const setT = (h: number) => { this.tod.hours = h; this.tod.compute(); this.envTimer = 0; };
    const drive = (name: string, x: number, z0: number, z1: number, h: number, dur: number): BenchPhase => ({
      name, dur,
      enter: () => {
        setT(h);
        if (!this.car) { this.player.position.copy(car.doorPosition(new THREE.Vector3())); this.enterVehicle(car); }
        this.rig.yaw = Math.PI;
      },
      step: (t) => {
        const sp = Math.abs(z1 - z0) / dur;
        car.position.set(x, car.position.y, z0 + (z1 - z0) * t);
        car.heading = 0;
        car.speed = sp;
        car.velocity.set(0, 0, sp);
      },
    });
    const phases: BenchPhase[] = [
      drive('Innenstadt', -31.6, -110, 90, 15, 10),
      drive('Strandpromenade', 142.4, -100, 100, 18.4, 10),
      {
        name: 'Kreuzung bei Nacht', dur: 8,
        enter: () => { this.exitVehicle(true); setT(21.5); this.player.position.copy(this.city.spawnPoint); this.rig.distance = 7; },
        step: (_t, dt) => { this.player.speed = 0; this.rig.yaw += dt * 0.6; },
      },
    ];
    this.bus.emit('toast', { text: 'Leistungstest startet – bitte nichts anfassen', kind: 'info' });
    this.bench = new Benchmark(phases, this.graphics.quality, (r: BenchResult) => {
      this.bench = null;
      if (this.car) this.exitVehicle(true);
      if (temp) car.dispose();
      else { car.position.copy(carPos); car.heading = carHeading; car.speed = 0; car.velocity.set(0, 0, 0); car.updateVisual(1, this.city); }
      this.player.position.copy(savedPos);
      setT(savedHours);
      (window as unknown as { benchResult: BenchResult }).benchResult = r;
      console.info('Leistungstest', r);
      showBenchResult(r, (q) => this.setQuality(q));
    });
  }

  // ---------------------------------------------------------------- Zu Fuß

  private updateOnFoot(dt: number): void {
    const P = BALANCE.player;
    const pl = this.player;

    if (!pl.alive) {
      this.koTimer += dt;
      if (this.koTimer > (this.rp.downed ? 90 : 3.2)) this.respawn();
      pl.update(dt, this.city);
      return;
    }

    // Bewegung relativ zur Kamera
    const fwd = this.rig.forward(new THREE.Vector3());
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const m = this.input.move;
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const dir = fwd.multiplyScalar(m.y).add(right.multiplyScalar(m.x));
    const run = (this.input.runKey || mag > 0.85) && !this.rp.cuffed;
    let speed = mag < 0.05 ? 0 : run ? P.runSpeed : P.walkSpeed * Math.max(0.4, mag);
    if (this.rp.cuffed) speed = Math.min(speed, P.walkSpeed * 0.7);
    if (speed > 0 && this.drunk > 0.25) dir.applyAxisAngle(UP, this.sway(1.7, 0.55));
    // Zielen: nur gehen
    if (this.gun.aimMode) speed = Math.min(speed, P.walkSpeed * 0.8);
    // Abführen: dem Polizisten hinterherlaufen
    const lead = this.rp.escortTarget();
    if (lead && lead.distanceTo(pl.position) > Roleplay.ESCORT_DIST) {
      dir.set(lead.x - pl.position.x, 0, lead.z - pl.position.z);
      speed = Math.min(P.runSpeed, P.walkSpeed + lead.distanceTo(pl.position) * 0.8);
    } else if (lead) speed = 0;
    // Bewegung beendet ein Emote (außer Hände hoch / Handschellen)
    if (speed > 0 && this.rp.pose !== 'none' && this.rp.pose !== 'handsup' && this.rp.pose !== 'cuffed' && !(this.rp.pose === 'phone' && this.rp.call)) this.rp.pose = 'none';
    pl.move(dir, speed, dt);

    // Angriff: automatisch das nächste Ziel vor dir (Gangs, Polizei, Passanten)
    if (this.input.attackHeld && pl.canAttack() && this.rp.cuffed) this.input.attackHeld = false;
    if (this.input.attackHeld && pl.canAttack() && this.gun.trigger()) { /* Schusswaffe */ }
    else if (this.input.attackHeld && pl.canAttack()) {
      const bat = this.gun.melee();
      const reach = bat ? bat.range : P.attackRange;
      const cool = bat ? bat.cooldown : P.attackCooldown;
      let target: Character | null = null;
      let best = (reach + 0.6) ** 2;
      for (const r of [...this.rivals, ...this.bystanders()]) {
        if (!r.alive || r.inVehicle) continue;
        const d = r.position.distanceToSquared(pl.position);
        if (d < best) { best = d; target = r; }
      }
      const dmg = (bat ? bat.damage : P.damage) * damageMultiplier(this.state.level) * (0.85 + Math.random() * 0.3);
      // echte Spieler: der Treffer wird bei ihnen selbst verrechnet
      const other = this.mp.nearestOnFoot(pl.position, reach + 0.6);
      if (other && other.char.alive && (!target || other.char.position.distanceToSquared(pl.position) < best)) {
        pl.attackCooldown = cool;
        pl.faceTowards(other.char.position);
        pl.strike();
        other.char.model.hit();
        this.rp.punch(other, dmg);
        this.audio.punch();
        this.rig.addShake(0.12);
        this.rp.pose = 'none';
      } else if (target) {
        const ko = pl.attack(target, dmg, cool);
        if (ko && bat) this.knockSlowmo(false);
        this.audio.punch();
        this.rig.addShake(0.12);
        if (target.team === 'civilian') {
          this.crime(ko ? 'ko' : 'assault');
          this.panicAt(target.position, 22);
        } else if (target.team === 'police') {
          this.crime(ko ? 'koPolice' : 'hitPolice');
          if (ko) { this.state.totalKos++; this.reward(10, 0, target.position); }
        } else this.panicAt(target.position, 16);
      } else {
        pl.attackCooldown = cool;
        pl.strike();
        this.audio.whoosh();
      }
    }
    // Zielen: Figur schaut dorthin, wo die Kamera hinschaut (seitwärts gehen); sonst beim Schießen zum Ziel
    if (this.gun.aimMode) {
      const f = this.rig.forward(new THREE.Vector3());
      pl.heading = Math.atan2(f.x, f.z);
      pl.aim(0.3);
    } else if (this.gun.facing && pl.aiming) pl.faceTowards(this.gun.facing);

    const action = this.currentAction();
    if (this.input.consumeAction() && action && !this.fading) action.run();
    this.input.consumeHorn();

    // Im HQ heilen
    if (pl.position.distanceTo(this.city.hqRecruitPoint) < 6) pl.heal(dt * 25);
    else pl.heal(dt * 1.5);

    if (this.interior && (!this.visit || this.visit.type === 'home' || this.visit.type === 'motel')) pl.heal(dt * 20);
    pl.update(dt, this.ground());
    if (pl.hp < this.lastHp) this.rig.addShake(0.2);
    this.lastHp = pl.hp;
    if (!pl.alive) this.onPlayerKo();
  }

  private currentAction(): { label: string; run: () => void } | null {
    const p = this.player.position;
    if (!this.player.alive || this.rp.cuffed) return null;
    if (this.state.jail > 0) {
      const bail = bailFor(this.state.jail, this.state.jailStars);
      return { label: `Kaution ${bail} $`, run: () => this.payBail() };
    }
    if (this.interior) {
      const q = this.interior.pointNear(p);
      const crowd = this.roomCrowd();
      const npc = crowd && (!q || q.kind === 'seat') ? crowd.nearest(p, 1.6) : null;
      if (npc && !(q && q.pos.distanceTo(p) < npc.ch.position.distanceTo(p))) return { label: `Mit ${npc.ch.name.split(' · ')[0]} reden`, run: () => this.talkTo(crowd!, npc) };
      if (!q) {
        const other = this.mp.nearestOnFoot(p, 2.6);
        return other ? { label: `${other.name}\u00A0…`, run: () => this.rp.openMenu(other) } : null;
      }
      if (this.visit) return this.visitAction(this.visit, q);
      if (this.building) return this.buildingAction(this.building, q.kind);
      if (q.kind === 'exit') return { label: 'Wohnung verlassen', run: () => this.exitHome() };
      if (q.kind === 'bed') return { label: 'Schlafen', run: () => this.sleep() };
      if (q.kind === 'wardrobe') return { label: 'Kleider\u00ADschrank', run: () => this.openCreator() };
      return { label: 'Fernsehen', run: () => this.watchTv() };
    }
    const svc = this.car ? null : this.city.serviceAt(p.x, p.z);
    if (svc) {
      const solara = svc.town === 'solara';
      if (svc.kind === 'police') return { label: solara ? 'Revier betreten' : 'Sheriff betreten', run: () => this.enterBuilding('police', svc) };
      if (svc.kind === 'hospital') return { label: solara ? 'Krankenhaus betreten' : 'Praxis betreten', run: () => this.enterBuilding('hospital', svc) };
      if (svc.kind === 'jobcenter') return { label: solara ? 'Jobcenter betreten' : 'Arbeitsamt betreten', run: () => this.enterBuilding('jobcenter', svc) };
      if (svc.kind === 'gun') {
        const d = this.city.doors.byId('gun_' + svc.town);
        return d ? this.doorAction(d) : { label: 'Waffen\u00ADladen', run: () => this.gun.openShop() };
      }
    }
    const work = this.car ? null : this.work.action(p);
    if (work) return work;
    const home = this.properties.near(p);
    if (home) {
      const owned = this.properties.owned(home.id);
      if (!owned) {
        const g = this.guestOf;
        if (g && this.city.properties[g.prop] === home && performance.now() < g.until) return { label: `Bei ${g.name} eintreten`, run: () => this.enterHome(home, g.key) };
        const host = this.hostIn(home);
        if (host) return { label: `Bei ${host.name} klingeln`, run: () => this.knock(home, host) };
      }
      return {
        label: owned ? 'Wohnung betreten' : `Kaufen ${home.price.toLocaleString('de-DE')} $`,
        run: () => { if (owned || this.properties.buy(home)) this.enterHome(home); },
      };
    }
    if (p.distanceTo(this.city.hqRecruitPoint) < 3.5) {
      const block = this.crewSys.recruitBlocker();
      return {
        label: block && this.crewSys.size >= this.crewSys.capacity ? 'Crew voll' : `Rekrutieren ${this.crewSys.nextCost} $`,
        run: () => this.crewSys.recruit(),
      };
    }
    const giver = this.jobs.giverInRange(p);
    if (giver) return { label: 'Auftrag annehmen', run: () => this.jobs.accept(giver) };
    const door = this.car ? null : this.city.doors.near(p.x, p.z, 1.7);
    if (door) return this.doorAction(door);
    const shop = this.robbery.active ? null : this.robbery.near(p);
    const shopDoor = shop ? this.city.doors.byId('rob_' + shop.id) : null;
    if (shopDoor && !this.car) return this.doorAction(shopDoor);
    if (shop && !shop.bank) return { label: 'Einkaufen', run: () => this.openShop(shop) };
    if (shop && this.rp.job !== 'police') return { label: this.robbery.label(shop), run: () => this.robbery.act(shop) };
    const other = this.mp.nearestOnFoot(p, 2.6);
    if (other) return { label: `${other.name}\u00A0…`, run: () => this.rp.openMenu(other) };
    const ride = this.mp.nearestCar(p, 3.4);
    if (ride) return { label: `Auto von ${ride.name}`, run: () => this.rp.openCarMenu(ride) };
    const v = this.nearestEnterable();
    if (v) return { label: v.owned ? 'Einsteigen' : v.kind === 'police' ? 'Streife klauen' : count(this.state.items, 'lockpick') && !this.traffic.moving.includes(v) && !this.police.units.some((u) => u.car === v) ? 'Auto knacken 🪛' : 'Auto klauen', run: () => this.enterVehicle(v) };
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
    if (this.rp.job === 'police') return; // im Polizeidienst keine Fahndung gegen dich
    this.police.report(c);
  }

  /** Letzte Position des Spielerautos vor einer Haltelinie (für den Rotlichtblitzer) */
  private redLine = { key: -1, along: 0 };

  /** Über Rot an einer Kreuzung mit Blitzer → Blitz + Bußgeld */
  private checkRedLight(): void {
    const v = this.car;
    if (!v || Math.abs(v.speed) < 3) { this.redLine.key = -1; return; }
    const g = this.traffic.graph;
    const { i, k } = g.nearest(v.position.x, v.position.z);
    const f = v.forward(tmpV);
    const d = (Math.abs(f.x) > Math.abs(f.z) ? (f.x > 0 ? 0 : 2) : (f.z > 0 ? 1 : 3)) as 0 | 1 | 2 | 3;
    const D = DIRS[d];
    const dx = g.xs[i] - v.position.x, dz = g.zs[k] - v.position.z;
    const along = dx * D[0] + dz * D[1];
    const lateral = Math.abs(dx * D[1] - dz * D[0]);
    const key = lateral < CITY.road / 2 ? (i * g.nz + k) * 4 + d : -1;
    const line = CITY.road / 2 + 3.4;
    if (key >= 0 && key === this.redLine.key && this.redLine.along > line && along <= line
      && this.city.signalCamera(i, k) && this.city.signalState(i, k, d) === 'red') {
      const fine = Math.min(this.state.cash, BALANCE.redLightFine);
      this.state.cash -= fine;
      this.bus.emit('toast', { text: `Geblitzt! Über Rot gefahren – ${fine} $ Bußgeld`, kind: 'bad' });
      this.hud.flash();
    }
    this.redLine.key = key;
    this.redLine.along = along;
  }

  // ---------------------------------------------------------------- Fahrzeuge

  private enterVehicle(v: Vehicle): void {
    const moving = this.traffic.moving.includes(v);
    if (moving) {
      // Fahrer aus dem Auto zerren → flüchtet als Passant. Saß er sichtbar am Steuer, ist es dieselbe
      // Figur: sie rutscht vom Sitz zur Tür hinaus und rennt dann weg.
      const was = this.drivers.takeOut(v);
      const d = new Character('civilian', civilianOutfit(was ? was.seed : Math.floor(Math.random() * 1e9)), 40, null, 'Fahrer');
      v.doorPosition(d.position);
      this.city.collision.resolve(d.position, d.radius);
      d.heading = v.heading + Math.PI / 2;
      if (was) d.beginExit(was.from, was.yaw);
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
      } else if (takeItem(this.state.items, 'lockpick')) {
        // Dietrich: leise geknackt, kein Zeuge
        this.bus.emit('toast', { text: '🪛 Leise geknackt – niemand hat etwas gemerkt', kind: 'good' });
        this.save();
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
    // Tür geht auf, die Figur steigt ein (kurz noch sichtbar an der Tür), Tür fällt ins Schloss
    this.player.faceTowards(v.position);
    this.boardTimer = v.doorActive || !this.player.object.visible ? 0 : 0.42;
    v.openDoor(0.25);
    v.onDoorShut = () => this.audio.door();
    for (const c of this.crew) { c.inVehicle = true; c.object.visible = false; }
    this.audio.ignition();
    this.input.reset();
    if (v.kind === 'taxi' && !this.taxi.active) this.bus.emit('toast', { text: '🚕 Taxi-Dienst gestartet', kind: 'info' });
  }

  /** Aussteigen. `instant` = ohne Prüfung (Festnahme, Editor) */
  private exitVehicle(instant = false): void {
    const v = this.car;
    if (!v) return;
    this.standUp();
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
    this.boardTimer = 0;
    this.crewSys.regroup(pos);
    for (const c of this.crew) { c.inVehicle = false; c.object.visible = true; }
    if (instant) this.audio.door();
    else {
      v.openDoor(0.7);
      v.onDoorShut = () => this.audio.door();
    }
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
    if (this.boardTimer > 0) {
      this.boardTimer -= dt;
    }
    if (this.tuning.isOpen) {
      v.drive(dt, { throttle: 0, steer: 0, handbrake: true }, this.city);
      v.updateVisual(dt, this.city);
      this.player.position.copy(v.position);
      this.input.consumeAction();
      this.input.consumeHorn();
      return;
    }
    const m = this.input.move;
    const hold = this.race.holding;
    const impact = v.drive(dt, hold ? { throttle: 0, steer: m.x, handbrake: true } : { throttle: m.y, steer: THREE.MathUtils.clamp(m.x + this.sway(1.1, 0.3), -1, 1), handbrake: this.input.handbrake }, this.city);
    v.updateVisual(dt, this.city);
    this.updateFuel(dt, v);
    if (impact > 5) {
      this.audio.crash(Math.min(1, impact / 25));
      this.rig.addShake(Math.min(0.5, impact * 0.02));
      tmpV.set(Math.sin(v.heading), 0, Math.cos(v.heading));
      this.spawnFx('sparks', tmpV2.copy(v.position).addScaledVector(tmpV, 2.1).setY(v.position.y + 0.5), tmpV.negate(), Math.min(40, 8 + impact * 1.2));
      if (impact > 14) this.spawnFx('glass', tmpV2.setY(v.position.y + 1.1), null, 18);
      this.peds.panic(v.position, 14);
    }
    if (this.input.consumeHorn()) {
      if (v.kind === 'police' && this.rp.job === 'police') {
        v.siren = !v.siren;
        this.bus.emit('toast', { text: v.siren ? '🚨 Sirene an' : 'Sirene aus', kind: 'info' });
      } else {
        this.audio.horn();
        this.peds.panic(v.position, 8);
      }
    }
    this.input.attackHeld = false;
    // aus dem Fenster schießen (Pistole / MP)
    if (this.input.carShoot && this.boardTimer <= 0 && !this.rp.cuffed && this.state.jail <= 0) this.gun.driveBy(v);
    if (this.boardTimer > 0) {
      // steigt gerade ein: an der offenen Tür bleiben
      v.doorPosition(this.player.position);
      this.player.update(dt, this.city);
    } else {
      this.player.position.copy(v.position);
      this.player.heading = v.heading;
    }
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
    this.mp.vehicles().forEach(pushNear);
    if (this.car && !near.includes(this.car)) near.push(this.car);
    const impact = collideVehicles(near);
    if (this.car && impact > 4) {
      // nur Unfälle in der Nähe des Spielers hörbar machen
      this.audio.crash(Math.min(1, impact / 20));
      this.rig.addShake(Math.min(0.5, impact * 0.025));
      this.spawnFx('sparks', tmpV2.copy(this.car.position).setY(this.car.position.y + 0.6), null, Math.min(36, 6 + impact * 1.5));
    }
    for (const v of this.traffic.parked) if (near.includes(v) && v.velocity.lengthSq() > 0.01) v.collide(this.city);

    // andere Spieler anfahren → Treffer bei ihnen
    if (this.car && Math.abs(this.car.speed) > 4) {
      const vs = Math.abs(this.car.speed);
      for (const r of this.mp.remotes.values()) {
        if (!r.shown || r.car || !r.char.alive) continue;
        for (const i of [0, 1] as const) {
          this.car.circle(i, circ);
          if (Math.hypot(r.char.position.x - circ.x, r.char.position.z - circ.z) > this.car.radius + 0.4) continue;
          const now = performance.now();
          if (now - (this.runOverHit.get(r.id) ?? 0) > 1000) {
            this.runOverHit.set(r.id, now);
            this.rp.punch(r, vs * 1.5);
            this.audio.crash(0.25);
          }
          break;
        }
      }
    }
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
    v.ownedIndex = index;
    v.applyTune(data.tune ?? defaultTune(data.color));
    v.fuel = data.fuel ?? 1;
    v.plus = data.plus ?? 0;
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

  // ---------------------------------------------------------------- Mehrspieler & Rollenspiel

  /** Was andere Spieler von mir sehen */
  private mpLocal(): MpLocal {
    const pl = this.player;
    return {
      name: this.state.playerName,
      outfit: this.wornOutfit(),
      job: this.rp.job,
      pos: pl.position,
      heading: pl.heading,
      speed: this.car || this.riding ? 0 : pl.speed,
      hp: pl.hp / pl.maxHp,
      ko: !pl.alive,
      pose: this.rp.pose,
      wanted: this.police.level.stars,
      car: this.car,
      ride: this.riding?.id ?? null,
      room: this.interior ? this.roomNow : '',
      jailed: this.state.jail > 0,
      gang: this.state.gang,
      turf: this.state.gangTurf,
      weapon: this.gun.netIndex,
      shots: this.gun.shots,
      boombox: this.boombox ? [Math.round(this.boombox.x * 100) / 100, Math.round(this.boombox.y * 100) / 100, Math.round(this.boombox.z * 100) / 100] : null,
    };
  }

  /**
   * Wer sitzt sichtbar wo: der Spieler am Steuer (bzw. als Mitfahrer auf dem ersten freien Platz),
   * die Crew auf den übrigen Sitzen. Wer in keinem Auto mehr ist, steht wieder auf.
   */
  private syncSeats(): void {
    const pl = this.player;
    const v = this.car ?? this.riding?.car ?? null;
    if (!v) {
      if (pl.seatedIn || this.crew.some((c) => c.seatedIn)) this.standUp();
      return;
    }
    if (this.car && this.boardTimer > 0) return; // steigt noch ein (steht an der Tür)
    if (v.seatOf(pl) < 0) {
      const i = this.car ? 0 : v.freeSeat(1);
      if (i < 0 || !v.seat(i, pl)) pl.object.visible = false;
    }
    for (const c of this.crew) {
      if (!c.inVehicle || !c.alive || v.seatOf(c) >= 0) continue;
      const i = v.freeSeat(1);
      if (i >= 0) v.seat(i, c);
    }
  }

  /** Spieler und Crew von ihren Autositzen holen */
  private standUp(): void {
    this.player.seatedIn?.unseat(this.player);
    for (const c of this.crew) {
      if (!c.seatedIn) continue;
      c.seatedIn.unseat(c);
      c.object.visible = !c.inVehicle;
    }
  }

  private robHost(): RobHost {
    const g = this;
    return {
      get player() { return g.player; },
      get mp() { return g.mp; },
      get chat() { return g.chat; },
      get spots() { return g.city.robSpots; },
      get job() { return g.rp.job; },
      get busy() { return !!g.car || !!g.riding || (!!g.interior && !g.visit) || g.rp.cuffed || g.rp.downed; },
      get pos() { return g.visit ? g.visit.out : g.player.position; },
      toast: (text, kind = 'info') => g.bus.emit('toast', { text, kind }),
      reward: (xp, cash, at) => g.reward(xp, cash, at),
      alarm: (at) => {
        const d = Math.hypot(at.x - g.player.position.x, at.z - g.player.position.z);
        if (d < 90) g.audio.alarm(Math.max(0.15, 1 - d / 90));
      },
      crime: (bank) => g.crime(bank ? 'bankRobbery' : 'robbery'),
      crewNear: (at, r) => g.crew.filter((c) => c.alive && !c.inVehicle && Math.hypot(c.position.x - at.x, c.position.z - at.z) < r).length,
      panic: (at) => g.peds.panic(tmpV.set(at.x, 0, at.z), 20),
      setWaypoint: (p, label) => g.setWaypoint(p, label),
    };
  }

  private raceHost(): RaceHost {
    const g = this;
    return {
      get mp() { return g.mp; },
      get chat() { return g.chat; },
      get graph() { return g.traffic.graph; },
      get scene() { return g.scene; },
      get name() { return g.state.playerName; },
      get carPos() { return g.car ? g.car.position : null; },
      toast: (text, kind = 'info') => g.bus.emit('toast', { text, kind }),
      reward: (xp, cash) => g.reward(xp, cash, g.player.position),
      setWaypoint: (p, label) => g.setWaypoint(p, label),
      beep: (go) => g.audio.raceBeep(go),
      checkpoint: () => g.audio.checkpoint(),
      finished: (place, field, meters, ms) => {
        if (!g.cloud || ms < 5000) return;
        const kmh = (meters / 1000) / (ms / 3_600_000);
        void g.cloud.recordRace(g.state.playerName, place, field, kmh);
      },
    };
  }

  private board(r: RemotePlayer): void {
    if (this.car || this.riding || !r.car || this.interior) return;
    this.riding = r;
    this.player.inVehicle = true;
    this.rp.pose = this.rp.cuffed ? 'cuffed' : 'none';
    r.car.openDoor(0.35);
    r.car.onDoorShut = () => this.audio.door();
    for (const c of this.crew) { c.inVehicle = true; c.object.visible = false; }
    this.chat.closeMenu();
    this.input.reset();
    this.bus.emit('toast', { text: `🚗 Du fährst bei ${r.name} mit`, kind: 'info' });
  }

  private leaveRide(): void {
    const r = this.riding;
    if (!r) return;
    this.riding = null;
    this.standUp();
    const pos = r.car ? r.car.doorPosition(new THREE.Vector3()) : r.position.clone();
    // Beifahrerseite: Türpunkt an der Längsachse spiegeln
    if (r.car) {
      const c = r.car.position;
      const f = r.car.forward(tmpV);
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const along = dx * f.x + dz * f.z;
      pos.set(c.x + f.x * along * 2 - dx, pos.y, c.z + f.z * along * 2 - dz);
      r.car.openDoor(0.5);
    }
    this.city.collision.resolve(pos, 0.4);
    this.player.position.copy(pos);
    this.player.inVehicle = false;
    this.player.object.visible = true;
    this.player.update(0.016, this.city);
    this.crewSys.regroup(pos);
    for (const c of this.crew) { c.inVehicle = false; c.object.visible = true; }
    this.input.reset();
  }

  private updateRiding(dt: number): void {
    const r = this.riding!;
    if (!this.mp.remotes.has(r.id) || !r.car || r.state.in) {
      this.leaveRide();
      return;
    }
    this.player.position.copy(r.car.position);
    this.player.heading = r.car.heading;
    this.input.attackHeld = false;
    this.input.consumeHorn();
    if (this.input.consumeAction()) {
      if (this.rp.escortBy) this.bus.emit('toast', { text: 'Du bist gefesselt und wirst abgeführt', kind: 'bad' });
      else this.leaveRide();
    }
    void dt;
  }

  private spawnDutyCar(kind: VehicleKind, color: string): void {
    if (this.dutyCar && this.dutyCar !== this.car) {
      this.traffic.release(this.dutyCar);
      this.dutyCar.dispose();
    }
    const v = new Vehicle(kind, color);
    v.owned = true;
    v.fleet = true;
    v.applyTune(defaultTune(color));
    const spot = this.freeSpotNear(this.player.position);
    v.position.copy(spot.pos);
    v.heading = spot.heading;
    v.updateVisual(1, this.city);
    this.scene.add(v.object);
    this.traffic.park(v);
    this.dutyCar = v;
    this.setWaypoint({ x: v.position.x, z: v.position.z });
    this.bus.emit('toast', { text: `Dienstwagen (${SPECS[kind].label}) steht bereit`, kind: 'good' });
  }

  /** Dienstfahrzeug für eine Jobcenter-Tour in der Ladezone abstellen */
  private spawnWorkCar(kind: VehicleKind, color: string, at: THREE.Vector3, heading: number): Vehicle {
    if (this.dutyCar && this.dutyCar !== this.car) {
      this.traffic.release(this.dutyCar);
      this.dutyCar.dispose();
    }
    // Ladezone freiräumen (geparkte KI-Autos)
    for (const v of [...this.traffic.parked]) {
      if (v !== this.car && !v.owned && v.position.distanceTo(at) < 6) { this.traffic.release(v); v.dispose(); }
    }
    const v = new Vehicle(kind, color);
    v.owned = true;
    v.fleet = true;
    v.applyTune(defaultTune(color));
    v.position.copy(at);
    v.heading = heading;
    v.updateVisual(1, this.city);
    this.scene.add(v.object);
    this.traffic.park(v);
    this.dutyCar = v;
    return v;
  }

  private gunHost(): GunHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    return {
      scene: g.scene, city: g.city, camera: g.camera, audio: g.audio,
      get state() { return g.state; },
      get player() { return g.player; },
      get rivals() { return g.rivals; },
      get peds() { return g.bystanders(); },
      get remotes() { return [...g.mp.remotes.values()]; },
      get car() { return g.car; },
      get indoors() { return !!g.interior; },
      vehicles: () => g.nearVehicles(70),
      walls: () => g.walls(),
      groundY: (x, z) => g.ground().groundHeight(x, z),
      aimDir: (out) => g.rig.forward(out),
      aimHeld: () => g.input.aimMouse,
      shake: (n) => g.rig.addShake(n),
      crime: (c) => g.crime(c),
      panic: (at, r) => g.panicAt(at, r),
      sendShot: (r, n) => g.mp.act(r, 'shot', n),
      toast: (text, kind) => g.bus.emit('toast', { text, kind }),
      menu: (t, x, items) => g.chat.menu(t, x, items),
      reward: (xp, cash, at) => g.reward(xp, cash, at),
      save: () => g.save(),
      canShoot: () => !g.car && !g.riding && !g.rp.cuffed && g.state.jail <= 0 && g.player.alive,
      fx: (k, at, dir) => g.spawnFx(k, at, dir, k === 'glass' ? 22 : 12),
      knockout: (head) => g.knockSlowmo(head),
    };
  }

  /** Autos im Umkreis (für Kugeln) */
  private nearVehicles(r: number): Vehicle[] {
    const pp = this.player.position;
    const out: Vehicle[] = [];
    const add = (v: Vehicle) => { if (Math.abs(v.position.x - pp.x) < r && Math.abs(v.position.z - pp.z) < r && !out.includes(v)) out.push(v); };
    this.traffic.moving.forEach(add);
    this.traffic.parked.forEach((v) => { if (v.object.visible) add(v); });
    this.police.cars.forEach(add);
    this.mp.vehicles().forEach(add);
    if (this.car) add(this.car);
    return out;
  }

  private workHost(): WorkHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    return {
      scene: g.scene, city: g.city, bus: g.bus,
      get state() { return g.state; },
      get player() { return g.player; },
      get crew() { return g.crew; },
      get rivals() { return g.rivals; },
      reward: (xp, cash, at) => g.reward(xp, cash, at),
      save: () => g.save(),
      get car() { return g.car; },
      get onDuty() { return g.rp.job === 'police' || g.rp.job === 'medic'; },
      spawnWorkCar: (k, c, at, hd) => g.spawnWorkCar(k, c, at, hd),
      sound: (k) => { if (k === 'cash') g.audio.cash(); else if (k === 'bad') g.audio.bad(); else g.audio.click(); },
      menu: (t, x, items) => g.chat.menu(t, x, items),
      setWaypoint: (p, label) => g.setWaypoint(p, label),
    };
  }

  /** Jobcenter-Schalter: Job wählen, Angel kaufen, Schicht beenden */
  openJobcenter(): void {
    const s = this.state;
    const w = this.work;
    const items: MenuItem[] = [];
    if (w.active) {
      const d = WORK_DEFS[w.active];
      items.push({ label: `⏹ ${d.icon} ${d.name} beenden`, danger: true, run: () => w.quit(`${d.name}: Schicht beendet`) });
    }
    for (const id of WORK_IDS) {
      const d = WORK_DEFS[id];
      const lock = workLocked(id, s.level);
      const busy = !!w.active;
      items.push({
        label: `${d.icon} ${d.name}${lock ? ` · 🔒 ${lock}` : ''} – ${d.pay}`,
        disabled: !!lock || (busy && id !== 'fishing'),
        run: () => this.takeWork(id),
      });
    }
    if (!count(s.items, 'rod')) items.push({ label: `🎣 Angel kaufen · ${WORK_PAY.rod} $`, disabled: s.cash < WORK_PAY.rod, run: () => { const e = w.buyRod(); if (e) this.bus.emit('toast', { text: e, kind: 'bad' }); } });
    this.chat.menu('🏢 Jobcenter Solara Bay', `Ehrliche Arbeit, faire Bezahlung. Level ${s.level} · Schichten: ${s.workShifts ?? 0}. Mehr Jobs gibt es mit höherem Level.`, items);
  }

  private takeWork(id: WorkId): void {
    const e = this.work.start(id);
    if (e) { this.bus.emit('toast', { text: e, kind: 'bad' }); return; }
    if (id === 'fishing') {
      const sp = this.work.nearestFishSpot();
      if (sp) this.setWaypoint({ x: sp.x, z: sp.z }, count(this.state.items, 'rod') ? '🎣 GPS zum Angelplatz gesetzt' : `🎣 GPS gesetzt – Angel gibt es hier oder am Fischmarkt (${WORK_PAY.rod} $)`);
      return;
    }
    this.waypoint = null;
    this.save();
  }

  private rpHost(): RpHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const g = this;
    return {
      get state() { return g.state; },
      get player() { return g.player; },
      get mp() { return g.mp; },
      get chat() { return g.chat; },
      get car() { return g.car; },
      get riding() { return g.riding; },
      get indoors() { return !!g.interior; },
      get wanted() { return g.police.level.stars; },
      toast: (text, kind = 'info') => g.bus.emit('toast', { text, kind }),
      reward: (xp, cash, at) => g.reward(xp, cash, at),
      sound: (k) => {
        if (k === 'cash') g.audio.cash();
        else if (k === 'bad') g.audio.bad();
        else if (k === 'radio') g.audio.radioBeep();
        else if (k === 'door') g.audio.door();
        else if (k === 'punch') g.audio.punch();
        else if (k === 'ring') g.audio.ring();
        else if (k === 'sms') g.audio.sms();
        else g.audio.click();
      },
      setWaypoint: (p, label) => g.setWaypoint(p, label),
      setOutfit: (o) => g.player.setOutfit(o),
      dressed: () => { g.wearingAdmin = false; g.refreshDress(); },
      spawnDutyCar: (k, c) => g.spawnDutyCar(k, c),
      board: (r) => g.board(r),
      leaveRide: () => g.leaveRide(),
      giftMenu: (r) => ITEM_IDS.filter((id) => count(g.state.items, id) > 0).map((id) => ({ label: `🎁 ${ITEMS[id].icon} ${ITEMS[id].name} schenken`, run: () => g.giveItem(id, r) })),
      gotGift: (from, n) => {
        const id = itemByIndex(n);
        if (!id) return;
        const it = ITEMS[id];
        if (!addItem(g.state.items, id)) { g.bus.emit('toast', { text: `${from.name} wollte dir ${it.name} geben – dein Rucksack ist voll`, kind: 'bad' }); return; }
        g.bus.emit('toast', { text: `🎁 ${from.name} hat dir ${it.icon} ${it.name} gegeben`, kind: 'good' });
        g.audio.cash();
        g.save();
      },
      get jailed() { return g.state.jail > 0; },
      homeMenu: (r) => g.homeMenu(r),
      homeAct: (from, a, n) => g.homeAct(from, a, n),
      tradeMenu: (r) => g.tradeMenu(r),
      tradeAct: (from, a, n, near) => g.tradeAct(from, a, n, near),
      freed: (by) => g.release(`🔓 ${by} hat dich aus der Haft entlassen.`),
      arrested: (by) => {
        g.onBusted();
        g.bus.emit('toast', { text: `🚔 Festgenommen von ${by}`, kind: 'bad' });
      },
      hitBy: (dmg, from, shot, head) => {
        const pl = g.player;
        // im Auto trifft die Kugel das Blech
        if (shot && g.car) { g.car.health = Math.max(0, g.car.health - dmg / 260); g.rig.addShake(0.1); return; }
        if (g.car || g.riding || !pl.alive) return;
        pl.takeDamage(dmg, from);
        if (!shot) g.audio.punch();
        if (head) g.bus.emit('toast', { text: '💥 Kopftreffer!', kind: 'bad' });
        g.rig.addShake(0.2);
        g.rp.pose = g.rp.cuffed ? 'cuffed' : 'none';
        if (!pl.alive) g.onPlayerKo();
      },
      lineBlocked: (ax, az, bx, bz) => g.walls().blocked(ax, az, bx, bz),
      seizeWeapons: () => g.gun.confiscate(),
      save: () => g.save(),
    };
  }

  /** Spieler für die Handy-App */
  /** Zahl ungelesener Nachrichten am Handy-Knopf */
  private updateSmsBadge(): void {
    const n = this.inbox.unread + this.rp.feed.unread();
    const b = document.getElementById('btn-phone');
    if (!b) return;
    if (n) b.dataset.badge = String(Math.min(n, 9));
    else delete b.dataset.badge;
  }

  private smsApi(): PhoneSms {
    const g = this;
    const online = (id: string) => g.mp.byId(id) ?? null;
    return {
      get unread() { return g.inbox.unread; },
      list: () => {
        const rows = g.inbox.list().map((t) => ({ id: t.id, name: online(t.id)?.name ?? t.name, number: phoneNumber(t.id), online: !!online(t.id), unread: t.unread, last: t.msgs.length ? `${t.msgs[t.msgs.length - 1].me ? 'Du: ' : ''}${t.msgs[t.msgs.length - 1].tx}` : '' }));
        // online Spieler ohne Gespräch als Kontakte dazu
        for (const p of g.phonePlayers()) if (!rows.some((r) => r.id === p.id)) rows.push({ id: p.id, name: p.name, number: phoneNumber(p.id), online: true, unread: 0, last: '' });
        return rows;
      },
      thread: (id) => {
        const r = online(id);
        const t = g.inbox.get(id);
        if (!r && !t) return null;
        return { name: r?.name ?? t!.name, number: phoneNumber(id), online: !!r, msgs: t?.msgs ?? [] };
      },
      send: (id, raw) => {
        const r = online(id);
        if (!r) return 'Nicht erreichbar.';
        const tx = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_TEXT);
        if (!tx) return 'Leere Nachricht.';
        const now = performance.now();
        if (now - g.smsSent < 1200) return 'Nicht so schnell.';
        g.smsSent = now;
        g.mp.pm(r, tx);
        g.inbox.sent(id, r.name, tx, g.tod.clock);
        return null;
      },
      read: (id) => { g.inbox.read(id); g.updateSmsBadge(); },
    };
  }

  private phonePlayers(): PhonePlayer[] {
    const p = this.player.position;
    return [...this.mp.remotes.values()].map((r) => ({
      id: r.id, name: r.name, job: r.state.job, dist: r.shown ? Math.round(r.position.distanceTo(p)) : -1,
      wanted: this.rp.job === 'police' ? r.state.w : 0, muted: r.muted, guest: r.guest, x: r.position.x, z: r.position.z,
    })).sort((a, b) => (a.dist < 0 ? 1e9 : a.dist) - (b.dist < 0 ? 1e9 : b.dist));
  }

  // ---------------------------------------------------------------- Wohnungen

  private ground(): Ground {
    return this.interior ?? this.city;
  }

  /** Wände, die Kugeln aufhalten: draußen die Stadt, drinnen der Raum */
  private walls(): CollisionWorld {
    return (this.interior ?? this.city).collision;
  }

  /** Schwarzblende: Bildschirm abdunkeln, `fn` ausführen, wieder aufblenden */
  private fadeThen(fn: () => void, hold = 120): void {
    if (this.fading) return;
    this.fading = true;
    const el = document.getElementById('fade')!;
    el.classList.add('on');
    setTimeout(() => {
      fn();
      setTimeout(() => { el.classList.remove('on'); this.fading = false; }, hold);
    }, 460);
  }

  /** Wohnung betreten – eigene oder als Gast (`guestKey` = Raum des Gastgebers) */
  private enterHome(def: PropertyDef, guestKey?: string): void {
    this.audio.door();
    this.fadeThen(() => {
      const it = new Interior(def.tier);
      this.home = def;
      this.roomNow = guestKey ?? this.ownRoom(def);
      if (!guestKey) this.guestOf = null;
      this.openInterior(it);
      // Gäste einen Schritt neben den Gastgeber stellen statt in ihn hinein
      if (guestKey) { this.player.position.x += 0.9; this.player.position.z -= 0.9; this.player.update(0.016, it); }
      this.bus.emit('toast', { text: guestKey && this.guestOf ? `Zu Besuch bei ${this.guestOf.name} – ${def.name}` : `Willkommen zu Hause – ${def.name}`, kind: 'good' });
      this.save();
    });
  }

  /** gemeinsamer Teil beim Betreten eines Innenraums */
  private openInterior(it: Interior | PublicInterior | BuildingInterior): void {
    this.scene.add(it.group);
    this.interior = it;
    this.jobs.cancel();
    this.player.position.copy(it.spawn);
    this.player.heading = it.spawnHeading;
    this.player.update(0.016, it);
    for (const c of this.crew) { c.inVehicle = true; c.object.visible = false; }
    this.rig.occluders = it.boxes;
    this.savedRigDist = this.rig.distance;
    this.rig.distance = 4.6;
    this.rig.yaw = 0;
    this.rig.pitch = 0.3;
    this.roomLights.forEach((l, i) => {
      const d = it.lights[i];
      l.intensity = d ? d.intensity : 0;
      if (d) { l.position.copy(d.pos); l.color.copy(d.color); l.distance = d.distance; l.decay = 1.6; }
    });
    document.getElementById('hud')!.classList.add('indoor');
    this.applyTimeOfDay(0);
  }

  /** Innenraum sofort schließen (ohne Blende); danach steht die Figur noch, wo sie war */
  private closeInterior(): void {
    if (!this.interior) return;
    this.interior.dispose();
    this.interior = null;
    this.home = null;
    this.building = null;
    this.visit = null;
    this.roomNow = '';
    for (const l of this.roomLights) l.intensity = 0;
    for (const c of this.crew) { c.inVehicle = false; c.object.visible = true; }
    this.rig.occluders = this.city.buildingBoxes;
    this.rig.distance = this.savedRigDist;
    document.getElementById('hud')!.classList.remove('indoor');
    this.envTimer = 0;
    this.applyTimeOfDay(0);
  }

  /** an einem Punkt der Stadt wieder auftauchen (Blickrichtung `heading`) */
  private placeOutside(at: THREE.Vector3, heading: number): void {
    this.player.position.copy(at);
    this.player.heading = heading;
    this.player.update(0.016, this.city);
    this.crewSys.regroup(at);
    this.rig.yaw = heading + Math.PI;
  }

  private exitHome(): void {
    const def = this.home;
    if (!def || !this.interior) return;
    this.audio.door();
    this.fadeThen(() => {
      this.closeInterior();
      this.placeOutside(def.door, def.heading);
    });
  }

  // ---------------------------------------------------------------- Läden, Bars, Häuser, Motels

  /** Gäste/Kundschaft je Raum nach Grafikstufe */
  private static readonly ROOM_PEOPLE: Record<QualityLevel, number> = { low: 2, medium: 4, high: 6, ultra: 8 };

  private doorAction(d: BuildingDoor): { label: string; run: () => void } {
    if (d.type === 'home') return { label: `Bei ${d.name} klingeln`, run: () => this.ringDoor(d) };
    if (d.type === 'motel') return { label: `${d.name} · 40 $`, run: () => this.enterDoor(d) };
    return { label: `${d.name} betreten`, run: () => this.enterDoor(d) };
  }

  private ringDoor(d: BuildingDoor): void {
    const h = this.tod.hours % 24;
    this.audio.click();
    if (h >= 23 || h < 7) {
      this.bus.emit('toast', { text: `🔔 Bei ${d.name} bleibt alles dunkel – die schlafen schon.`, kind: 'info' });
      return;
    }
    this.bus.emit('toast', { text: `🔔 ${d.name} öffnet die Tür …`, kind: 'info' });
    setTimeout(() => { if (!this.interior && this.player.position.distanceTo(d.out) < 4) this.enterDoor(d); }, 900);
  }

  /** Gebäude betreten (`level` = Etage; Treppe und Aufzug wechseln sie ohne Rausgehen) */
  private enterDoor(d: BuildingDoor, level = 0): void {
    const inside = this.visit === d && !!this.interior;
    if (d.type === 'motel' && !inside) {
      if (this.state.cash < 40) { this.bus.emit('toast', { text: 'Ein Motelzimmer kostet 40 $ pro Nacht.', kind: 'bad' }); return; }
      this.state.cash -= 40;
      this.audio.cash();
    }
    this.audio.door();
    this.fadeThen(() => {
      if (inside) this.closeInterior();
      const it = new BuildingInterior(d, Game.ROOM_PEOPLE[this.quality], this.tod.hours, level, () => (this.tod.hours % 24) * 60);
      this.visit = d;
      this.roomNow = 'b_' + d.id + (level ? '_' + level : '');
      this.openInterior(it);
      if (inside) {
        this.bus.emit('toast', { text: level === 0 ? (d.type === 'office' ? 'Erdgeschoss · Empfang' : 'Erdgeschoss') : d.type === 'office' ? `${level}. OG · ${companyName(d.id, level)}` : 'Obergeschoss', kind: 'info' });
        return;
      }
      const g = GREETING[d.type];
      const line = g[Math.floor(Math.random() * g.length)];
      if (line) this.chat.add('sys', ` ${line}`, `💬 ${it.clerkName}`);
      this.bus.emit('toast', { text: d.type === 'motel' ? `🛏️ ${d.name} – für heute Nacht deins` : `${d.name}`, kind: 'info' });
    });
  }

  /** Leute im aktuellen Raum (Gebäude, Revier, Klinik, Jobcenter) */
  private roomCrowd(): Crowd | null {
    const it = this.interior;
    return it instanceof BuildingInterior || it instanceof PublicInterior ? it.crowd : null;
  }

  /** Figuren, die man angreifen kann: drinnen die Leute im Raum, draußen Passanten und Leute an Bänken/Tischen */
  private bystanders(): Character[] {
    const c = this.roomCrowd();
    if (this.interior) return c ? c.targets : [];
    return [...this.peds.characters, ...this.hangouts.characters];
  }

  /** Gewalt bei `at`: drinnen flieht der Raum, draußen die Straße */
  private panicAt(at: THREE.Vector3, r: number): void {
    const c = this.roomCrowd();
    if (this.interior) { c?.alarm(at); return; }
    this.peds.panic(at, r); // ruft auch Bänke/Tische und Vögel auf
  }

  /** mit einer Figur im Raum reden */
  private talkTo(c: Crowd, n: { ch: Character; role: 'staff' | 'guest' }): void {
    this.audio.click();
    const npc = c.npcs.find((x) => x.ch === n.ch);
    if (npc) c.talk(npc, 7);
    this.player.faceTowards(n.ch.position);
    const type = this.visit?.type ?? (this.building ?? 'home');
    const line = chatLine(type, n.role, this.tod.hours % 24, this.state.playerName, Math.floor(Math.random() * 1e9));
    this.chat.add('sys', ` ${line}`, `💬 ${n.ch.name.split(' · ')[0]}`);
  }

  private exitVisit(): void {
    const d = this.visit;
    if (!d || !this.interior) return;
    this.audio.door();
    this.fadeThen(() => {
      this.closeInterior();
      this.placeOutside(d.out.clone(), d.heading);
    });
  }

  private sitDown(q: { pos: THREE.Vector3; yaw?: number }): void {
    this.player.position.set(q.pos.x, this.player.position.y, q.pos.z);
    this.player.heading = q.yaw ?? 0;
    this.rp.command({ kind: 'emote', pose: 'sit' });
  }

  private visitAction(d: BuildingDoor, q: { kind: InteriorPointKind; pos: THREE.Vector3; yaw?: number; tag?: string }): { label: string; run: () => void } | null {
    const it = this.interior instanceof BuildingInterior ? this.interior : null;
    const lvl = it?.level ?? 0;
    switch (q.kind) {
      case 'stairs': return { label: lvl === 0 ? 'Nach oben' : 'Nach unten', run: () => this.enterDoor(d, lvl === 0 ? 1 : 0) };
      case 'elevator': return { label: '🛗 Aufzug', run: () => this.elevatorMenu(d, it?.floors ?? 1, lvl) };
      case 'exit': return { label: d.type === 'home' ? 'Haus verlassen' : 'Nach draußen', run: () => this.exitVisit() };
      case 'seat': return this.rp.pose === 'sit' ? null : { label: 'Hinsetzen', run: () => this.sitDown(q) };
      case 'tv': return { label: 'Fernsehen', run: () => this.watchTv() };
      case 'bed': return { label: 'Schlafen', run: () => this.sleep() };
      case 'board':
        if (d.type === 'bank') {
          if (q.tag === 'vault') {
            const spot = d.rob ? this.city.robSpots.find((r) => r.id === d.rob) : undefined;
            return spot && this.rp.job !== 'police' ? { label: `🔐 ${this.robbery.label(spot)}`, run: () => this.robbery.act(spot) } : null;
          }
          return { label: 'Geldautomat', run: () => { this.audio.click(); this.bus.emit('toast', { text: `🏧 Bargeld: ${this.state.cash.toLocaleString('de-DE')} $ – Abheben kostet hier 3 $ Gebühr. Lieber nicht.`, kind: 'info' }); } };
        }
        return null;
      case 'desk': return { label: this.counterLabel(d), run: () => this.counterMenu(d) };
      default: return null;
    }
  }

  /** Aufzug: Etage wählen */
  private elevatorMenu(d: BuildingDoor, floors: number, now: number): void {
    this.audio.click();
    const items: MenuItem[] = [];
    for (let L = 0; L < floors; L++) {
      items.push({
        label: L === 0 ? 'EG · Empfang' : `${L}. OG · ${companyName(d.id, L)}`,
        disabled: L === now,
        run: () => this.enterDoor(d, L),
      });
    }
    this.chat.menu('🛗 Aufzug', `${d.name} · ${floors - 1} Etagen über dem Empfang`, items);
  }

  private counterLabel(d: BuildingDoor): string {
    switch (d.type) {
      case 'home': return 'Plaudern';
      case 'office': return 'Empfang';
      case 'bank': return 'Schalter';
      case 'barber': return 'Neuer Haarschnitt';
      case 'boutique': return 'Anprobieren';
      case 'laundry': return 'Wäsche waschen';
      default: return 'Theke';
    }
  }

  private counterMenu(d: BuildingDoor): void {
    const it = this.interior instanceof BuildingInterior ? this.interior : null;
    const who = it?.clerkName ?? d.name;
    const s = this.state;
    const spot = d.rob ? this.city.robSpots.find((r) => r.id === d.rob) : undefined;
    const sell = (ids: ItemId[]) => ids.map((id) => {
      const itm = ITEMS[id];
      const full = count(s.items, id) >= MAX_STACK;
      return { label: `${itm.icon} ${itm.name} · ${itm.price} $${full ? ' (voll)' : ''}`, disabled: s.cash < itm.price || full, run: () => { this.buy(id); this.counterMenu(d); } };
    });
    const say = (lines: string[]) => () => { this.chat.add('sys', ` ${lines[Math.floor(Math.random() * lines.length)]}`, `💬 ${who}`); };
    let items: MenuItem[] = [];
    const sub = `${d.name} · Bargeld ${s.cash.toLocaleString('de-DE')} $`;
    switch (d.type) {
      case 'market': case 'liquor': case 'pawn':
        if (spot) { this.openShop(spot); return; }
        items = sell(d.type === 'pawn' ? ['lockpick', 'boombox', 'rod'] : ['drink', 'burger', 'beer', 'coffee']);
        break;
      case 'cafe': items = sell(['coffee', 'drink', 'burger']); break;
      case 'bar': items = sell(['beer', 'cocktail', 'drink']); break;
      case 'diner': items = sell(['burger', 'coffee', 'drink', 'beer']); break;
      case 'pharmacy': items = sell(['medkit', 'drink']); break;
      case 'florist': items = sell(['flowers']); break;
      case 'electronics': items = sell(['boombox']); break;
      case 'jeweler':
        items = [{ label: '💍 Schmuck anprobieren (Aussehen)', run: () => this.openCreator() }];
        break;
      case 'barber': case 'boutique':
        this.openCreator();
        return;
      case 'laundry':
        items = [{ label: '🧺 Waschen & trocknen · 5 $', disabled: s.cash < 5, run: () => { s.cash -= 5; this.audio.cash(); this.bus.emit('toast', { text: '🧺 Frisch gewaschen – riecht nach Meeresbrise.', kind: 'good' }); } }];
        break;
      case 'gun': this.gun.openShop(); return;
      case 'bank':
        items = [{ label: '💬 Nach einem Kredit fragen', run: say(['Mit Ihrer Bonität? Leider nein.', 'Kommen Sie mit drei Gehaltsnachweisen wieder.', 'Unser Kreditberater ist gerade in der Mittagspause.']) }];
        break;
      case 'office':
        items = [
          { label: '💬 Nach einem Termin fragen', run: say(['Herr Direktor ist in einem Meeting.', 'Der nächste freie Termin ist in drei Wochen.', 'Bitte warten Sie dort drüben, man holt Sie ab.']) },
          { label: '☕ Kaffee aus dem Automaten · gratis', run: () => { if (addItem(s.items, 'coffee')) { this.bus.emit('toast', { text: '☕ Kaffee mitgenommen', kind: 'good' }); this.save(); } } },
        ];
        break;
      case 'home':
        items = [
          { label: '💬 Plaudern', run: say(['Die Nachbarn haben schon wieder ein neues Auto …', 'Hast du gehört? Unten am Strand soll heute Abend eine Party steigen.', 'Bei uns ist es ruhig – genau so, wie wir’s mögen.', 'Der Bus kommt hier auch nie pünktlich.', 'Willst du was trinken? Wir haben Limo im Kühlschrank.', 'Pass auf dich auf da draußen, die Gangs werden frecher.']) },
          { label: '🥤 Glas Limo nehmen', run: () => { this.player.heal(25); this.bus.emit('toast', { text: '🥤 Danke! (+25 Leben)', kind: 'good' }); } },
          { label: '👋 Verabschieden', run: () => this.exitVisit() },
        ];
        break;
      default: break;
    }
    if (spot && this.rp.job !== 'police') items.push({ label: `🔫 ${this.robbery.label(spot)}`, danger: true, run: () => this.robbery.act(spot) });
    this.chat.menu(`💬 ${who}`, sub, items);
  }

  // ---------------------------------------------------------------- Revier & Krankenhaus

  /** Anlaufstelle, durch die man das Revier/die Praxis betreten hat */
  private buildingSvc: Service | null = null;

  private enterBuilding(kind: BuildingKind, svc: Service): void {
    if (kind === 'police' && this.police.active && this.rp.job !== 'police') {
      this.bus.emit('toast', { text: 'Mit Fahndung ins Revier? Lieber nicht …', kind: 'bad' });
      return;
    }
    this.audio.door();
    this.fadeThen(() => {
      this.building = kind;
      this.buildingSvc = svc;
      // jede Stadt hat ihren eigenen Raum (Spieler in Palmvale treffen sich nicht mit denen in Solara)
      this.roomNow = BUILDING_ROOM[kind] + (svc.town === 'solara' ? '' : '_' + svc.town);
      const style = svc.town === 'palmvale' ? 'suburb' : svc.town === 'sierra' ? 'desert' : 'city';
      this.openInterior(new PublicInterior(kind, style, svc.name, Game.ROOM_PEOPLE[this.quality]));
      this.bus.emit('toast', { text: `${svc.name} – am Empfang wird dir geholfen`, kind: 'info' });
    });
  }

  private exitBuilding(): void {
    const kind = this.building;
    if (!kind || !this.interior) return;
    this.audio.door();
    this.fadeThen(() => {
      this.closeInterior();
      // ein Stück vor die Tür, Blick zur Straße
      const svc = this.buildingSvc ?? this.city.nearestService(kind, this.player.position.x, this.player.position.z);
      this.placeOutside(svc.pos.clone(), svc.heading);
    });
  }

  private wearingAdmin = false;
  /** Admin-Anzug an/aus, wenn sich Rolle oder Einstellung geändert haben (nur außerhalb des Dienstes) */
  private refreshDress(): void {
    if (this.rp.job !== 'civ') return;
    const want = this.adminSkin && this.mp.staff.admin;
    if (want === this.wearingAdmin) return;
    this.wearingAdmin = want;
    this.player.setOutfit(this.wornOutfit());
  }

  /** was die Figur gerade trägt: Uniform im Dienst, Admin-Anzug, sonst eigene Kleidung */
  private wornOutfit(): Outfit {
    const base = this.state.outfit ?? defaultOutfit();
    const def = JOB_DEFS[this.rp.job];
    if (this.rp.job !== 'civ' && def.uniform) return def.uniform(base);
    if (this.adminSkin && this.mp.staff.admin) return adminOutfit(base);
    return base;
  }

  private staffApi(): PhoneStaff {
    const g = this;
    const st = () => g.mp.staff;
    return {
      get admin() { return st().admin; },
      get kind() { return st().kind; },
      myRole: () => st().myRole(),
      myApp: () => st().myApp(),
      mayWork: (j) => g.mp.mayWork(j),
      apps: () => st().apps(),
      staff: () => st().staff(),
      players: () => [...g.mp.remotes.values()].filter((r) => r.state.u).map((r) => ({
        id: r.id, uid: r.state.u, name: r.name, verified: st().verify(r.state.u, r.id) === true, role: st().roleOf(r.state.u), admin: r.admin,
      })),
      decide: (uid, ok) => {
        const app = st().apps().find((a) => a.uid === uid);
        return app ? st().decide(app, ok) : Promise.resolve('Bewerbung nicht gefunden');
      },
      grant: (uid, name, job) => st().grant(uid, name, job),
      revoke: (uid) => st().revoke(uid),
      teleport: (id) => {
        const r = g.mp.byId(id);
        if (!r || !st().admin) return 'Nicht gefunden';
        if (g.car || g.riding) return 'Erst aussteigen';
        if (g.interior) return 'Erst nach draußen gehen';
        if (!r.shown || r.state.in) return `${r.name} ist gerade drinnen`;
        const p = r.car ? r.car.position : r.char.position;
        g.fadeThen(() => {
          g.player.position.set(p.x + 1.5, p.y, p.z + 1.5);
          g.player.update(0.016, g.city);
          g.crewSys.regroup(g.player.position);
          g.bus.emit('toast', { text: `📍 Bei ${r.name}`, kind: 'info' });
        });
        return null;
      },
      get adminSkin() { return g.adminSkin; },
      toggleAdminSkin: () => {
        g.adminSkin = !g.adminSkin;
        try { localStorage.setItem('crew-empire-admin-skin', g.adminSkin ? '1' : '0'); } catch { /* egal */ }
        if (g.rp.job === 'civ') g.refreshDress();
        else g.bus.emit('toast', { text: 'Admin-Anzug gilt außerhalb des Dienstes', kind: 'info' });
      },
      gpsStation: (j) => {
        const sv = g.city.nearestService(j === 'police' ? 'police' : 'hospital', g.player.position.x, g.player.position.z);
        g.setWaypoint({ x: sv.pos.x, z: sv.pos.z }, `GPS: ${sv.name} – Empfang`);
      },
      get adminKey() { return adminKey(); },
      setAdminKey: (k) => { saveAdminKey(k); void g.mp.restart(); },
    };
  }

  private buildingAction(kind: BuildingKind, k: InteriorPointKind): { label: string; run: () => void } | null {
    if (kind === 'jobcenter') {
      if (k === 'exit') return { label: 'Gebäude verlassen', run: () => this.exitBuilding() };
      if (k === 'desk') return { label: 'Info-Schalter: Jobs & Schichten', run: () => this.openJobcenter() };
      if (k === 'board') return { label: 'Stellenangebote lesen', run: () => this.openJobcenter() };
      return null;
    }
    const job: StaffJob = kind === 'police' ? 'police' : 'medic';
    switch (k) {
      case 'exit': return { label: 'Gebäude verlassen', run: () => this.exitBuilding() };
      case 'desk': return { label: kind === 'police' ? 'Empfang: Hilfe & Bewerbung' : 'Empfang: Hilfe & Behandlung', run: () => this.openDesk(kind) };
      case 'locker': return { label: this.rp.job === job ? 'Dienst beenden' : 'Dienst antreten', run: () => this.lockerDuty(job) };
      case 'bed': return { label: `Behandeln lassen (${TREAT_COST} $)`, run: () => this.treat() };
      case 'board': return { label: 'Aushang lesen', run: () => this.deskHelp(kind) };
      default: return null;
    }
  }

  /** Anlaufstelle am Empfang */
  private openDesk(kind: BuildingKind): void {
    const job: StaffJob = kind === 'police' ? 'police' : 'medic';
    const st = this.mp.staff;
    const role = st.myRole();
    const app = st.myApp();
    const items: MenuItem[] = [];
    if (kind === 'hospital') items.push({ label: `🩹 Behandeln lassen (${TREAT_COST} $)`, run: () => this.treat() });
    if (kind === 'police' && this.police.level.stars > 0 && this.rp.job !== 'police') items.push({ label: '🙌 Mich stellen (halbe Haftzeit)', danger: true, run: () => this.surrender() });
    items.push({ label: kind === 'police' ? '🚨 Anzeige erstatten' : '🚑 Sanitäter rufen', run: () => this.reportAt(kind) });
    if (st.admin) items.push({ label: '⚑ Du bist Admin – Bewerbungen: Handy → Admin', run: () => this.phone.openPhone('admin') });
    else if (role === job) items.push({ label: `✅ Du gehörst zu: ${JOB_TITLE[job]} – Dienst am Spind`, disabled: true, run: () => { /* Info */ } });
    else if (app && app.job === job && app.status === 'open') items.push({ label: '⏳ Deine Bewerbung wird geprüft …', disabled: true, run: () => { /* Info */ } });
    else items.push({ label: `📝 ${app?.job === job && app.status === 'rejected' ? 'Neu bewerben' : 'Bewerben'}: ${JOB_TITLE[job]}`, run: () => this.applyForm(job) });
    items.push({ label: '❓ Hilfe & Infos', run: () => this.deskHelp(kind) });
    const clerk = this.interior instanceof PublicInterior ? this.interior.clerk.name : 'Empfang';
    const greet = app?.job === job && app.status === 'rejected' && !role ? 'Deine letzte Bewerbung wurde leider abgelehnt.' : 'Wie kann ich helfen?';
    this.chat.menu(clerk, `${this.buildingSvc?.name ?? BUILDING_NAME[kind]} · ${greet}`, items);
  }

  private applyForm(job: StaffJob): void {
    openForm({
      title: `Bewerbung: ${JOB_TITLE[job]}`,
      intro: 'Beantworte die Fragen ehrlich und in ganzen Sätzen. Der Admin liest deine Antworten und nimmt an oder lehnt ab – du bekommst eine Nachricht.',
      fields: QUESTIONS[job].map((q) => ({ label: q, max: MAX_ANSWER, lines: 3 })),
      submit: 'Bewerbung abschicken',
      onSubmit: async (v) => {
        if (!answersComplete(v)) return 'Bitte alle Fragen beantworten (jeweils ein paar Wörter).';
        const err = await this.mp.staff.apply(job, this.state.playerName, v);
        if (err) return err;
        this.bus.emit('toast', { text: '📝 Bewerbung abgeschickt – du bekommst Bescheid', kind: 'good' });
        return null;
      },
    }, () => this.audio.click());
  }

  /** Anzeige (Polizei) bzw. Sanitäter rufen: geht als Notruf mit dem Standort des Gebäudes raus */
  private reportAt(kind: BuildingKind): void {
    openForm({
      title: kind === 'police' ? 'Anzeige erstatten' : 'Sanitäter rufen',
      intro: kind === 'police' ? 'Was ist passiert, wer war es, wo? Die Anzeige geht als Notruf an alle Beamten im Dienst.' : 'Wer braucht Hilfe? Sanitäter im Dienst bekommen den Notruf mit dem Standort der Klinik.',
      fields: [{ label: kind === 'police' ? 'Sachverhalt' : 'Was ist los?', max: 160, lines: 3, placeholder: kind === 'police' ? 'z. B. Mein Auto wurde am Strand gestohlen …' : 'z. B. Freund liegt bewusstlos vor der Klinik …' }],
      submit: 'Absenden',
      onSubmit: (v) => {
        const tx = v[0].replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 160);
        if (tx.length < 3) return 'Bitte kurz beschreiben, worum es geht.';
        const msg = kind === 'police' ? `[Anzeige] ${tx}` : `[Klinik] ${tx}`;
        this.chat.add('call', `: ${msg}`, `📞 NOTRUF von ${this.state.playerName}`);
        this.mp.chat('call', msg, (this.buildingSvc ?? this.city.nearestService(kind, this.player.position.x, this.player.position.z)).pos);
        const on = [...this.mp.remotes.values()].filter((r) => r.state.job === (kind === 'police' ? 'police' : 'medic')).length;
        this.bus.emit('toast', { text: on ? `Weitergeleitet an ${on} im Dienst` : 'Aufgenommen – gerade ist niemand im Dienst', kind: on ? 'good' : 'info' });
        return null;
      },
    }, () => this.audio.click());
  }

  private deskHelp(kind: BuildingKind): void {
    const text = kind === 'police'
      ? '• Polizist wird man nur per Bewerbung hier am Empfang. Der Admin liest deine Antworten und nimmt an oder lehnt ab.\n'
        + '• Angenommen? Dann am Spind (hinten rechts) Dienst antreten – Uniform an, Streifenwagen über Handy → Dienst.\n'
        + '• Notruf von überall: /notruf Text – Polizei & Sanitäter sehen deinen Standort.\n'
        + '• Wer gesucht wird, kann sich hier stellen: nur die halbe Haftzeit.\n'
        + '• Anzeigen gehen als Notruf an alle Beamten im Dienst.'
      : '• Verletzt? Am Empfang oder am Bett behandeln lassen – volle Gesundheit für ' + TREAT_COST + ' $ (ohne Geld zahlt die Klinik).\n'
        + '• Sanitäter wird man nur per Bewerbung hier am Empfang. Der Admin entscheidet.\n'
        + '• Angenommen? Am Spind Dienst antreten, Rettungswagen über Handy → Dienst.\n'
        + '• Bewusstlose Spieler bekommen von Sanitätern Erste Hilfe (Spielermenü).\n'
        + '• Notruf von überall: /notruf Text';
    openForm({ title: kind === 'police' ? 'Aushang: Polizei Solara Bay' : 'Aushang: St. Solara Klinik', intro: text, fields: [], submit: 'Verstanden', onSubmit: () => null }, () => this.audio.click());
  }

  private lockerDuty(job: StaffJob): void {
    if (this.rp.job === job) { this.rp.setJob('civ'); return; }
    if (!this.mp.mayWork(job)) {
      this.bus.emit('toast', { text: `Nur für Personal – bewirb dich am Empfang als ${JOB_TITLE[job]}.`, kind: 'bad' });
      return;
    }
    this.rp.setJob(job);
  }

  private treat(): void {
    const pl = this.player;
    if (pl.hp >= pl.maxHp - 0.5) { this.bus.emit('toast', { text: 'Dir fehlt nichts – gute Besserung trotzdem!', kind: 'info' }); return; }
    const pay = this.state.cash >= TREAT_COST ? TREAT_COST : 0;
    this.fadeThen(() => {
      this.state.cash -= pay;
      pl.heal(pl.maxHp);
      this.lastHp = pl.hp;
      this.audio.cash();
      this.bus.emit('toast', { text: pay ? `Behandelt – ${pay} $ bezahlt` : 'Behandelt – die Klinik übernimmt die Kosten', kind: 'good' });
      this.save();
    }, 500);
  }

  /** sich im Revier stellen: Fahndung weg, halbe Haftzeit */
  private surrender(): void {
    const stars = Math.max(1, this.police.level.stars);
    this.fadeThen(() => {
      this.police.clear();
      this.state.jailStars = stars;
      this.state.jail = Math.max(10, Math.round(jailTime(stars) * 0.5));
      this.toJail();
      this.bus.emit('toast', { text: `Gestellt – ${Math.round(this.state.jail)} s Haft statt ${Math.round(jailTime(stars))} s`, kind: 'info' });
      this.save();
    }, 400);
  }

  private sleep(): void {
    if (this.mp.online) {
      this.fadeThen(() => {
        this.player.hp = this.player.maxHp;
        this.bus.emit('toast', { text: 'Ausgeruht – im Mehrspieler läuft die Uhr für alle gleich', kind: 'good' });
      }, 600);
      return;
    }
    this.fadeThen(() => {
      const h = this.tod.hours;
      const day = h >= 6 && h < 16.5;
      this.tod.hours = day ? 17.3 : 8;
      this.tod.compute();
      this.envTimer = 0;
      this.player.hp = this.player.maxHp;
      this.save();
      this.bus.emit('toast', { text: day ? 'Ausgeschlafen – goldene Stunde 🌅' : 'Guten Morgen, Solara Bay ☀️', kind: 'good' });
    }, 900);
  }

  private watchTv(): void {
    const news = [
      'Bay News: Rekordhitze an der Promenade – 34 Grad im Schatten',
      'Polizei warnt vor illegalen Straßenrennen auf dem Ocean Drive',
      'Neon Motors: Unterbodenneon jetzt in sieben Farben',
      'Wetter: Morgen wieder Sonne satt über Solara Bay',
      'Immobilienpreise in Downtown steigen weiter',
      'Gerücht: Gangs streiten um Reviere im Norden der Stadt',
      'Bay FM 88.4 sucht den Sommerhit des Jahres',
      'Taxifahrer berichten von Rekord-Trinkgeldern',
    ];
    this.audio.click();
    this.bus.emit('toast', { text: `📺 ${news[Math.floor(Math.random() * news.length)]}`, kind: 'info' });
  }

  // ---------------------------------------------------------------- Tuning

  // ---------------------------------------------------------------- Tanken

  private fuelWarned = 0;
  private pumpLatch = false;
  private pumpStop = 0;

  /** nächste Zapfsäule (Haltepunkt) */
  private nearestPump(x: number, z: number): { x: number; z: number; station: string; d: number } | null {
    let best: { x: number; z: number; station: string; d: number } | null = null;
    for (const p of this.city.pumps) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (!best || d < best.d) best = { ...p, d };
    }
    return best;
  }

  /** Verbrauch, Warnungen und Halt an der Zapfsäule */
  private updateFuel(dt: number, v: Vehicle): void {
    if (!v.fleet && v.kind !== 'police') v.fuel = burn(v.fuel, v.speed * dt);
    if (v.owned && v.ownedIndex >= 0) {
      const data = this.state.ownedVehicles[v.ownedIndex];
      if (data) data.fuel = v.fuel;
    }
    if (v.fleet || v.kind === 'police') return;
    const pump = this.nearestPump(v.position.x, v.position.z);
    if (v.fuel > FUEL_LOW) this.fuelWarned = 0;
    else if (pump && this.fuelWarned < 1 && v.fuel > 0) {
      this.fuelWarned = 1;
      this.bus.emit('toast', { text: `⛽ Tank fast leer – ${pump.station} ist ${Math.round(pump.d)} m entfernt`, kind: 'bad' });
    } else if (pump && this.fuelWarned < 2 && v.fuel <= 0) {
      this.fuelWarned = 2;
      this.setWaypoint({ x: pump.x, z: pump.z }, `⛽ GPS: ${pump.station}`);
      this.bus.emit('toast', { text: '⛽ Tank leer! Nur noch Schritttempo – GPS zur nächsten Tankstelle', kind: 'bad' });
    }
    // an der Zapfsäule anhalten → Tankmenü
    if (!pump || pump.d > 8) this.pumpLatch = false;
    if (pump && !this.pumpLatch && pump.d < 3.2 && Math.abs(v.speed) < 1) {
      this.pumpStop += dt;
      if (this.pumpStop > 0.5) { this.pumpLatch = true; this.pumpStop = 0; this.openPump(v, pump.station); }
    } else this.pumpStop = 0;
  }

  private openPump(v: Vehicle, station: string): void {
    const tank = tankOf(v.kind);
    const pct = Math.round(v.fuel * 100);
    const hour = Math.floor(this.tod.hours);
    const grades = gradesFor(tank.engine);
    if (v.fuel >= 0.995) {
      this.chat.menu(station, `Tank: ${pct} % · ${tank.liters} l`, [{ label: '✅ Der Tank ist voll', disabled: true, run: () => { /* Info */ } }]);
      return;
    }
    const sorts: MenuItem[] = grades.map((g) => {
      const pl = pricePerLiter(g, station, hour);
      const full = fillCost(v.fuel, 1, tank.liters, pl);
      return { label: `⛽ ${GRADE_NAME[g]} · ${pl.toFixed(2).replace('.', ',')} $/l · voll ${full} $`, run: () => this.pumpAmount(v, station, g, pl) };
    });
    const other: FuelGrade[] = (['super', 'plus', 'diesel'] as FuelGrade[]).filter((g) => !grades.includes(g));
    const note = tank.engine === 'diesel' ? 'Dieser Wagen fährt Diesel' : 'Benziner – Super Plus gibt etwas mehr Leistung';
    for (const g of other) sorts.push({ label: `🚫 ${GRADE_NAME[g]} (passt nicht)`, disabled: true, run: () => { /* falsche Sorte */ } });
    this.chat.menu(station, `Tank: ${pct} % von ${tank.liters} l · ${note}`, sorts);
  }

  private pumpAmount(v: Vehicle, station: string, grade: FuelGrade, pl: number): void {
    const tank = tankOf(v.kind);
    const pay = (target: number) => {
      const cost = fillCost(v.fuel, target, tank.liters, pl);
      if (cost <= 0 || cost > this.state.cash) return;
      const liters = litersTo(v.fuel, target, tank.liters);
      this.state.cash -= cost;
      v.plus = mixPlus(v.fuel, v.plus, target, grade);
      v.fuel = target;
      if (v.owned && v.ownedIndex >= 0) {
        const data = this.state.ownedVehicles[v.ownedIndex];
        if (data) { data.fuel = v.fuel; data.plus = v.plus; }
      }
      this.fuelWarned = 0;
      this.audio.cash();
      this.bus.emit('toast', { text: `⛽ ${liters.toFixed(1).replace('.', ',')} l ${GRADE_NAME[grade]} für ${cost} $ – Tank ${Math.round(target * 100)} %`, kind: 'good' });
      this.save();
    };
    const full = fillCost(v.fuel, 1, tank.liters, pl);
    const items: MenuItem[] = [{ label: `Volltanken · ${full} $`, disabled: full > this.state.cash, run: () => pay(1) }];
    for (const amt of [10, 20, 40]) {
      if (amt >= full) continue;
      items.push({ label: `Für ${amt} $ tanken`, disabled: amt > this.state.cash, run: () => pay(affordable(v.fuel, amt, tank.liters, pl)) });
    }
    if (full > this.state.cash && this.state.cash > 0) items.push({ label: `Für alles Geld tanken (${this.state.cash} $)`, run: () => pay(affordable(v.fuel, this.state.cash, tank.liters, pl)) });
    this.chat.menu(`${station} · ${GRADE_NAME[grade]}`, `${pl.toFixed(2).replace('.', ',')} $ je Liter · Tank ${Math.round(v.fuel * 100)} %`, items);
  }

  private checkTuningZone(dt: number): void {
    const v = this.car;
    if (!v || this.tuning.isOpen) { this.tuningStop = 0; return; }
    const tp = this.city.nearestService('tuning', v.position.x, v.position.z).pos;
    const d = Math.hypot(v.position.x - tp.x, v.position.z - tp.z);
    if (d > 9) this.tuningLatch = false;
    if (!this.tuningLatch && d < 3.6 && Math.abs(v.speed) < 1.5) {
      this.tuningStop += dt;
      if (this.tuningStop > 0.4) {
        this.tuningLatch = true;
        this.tuningStop = 0;
        this.hud.show(false);
        this.showT = 0;
        this.tuning.open(v, v.owned, this.state.cash);
        this.audio.door();
      }
    } else this.tuningStop = 0;
  }

  private onTuningPaid(r: TuningResult): void {
    const v = this.car;
    if (!v) return;
    this.state.cash -= r.cost;
    v.applyTune(r.tune);
    if (r.repaired) v.health = 1;
    if (v.owned && v.ownedIndex >= 0) {
      const data = this.state.ownedVehicles[v.ownedIndex];
      if (data) { data.tune = r.tune; data.color = r.tune.color; }
    }
    this.audio.cash();
    if (r.repainted && this.police.active) {
      const seen = this.police.units.some((u) => u.car.position.distanceTo(v.position) < 45);
      if (!seen) {
        this.police.clear();
        this.bus.emit('toast', { text: 'Neu lackiert – die Polizei sucht jetzt ein anderes Auto', kind: 'good' });
      } else this.bus.emit('toast', { text: 'Die Polizei hat dich beim Lackieren gesehen!', kind: 'bad' });
    }
    this.bus.emit('toast', { text: r.repaired && r.cost === 0 ? 'Repariert' : 'Viel Spaß mit dem neuen Look! 🔧', kind: 'good' });
    this.save();
  }

  private pois(): { x: number; z: number; color: string }[] {
    if (this.interior) return [];
    const list = this.city.properties.map((d) => ({ x: d.door.x, z: d.door.z, color: this.properties.owned(d.id) ? '#55ff9a' : '#ffffff' }));
    for (const sv of this.city.services) {
      if (sv.kind === 'tuning') list.push({ x: sv.pos.x, z: sv.pos.z, color: '#ff3d8b' });
      else if (sv.kind === 'gun') list.push({ x: sv.pos.x, z: sv.pos.z, color: '#ff4b3a' });
      else if (sv.kind === 'police') list.push({ x: sv.pos.x, z: sv.pos.z, color: '#4aa3ff' });
      else if (sv.kind === 'hospital') list.push({ x: sv.pos.x, z: sv.pos.z, color: '#ff5a5a' });
      else list.push({ x: sv.pos.x, z: sv.pos.z, color: '#3dffa8' });
    }
    // Läden zum Ausrauben (gelb; leer = grau) – nicht für Polizei im Dienst
    if (this.rp.job !== 'police') {
      for (const r of this.city.robSpots) list.push({ x: r.x, z: r.z, color: this.robbery.emptyFor(r.id) > 0 ? '#7a7a7a' : r.bank ? '#3dffb0' : '#ffcf3f' });
    }
    return list;
  }

  // ---------------------------------------------------------------- GPS & Handy

  private setWaypoint(p: { x: number; z: number } | null, label?: string): void {
    this.waypoint = p;
    if (label) this.bus.emit('toast', { text: label, kind: p ? 'info' : 'bad' });
  }

  /** Navi-Route (über die Straßen), etwa jede Sekunde neu berechnet */
  readonly gps = { route: [] as { x: number; z: number }[], timer: 0, key: '' };

  private updateGps(dt: number, wp: { x: number; z: number } | null): void {
    const g = this.gps;
    if (!wp) { g.route = []; g.key = ''; return; }
    const p = this.player.position;
    const key = `${Math.round(wp.x)},${Math.round(wp.z)}`;
    g.timer -= dt;
    if (g.timer > 0 && key === g.key) return;
    g.timer = 1;
    g.key = key;
    if (Math.hypot(wp.x - p.x, wp.z - p.z) < 70) { g.route = []; return; }
    const r = this.city.net.route(p.x, p.z, wp.x, wp.z);
    r.pop(); // Ziel selbst zeichnet die Karte
    // erster Knoten hinter uns? → weglassen
    if (r.length >= 2 && Math.hypot(r[1].x - p.x, r[1].z - p.z) < Math.hypot(r[1].x - r[0].x, r[1].z - r[0].z)) r.shift();
    g.route = r.map((v) => ({ x: v.x, z: v.z }));
  }

  private updateWaypoint(dt: number): void {
    const wp = this.taxi.waypoint ?? this.work.waypoint ?? this.waypoint;
    this.updateGps(dt, wp);
    this.waypointMarker.visible = !!wp;
    if (!wp) return;
    this.waypointMarker.position.set(wp.x, 0, wp.z);
    this.waypointMarker.rotation.y += dt;
    // angekommen?
    if (this.waypoint && !this.taxi.waypoint && !this.work.waypoint && Math.hypot(this.player.position.x - this.waypoint.x, this.player.position.z - this.waypoint.z) < 6) {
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
      hour: () => g.tod.hours,
      playerPos: () => g.player.position,
      playerHeading: () => (g.car ? g.car.heading : g.player.heading),
      spots: () => g.turf.spots,
      booths: () => g.jobs.givers.map((x) => x.position),
      crewInfo: () => ({ names: g.crew.map((c) => c.name), capacity: g.crewSys.capacity, nextCost: g.crewSys.nextCost }),
      get waypoint() { return g.taxi.waypoint ?? g.work.waypoint ?? g.waypoint; },
      get gpsRoute() { return g.gps.route; },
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
      benchmark: () => g.startBenchmark(),
      get muted() { return g.audio.muted; },
      setMuted: (m) => g.audio.setMuted(m),
      get radio() { return g.audio.radio; },
      toggleRadio: () => g.toggleRadio(),
      incomeInfo: () => `Einkommen: ${g.turf.incomePerTick()} $ alle ${BALANCE.turf.incomeInterval} s.`,
      properties: () => g.city.properties.map((d) => ({ def: d, owned: g.properties.owned(d.id) })),
      get tuningPoint() { return g.city.nearestService('tuning', g.player.position.x, g.player.position.z).pos; },
      reset: async () => {
        g.running = false;
        await g.cloud?.clear();
        clearState();
        location.reload();
      },
      click: () => g.audio.click(),
      bag: g.bagApi(),
      work: {
        rows: () => WORK_IDS.map((id) => {
          const d = WORK_DEFS[id];
          return { id, icon: d.icon, name: d.name, text: d.text, pay: d.pay, lock: workLocked(id, g.state.level), active: g.work.active === id };
        }),
        get status() { return g.work.objective; },
        get shifts() { return g.state.workShifts ?? 0; },
        quit: () => g.work.quit(),
        gpsCenter: () => g.setWaypoint({ x: g.city.jobcenterPoint.x, z: g.city.jobcenterPoint.z }, '🏢 GPS: Jobcenter'),
        gpsFishing: () => { const sp = g.work.nearestFishSpot(); if (sp) g.setWaypoint({ x: sp.x, z: sp.z }, '🎣 GPS: Angelplatz'); },
      },
      toast: (text) => g.bus.emit('toast', { text, kind: 'bad' }),
      rp: {
        get job() { return g.rp.job; },
        staff: g.staffApi(),
        setJob: (j: JobId) => g.rp.setJob(j),
        dutyCar: () => g.rp.dutyCar(),
        onDuty: (j: JobId) => g.rp.onDuty(j),
        get status() { return g.mp.status; },
        get label() { return g.mp.label; },
        get count() { return g.mp.count; },
        players: () => g.phonePlayers(),
        mute: (id: string) => { const r = g.mp.byId(id); if (r) g.mp.mute(r, !r.muted); },
        call: (text: string) => g.rp.command({ kind: 'chat', ch: 'call', tx: text }),
        get server() { return serverUrl(); },
        setServer: (url: string | null) => {
          const u = url ? normalizeServer(url) : null;
          if (url && !u) return false;
          saveServerUrl(u);
          void g.mp.restart();
          return true;
        },
        openChat: () => g.chat.open(),
        race: () => { g.phone.close(); g.race.command(false); },
        get inCar() { return !!g.car; },
        get cloud(): 'on' | 'read' | 'off' { return g.cloud ? (g.cloud.readOnly ? 'read' : 'on') : 'off'; },
        get board() { return g.cloud?.board ?? null; },
        get boardSlow() { return g.cloud?.boardSlow ?? false; },
        get raceStats() { return g.cloud?.stats ?? null; },
        sms: g.smsApi(),
        dial: (id: string) => { const r = g.mp.byId(id); if (!r) return 'Nicht mehr online.'; const e = g.rp.dial(r); if (!e) g.phone.close(); return e; },
        wire: (id: string, n: number) => { const r = g.mp.byId(id); return r ? g.rp.wire(r, n) : 'Nicht mehr online.'; },
        bills: {
          list: () => g.rp.bills,
          pay: (i: number) => g.rp.payBill(i),
          decline: (i: number) => g.rp.declineBill(i),
        },
        gang: {
          get mine() { return g.state.gang; },
          found: (name: string, color: string) => g.rp.foundGang(name, color),
          leave: () => g.rp.leaveGang(),
          members: () => g.rp.gangMembers().map((r) => ({ id: r.id, name: r.name, leader: r.state.gl })),
        },
        feed: {
          unread: (dark) => g.rp.feed.unread(dark),
          list: (dark) => g.rp.feed.list(dark),
          read: (dark) => { g.rp.feed.read(dark); g.updateSmsBadge(); },
          post: (tx, dark) => g.rp.post(tx, dark),
        },
      },
    };
  }

  // ---------------------------------------------------------------- K.O. & Festnahme

  private objective(): string {
    const p = this.player.position;
    if (this.interior && this.home) return `🏠 ${this.home.name}`;
    if (this.tuning.isOpen) return '';
    if (this.state.jail > 0) return `🔒 Haft · noch ${formatTime(this.state.jail * 1000).replace(/,\d$/, '')} · oder Kaution zahlen`;
    const special = this.robbery.objective ?? this.race.objective;
    if (special) return special;
    const stars = this.police.level.stars;
    if (stars > 0) {
      const hide = this.police.level.hidden;
      return hide > 0.5 ? `🚨 Außer Sicht bleiben … ${Math.max(0, Math.ceil(this.police.level.escapeTime - hide))} s` : '🚨 Hänge die Polizei ab!';
    }
    if (this.taxi.phase === 'pickup') return `🚕 Fahrgast abholen · ${Math.round(this.taxi.waypoint!.distanceTo(p))} m`;
    if (this.taxi.phase === 'ride') return `🚕 Zum Ziel: ${Math.round(this.taxi.target.distanceTo(p))} m · ${Math.max(0, Math.ceil(this.taxi.timer))} s`;
    const work = this.work.objective;
    if (work) {
      const wp = this.work.waypoint;
      return wp && this.work.fishPhase === 'none' ? `${work} · ${Math.round(Math.hypot(wp.x - p.x, wp.z - p.z))} m` : work;
    }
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
    this.gun.reset();
    if (this.police.active) { this.onBusted(); return; }
    this.koTimer = 0;
    this.koReason = 'ko';
    this.rp.pose = 'none';
    if (this.rp.shouldWaitForMedic()) {
      this.rp.goDown();
      this.showKo('BEWUSSTLOS', 'Ein Sanitäter wurde gerufen … (max. 90 s)');
      document.getElementById('ko-giveup')!.classList.remove('hidden');
      this.jobs.cancel();
      this.taxi.cancel();
      this.work.stopFishing();
      return;
    }
    this.showKo('K.O.!', 'Deine Crew bringt dich zurück ins HQ …');
    const loss = Math.floor(this.state.cash * (BALANCE.koCashLossPercent / 100));
    this.state.cash -= loss;
    this.jobs.cancel();
    this.taxi.cancel();
    this.work.stopFishing();
    this.work.quit('Schicht abgebrochen (K.O.)');
    if (loss > 0) this.bus.emit('toast', { text: `Du hast ${loss} $ verloren`, kind: 'bad' });
  }

  private onBusted(): void {
    this.leaveRide();
    this.exitVehicle(true);
    if (this.player.alive) this.player.knockOut();
    this.koTimer = 0;
    this.koReason = 'busted';
    this.gun.reset();
    // Festnahme: Schusswaffen werden eingezogen
    const seized = this.gun.confiscate();
    if (seized.length) setTimeout(() => this.bus.emit('toast', { text: `🔒 Beschlagnahmt: ${seized.join(', ')}`, kind: 'bad' }), 1500);
    // Haftzeit nach den Sternen bei der Festnahme (KI-Polizei oder Polizei-Spieler)
    const stars = Math.max(this.police.level.stars, 1);
    this.state.jailStars = stars;
    this.state.jail = jailTime(stars);
    this.showKo('VERHAFTET', `Ab in die Zelle am Revier · ${Math.round(this.state.jail)} s Haft (Kaution möglich)`);
    this.jobs.cancel();
    this.taxi.cancel();
    this.work.stopFishing();
    this.work.quit('Schicht abgebrochen (Festnahme)');
    this.audio.bad();
  }

  // ---------------------------------------------------------------- Haft

  /** in die Arrestzelle setzen (Resthaft steht in state.jail) */
  private toJail(): void {
    const j = this.city.jail;
    this.leaveRide();
    this.exitVehicle(true);
    this.closeInterior();
    this.race.quit('Rennen beendet.');
    this.rp.uncuff();
    const x = (j.x + j.z) / 2;
    this.player.position.set(x, this.city.groundHeight(x, j.y + 0.8), j.y + 0.8);
    this.player.heading = 0;
    this.crewSys.regroup(this.city.policePoint);
    this.police.clear();
    this.jailSave = 0;
    this.rig.yaw = Math.PI;
  }

  private updateJail(dt: number): void {
    const s = this.state;
    if (s.jail <= 0) return;
    s.jail = Math.max(0, s.jail - dt);
    // in der Zelle bleiben (das Gitter hat Kollision, das hier fängt alles andere ab)
    const j = this.city.jail, p = this.player.position;
    if (!this.car && !this.riding) {
      p.x = THREE.MathUtils.clamp(p.x, j.x, j.z);
      p.z = THREE.MathUtils.clamp(p.z, j.y, j.w);
    }
    if ((this.jailSave -= dt) <= 0) { this.jailSave = 10; this.save(); }
    if (s.jail <= 0) this.release('🔓 Haft abgesessen – du bist frei.');
  }

  private release(text: string): void {
    this.state.jail = 0;
    this.state.jailStars = 0;
    const out = this.city.policePoint;
    this.player.position.set(out.x + 3, out.y, out.z + 1);
    this.player.heading = 0;
    this.bus.emit('toast', { text, kind: 'good' });
    this.audio.door();
    this.save();
  }

  private payBail(): void {
    const bail = bailFor(this.state.jail, this.state.jailStars);
    if (this.state.cash < bail) {
      this.bus.emit('toast', { text: `Kaution: ${bail} $ – so viel hast du nicht. Absitzen …`, kind: 'bad' });
      return;
    }
    this.state.cash -= bail;
    this.audio.cash();
    this.release(`💵 Kaution ${bail} $ bezahlt – du bist frei.`);
  }

  // ---------------------------------------------------------------- Läden & Rucksack

  private openShop(shop: RobSpot): void {
    const s = this.state;
    const items: MenuItem[] = SHOP_ITEMS.map((id) => {
      const it = ITEMS[id];
      const full = count(s.items, id) >= MAX_STACK;
      return {
        label: `${it.icon} ${it.name} · ${it.price} $${full ? ' (voll)' : ''}`,
        disabled: s.cash < it.price || full,
        run: () => { this.buy(id); this.openShop(shop); },
      };
    });
    const hr = this.tod.hours % 24;
    if (hr >= 22 || hr < 5) {
      const it = ITEMS.contraband;
      const full = count(s.items, 'contraband') >= MAX_STACK;
      items.push({ label: `${it.icon} ${it.name} – unter der Theke · ${it.price} $${full ? ' (voll)' : ''}`, disabled: s.cash < it.price || full, run: () => { this.buy('contraband'); this.openShop(shop); } });
    }
    if (this.rp.job !== 'police') items.push({ label: `🔫 ${this.robbery.label(shop)}`, danger: true, run: () => this.robbery.act(shop) });
    this.chat.menu(`🛒 ${shop.name}`, `Bargeld: ${s.cash.toLocaleString('de-DE')} $ · Rucksack im Handy`, items);
  }

  private buy(id: ItemId): void {
    const it = ITEMS[id];
    if (this.state.cash < it.price || !addItem(this.state.items, id)) return;
    this.state.cash -= it.price;
    this.audio.cash();
    this.bus.emit('toast', { text: `${it.icon} ${it.name} gekauft`, kind: 'good' });
    this.save();
  }

  /** Gegenstand benutzen. null = ok, sonst Grund */
  useItem(id: ItemId): string | null {
    const it = ITEMS[id];
    const pl = this.player;
    if (!count(this.state.items, id)) return 'Hast du nicht.';
    if (!pl.alive) return 'Du bist bewusstlos.';
    if (id === 'lockpick') return 'Der Dietrich wird beim nächsten Autoknacken automatisch benutzt.';
    if (id === 'rod') return 'Stell dich ans Ende eines Angelstegs am Strand und wirf aus.';
    if (id === 'fish' || id === 'bigfish') return 'Frischer Fang – am Fischmarkt auf der Promenade verkaufen.';
    if (id === 'contraband') return this.fence();
    if (id === 'boombox') return this.toggleBoombox();
    if (id === 'flowers') {
      takeItem(this.state.items, id);
      this.rp.command({ kind: 'chat', ch: 'me', tx: 'riecht an einem Blumenstrauß und lächelt.' });
      this.save();
      return null;
    }
    const sober = id === 'coffee' && this.drunk > 0;
    if (pl.hp >= pl.maxHp && !it.alc && !sober) return 'Du bist schon fit.';
    if (it.alc && (this.car || this.riding)) return 'Nicht während der Fahrt.';
    takeItem(this.state.items, id);
    if (it.alc) this.drunk += it.alc;
    if (sober) this.drunk = Math.max(0, this.drunk - 0.4);
    pl.hp = Math.min(pl.maxHp, pl.hp + it.heal);
    this.lastHp = pl.hp;
    const verb: Partial<Record<ItemId, string>> = { drink: 'trinkt einen Energydrink.', burger: 'isst einen Burger.', coffee: 'trinkt einen Kaffee.', medkit: 'verbindet sich die Wunden.', beer: 'öffnet ein Bier und nimmt einen großen Schluck.', cocktail: 'schlürft einen bunten Cocktail.' };
    this.rp.command({ kind: 'chat', ch: 'me', tx: verb[id] ?? 'benutzt etwas.' });
    this.audio.click();
    if (this.drunk >= DRUNK_MAX) {
      // Filmriss: umkippen – Sanitäter-Spieler können helfen
      this.drunk = 0.9;
      this.bus.emit('toast', { text: '🤢 Filmriss – du kippst um', kind: 'bad' });
      this.rp.command({ kind: 'chat', ch: 'do', tx: 'Kippt nach einem Glas zu viel einfach um.' });
      pl.hp = 0;
      this.onPlayerKo();
    }
    this.save();
    return null;
  }

  /** Gegenstand an einen Spieler geben */
  giveItem(id: ItemId, r: RemotePlayer): void {
    const it = ITEMS[id];
    if (!takeItem(this.state.items, id)) return;
    this.mp.act(r, 'gift', ITEM_IDS.indexOf(id));
    this.rp.command({ kind: 'chat', ch: 'me', tx: `gibt ${r.name} ${it.icon} ${it.name}.` });
    this.save();
  }

  // ---------------------------------------------------------------- Handel zwischen Spielern

  /** Spielermenü: „Verkaufen …“ → Gegenstand → Preis */
  private tradeMenu(r: RemotePlayer): MenuItem[] {
    if (!ITEM_IDS.some((id) => count(this.state.items, id) > 0)) return [];
    return [{ label: '🏷️ Etwas verkaufen …', run: () => this.sellPick(r) }];
  }

  private sellPick(r: RemotePlayer): void {
    const items = ITEM_IDS.filter((id) => count(this.state.items, id) > 0).map((id) => ({ label: `${ITEMS[id].icon} ${ITEMS[id].name} ×${count(this.state.items, id)}`, run: () => this.sellPrice(r, id) }));
    this.chat.menu(`🏷️ An ${r.name} verkaufen`, 'Was willst du anbieten?', items);
  }

  private sellPrice(r: RemotePlayer, id: ItemId): void {
    const it = ITEMS[id];
    const items = offerPrices(id).map((p) => ({ label: `${it.icon} für ${p} $`, run: () => this.offer(r, id, p) }));
    this.chat.menu(`${it.icon} ${it.name}`, `Ladenpreis ${it.price} $ – ${r.name} muss zustimmen`, items);
  }

  private offer(r: RemotePlayer, id: ItemId, price: number): void {
    if (!count(this.state.items, id)) return;
    const n = encodeOffer(id, price);
    this.offers.set(r.id, { n, until: performance.now() + 60_000 });
    this.mp.act(r, 'offer', n);
    this.rp.command({ kind: 'chat', ch: 'me', tx: `bietet ${r.name} ${ITEMS[id].icon} ${ITEMS[id].name} für ${price} $ an.` });
  }

  private tradeAct(from: RemotePlayer, a: 'offer' | 'buy' | 'sold', n: number, near: boolean): void {
    const o = decodeOffer(n);
    if (!o) return;
    const it = ITEMS[o.id];
    const now = performance.now();
    switch (a) {
      case 'offer':
        if (!near) return;
        this.chat.ask('🏷️ Angebot', `${from.name} bietet dir ${it.icon} ${it.name} für ${o.price} $ an.`, `Kaufen (${o.price} $)`, 'Ablehnen', (ok) => {
          if (!ok) return;
          if (this.state.cash < o.price) { this.bus.emit('toast', { text: 'Nicht genug Bargeld', kind: 'bad' }); return; }
          if (count(this.state.items, o.id) >= MAX_STACK) { this.bus.emit('toast', { text: 'Dein Rucksack ist voll', kind: 'bad' }); return; }
          this.state.cash -= o.price;
          this.pendingBuy = { from: from.id, n, until: performance.now() + 30_000 };
          this.mp.act(from, 'buy', n);
          this.audio.cash();
          this.save();
        }, 25);
        return;
      case 'buy': {
        // nur auf eigenes, noch gültiges Angebot – sonst ignorieren
        const mine = this.offers.get(from.id);
        if (!mine || mine.n !== n || now > mine.until) return;
        this.offers.delete(from.id);
        if (!takeItem(this.state.items, o.id)) {
          // Ware weg: Geld zurück
          this.mp.act(from, 'cash', o.price);
          this.bus.emit('toast', { text: `Du hast kein ${it.name} mehr – ${o.price} $ an ${from.name} zurück`, kind: 'bad' });
          return;
        }
        this.state.cash += o.price;
        this.mp.act(from, 'sold', n);
        this.audio.cash();
        this.bus.emit('toast', { text: `💵 ${from.name} hat ${it.icon} ${it.name} für ${o.price} $ gekauft`, kind: 'good' });
        this.save();
        this.phone.refresh('bag');
        return;
      }
      case 'sold': {
        const pb = this.pendingBuy;
        if (!pb || pb.from !== from.id || pb.n !== n) return;
        this.pendingBuy = null;
        addItem(this.state.items, o.id);
        this.bus.emit('toast', { text: `${it.icon} ${it.name} von ${from.name} gekauft`, kind: 'good' });
        this.save();
        this.phone.refresh('bag');
        return;
      }
    }
  }

  // ---------------------------------------------------------------- Alkohol

  private updateDrunk(dt: number): void {
    if (this.drunk > 0) this.drunk = Math.max(0, this.drunk - SOBER_RATE * dt);
    this.rp.drunk = this.drunk;
    const st = drunkStage(this.drunk);
    if (st === this.drunkStageNow) return;
    const up = st > this.drunkStageNow;
    this.drunkStageNow = st;
    if (up && st === 1) this.bus.emit('toast', { text: '🍺 Du bist angeheitert', kind: 'info' });
    if (up && st === 2) {
      this.bus.emit('toast', { text: '🥴 Du bist betrunken – lass das Auto lieber stehen', kind: 'bad' });
      this.rp.command({ kind: 'chat', ch: 'do', tx: 'Riecht deutlich nach Alkohol und kann kaum gerade stehen.' });
    }
    if (up && st === 3) this.bus.emit('toast', { text: '🤢 Sturzbetrunken! Noch ein Glas und es gibt einen Filmriss', kind: 'bad' });
    if (!up && st === 0) this.bus.emit('toast', { text: '😌 Wieder nüchtern', kind: 'good' });
  }

  private gangTurfT = 0;
  private turfWarned = new Map<number, number>();
  /** Gang-Reviere: Register der anderen einarbeiten, Angriffe auf eigene Reviere melden */
  private updateGangTurf(dt: number): void {
    this.gangTurfT += dt;
    if (this.gangTurfT < 1) return;
    this.gangTurfT = 0;
    const gang = this.state.gang;
    const led = this.turf.ledger;
    const changed = new Set<number>();
    for (const r of this.mp.remotes.values()) {
      if (r.muted || !r.state.tf.length) continue;
      for (const c of r.state.tf) {
        const before = led.get(c[0]);
        if (!led.merge([c]).length) continue;
        changed.add(c[0]);
        const spot = this.turf.spots[c[0]];
        if (gang && spot && before && sameGang(before[2], gang.name) && !sameGang(c[2], gang.name)) {
          this.bus.emit('toast', { text: `🏴 Revier „${spot.name}“ an „${c[2]}“ verloren!`, kind: 'bad' });
        }
      }
    }
    if (changed.size) {
      this.turf.refresh([...changed]);
      this.state.gangTurf = led.list();
    }
    if (!gang) return;
    const now = performance.now();
    for (const spot of this.turf.spots) {
      const claim = led.get(spot.id);
      if (!claim || !sameGang(claim[2], gang.name)) continue;
      const foe = [...this.mp.remotes.values()].find((r) => r.state.g && !sameGang(r.state.g, gang.name) && !r.muted && !r.state.ko
        && Math.hypot(r.position.x - spot.position.x, r.position.z - spot.position.z) < BALANCE.turf.captureRadius);
      if (!foe || now - (this.turfWarned.get(spot.id) ?? -1e9) < 45000) continue;
      this.turfWarned.set(spot.id, now);
      this.audio.radioBeep();
      this.bus.emit('toast', { text: `⚠️ „${foe.state.g}“ greift euer Revier „${spot.name}“ an!`, kind: 'bad' });
      this.chat.add('sys', `⚠️ ${foe.name} („${foe.state.g}“) steht in eurem Revier „${spot.name}“ – GPS gesetzt.`);
      this.setWaypoint({ x: spot.position.x, z: spot.position.z }, `Revier „${spot.name}“ verteidigen`);
    }
  }

  /** Schmuggelware beim Hehler verticken (nachts) */
  private fence(): string | null {
    const hr = this.tod.hours % 24;
    if (!(hr >= 22 || hr < 5)) return 'Der Hehler kauft nur nachts (22–5 Uhr).';
    if (this.car || this.riding) return 'Steig erst aus.';
    if (this.interior) return 'Nicht hier drin – der Hehler wartet draußen.';
    const cops = [...this.mp.remotes.values()].some((r) => r.sameRoom && r.state.job === 'police' && r.position.distanceTo(this.player.position) < 40);
    if (cops) return 'Zu viel Polizei in der Nähe – der Hehler traut sich nicht.';
    takeItem(this.state.items, 'contraband');
    this.state.cash += FENCE_PRICE;
    this.audio.cash();
    this.rp.command({ kind: 'chat', ch: 'me', tx: 'übergibt jemandem im Schatten ein Paket und steckt ein Bündel Scheine ein.' });
    this.bus.emit('toast', { text: `📦 Schmuggelware vertickt: +${FENCE_PRICE} $`, kind: 'good' });
    if (Math.random() < 0.25) {
      this.bus.emit('toast', { text: '👀 Ein Zeuge hat dich gesehen!', kind: 'bad' });
      this.crime('smuggling');
    }
    this.save();
    return null;
  }

  desktop: Desktop | null = null;
  private callKey = '';
  /** Leiste oben: wer ruft an / mit wem telefoniere ich */
  private updateCallBar(): void {
    const c = this.rp.call;
    const key = c ? `${c.state}|${c.name}|${c.state === 'on' ? Math.floor((performance.now() - c.t) / 1000) : 0}` : '';
    if (key === this.callKey) return;
    this.callKey = key;
    const bar = document.getElementById('call-bar')!;
    bar.classList.toggle('hidden', !c);
    document.getElementById('objective')!.style.visibility = c ? 'hidden' : '';
    if (!c) return;
    bar.classList.toggle('ringing', c.state !== 'on');
    const sec = Math.floor((performance.now() - c.t) / 1000);
    document.getElementById('call-text')!.textContent = c.state === 'out' ? `📞 Rufe ${c.name} an …` : c.state === 'in' ? `📞 ${c.name} ruft an …` : `📞 ${c.name} · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }

  /** Boombox hinstellen oder wieder einpacken. null = ok, sonst Hinweis */
  private toggleBoombox(): string | null {
    if (this.boombox) {
      this.boombox = null;
      this.rp.command({ kind: 'chat', ch: 'me', tx: 'schaltet die Boombox aus und packt sie ein.' });
      return null;
    }
    if (this.car || this.riding) return 'Erst aussteigen.';
    if (this.state.jail > 0) return 'Nicht in der Zelle.';
    const pl = this.player;
    this.boombox = new THREE.Vector3(pl.position.x + Math.sin(pl.heading) * 0.9, pl.position.y, pl.position.z + Math.cos(pl.heading) * 0.9);
    this.boomboxRoom = this.interior ? this.roomNow : '';
    this.rp.command({ kind: 'chat', ch: 'me', tx: 'stellt eine Boombox hin und dreht die Musik auf. 🎶' });
    this.phone.close();
    return null;
  }

  private updateBoombox(dt: number): void {
    const pl = this.player;
    const room = this.interior ? this.roomNow : '';
    if (this.boombox && (room !== this.boomboxRoom || this.boombox.distanceTo(pl.position) > 60)) {
      this.boombox = null;
      this.bus.emit('toast', { text: '📻 Boombox eingepackt (zu weit weg)', kind: 'info' });
    }
    const src: { x: number; y: number; z: number }[] = [];
    if (this.boombox) src.push(this.boombox);
    for (const r of this.mp.remotes.values()) {
      const b = r.state.bx;
      if (b && r.sameRoom && !r.muted) src.push({ x: b[0], y: b[1], z: b[2] });
    }
    const vol = this.boomboxes.update(dt, src, pl.position);
    this.audio.setParty(vol);
  }

  /** Schwanken (Bogenmaß) – Laufen, Lenken und Kamera nutzen es */
  private sway(speed: number, amp: number): number {
    const lvl = Math.max(0, this.drunk - 0.25);
    if (!lvl) return 0;
    const t = this.showT;
    return (Math.sin(t * speed) + 0.5 * Math.sin(t * speed * 2.3 + 1.7)) * amp * Math.min(1.3, lvl);
  }

  private bagApi(): PhoneBag {
    const g = this;
    return {
      list: () => ITEM_IDS.filter((id) => count(g.state.items, id) > 0).map((id) => ({ ...ITEMS[id], n: count(g.state.items, id) })),
      use: (id) => g.useItem(id),
      sell: (id) => {
        const r = g.mp.nearestOnFoot(g.player.position, 4);
        if (!r) return 'Niemand nah genug (bis 4 m), dem du es verkaufen kannst.';
        g.phone.close();
        g.sellPrice(r, id);
        return null;
      },
      give: (id) => {
        const r = g.mp.nearestOnFoot(g.player.position, 3.5);
        if (!r) return 'Niemand nah genug (bis 3 m), dem du es geben kannst.';
        g.giveItem(id, r);
        return null;
      },
    };
  }

  // ---------------------------------------------------------------- Besuch in Wohnungen

  /** Schlüssel meiner eigenen Wohnung (für andere Spieler gleich berechnet) */
  private ownRoom(def: PropertyDef): string {
    return roomKey(this.mp.selfId ?? 'offline', def.id);
  }

  /** Wer ist gerade als Besitzer in dieser Wohnung? */
  private hostIn(def: PropertyDef): RemotePlayer | null {
    for (const r of this.mp.remotes.values()) if (r.state.in === roomKey(r.id, def.id)) return r;
    return null;
  }

  /** bin ich gerade in meiner eigenen Wohnung? */
  private get inOwnHome(): boolean {
    return !!this.interior && !!this.home && !this.guestOf && this.properties.owned(this.home.id);
  }

  private knock(def: PropertyDef, host: RemotePlayer): void {
    const now = performance.now();
    if (now < this.knockT) { this.bus.emit('toast', { text: 'Du hast gerade erst geklingelt …', kind: 'info' }); return; }
    this.knockT = now + 8000;
    this.mp.act(host, 'knock', this.city.properties.indexOf(def));
    this.audio.doorbell();
    this.bus.emit('toast', { text: `🔔 Du klingelst bei ${host.name} …`, kind: 'info' });
  }

  private homeMenu(r: RemotePlayer): MenuItem[] {
    const items: MenuItem[] = [];
    // drinnen: Gast hinausbitten
    if (this.inOwnHome && r.sameRoom && this.interior) {
      items.push({ label: '🚪 Hinausbitten', run: () => { this.mp.act(r, 'kick', this.city.properties.indexOf(this.home!)); this.rp.command({ kind: 'chat', ch: 'me', tx: `bittet ${r.name} höflich zur Tür.` }); } });
      return items;
    }
    // draußen: in eine eigene Wohnung einladen
    if (this.interior) return items;
    for (const def of this.city.properties) {
      if (!this.properties.owned(def.id)) continue;
      items.push({ label: `🏠 In „${def.name}“ einladen`, run: () => this.invite(r, def) });
    }
    return items;
  }

  private invite(r: RemotePlayer, def: PropertyDef): void {
    this.mp.act(r, 'invite', this.city.properties.indexOf(def));
    this.bus.emit('toast', { text: `Einladung an ${r.name} geschickt – geh hinein, dann kann ${r.name} nachkommen`, kind: 'info' });
  }

  private homeAct(from: RemotePlayer, a: 'knock' | 'invite' | 'letIn' | 'kick', n: number): void {
    const def = this.city.properties[n];
    if (!def) return;
    const now = performance.now();
    switch (a) {
      case 'knock':
        // nur, wenn ich in genau dieser Wohnung zu Hause bin
        if (!this.inOwnHome || this.home !== def) return;
        this.audio.doorbell();
        this.chat.ask('🔔 Es klingelt', `${from.name} steht vor deiner Tür (${def.name}).`, 'Öffnen', 'Nicht öffnen', (ok) => {
          if (ok) this.mp.act(from, 'letIn', n);
        });
        return;
      case 'invite':
        this.chat.ask('🏠 Einladung', `${from.name} lädt dich in die Wohnung „${def.name}“ ein.`, 'Annehmen', 'Ablehnen', (ok) => {
          if (!ok) return;
          this.guestOf = { host: from.id, name: from.name, key: roomKey(from.id, def.id), prop: n, until: performance.now() + 10 * 60_000 };
          this.setWaypoint({ x: def.door.x, z: def.door.z }, `GPS: Wohnung von ${from.name}`);
        });
        return;
      case 'letIn':
        this.guestOf = { host: from.id, name: from.name, key: roomKey(from.id, def.id), prop: n, until: now + 10 * 60_000 };
        if (!this.interior && this.player.position.distanceTo(def.door) < 5) this.enterHome(def, this.guestOf.key);
        else this.bus.emit('toast', { text: `${from.name} hat dir die Tür geöffnet`, kind: 'good' });
        return;
      case 'kick':
        if (!this.interior || !this.guestOf || this.guestOf.host !== from.id) return;
        this.bus.emit('toast', { text: `${from.name} bittet dich zu gehen`, kind: 'info' });
        this.guestOf = null;
        this.exitHome();
        return;
    }
  }

  /** Gast: geht der Gastgeber, gehen alle */
  private updateVisit(dt: number): void {
    const g = this.guestOf;
    if (!g) return;
    if (!this.interior || this.building) {
      if (performance.now() > g.until) this.guestOf = null;
      return;
    }
    const host = this.mp.byId(g.host);
    if (host && host.state.in === g.key) { this.hostGone = 0; return; }
    if ((this.hostGone += dt) > 4) {
      this.hostGone = 0;
      this.bus.emit('toast', { text: `${g.name} hat die Wohnung verlassen – du gehst mit raus`, kind: 'info' });
      this.guestOf = null;
      this.exitHome();
    }
  }

  private respawn(): void {
    document.getElementById('ko-screen')!.classList.add('hidden');
    document.getElementById('ko-giveup')!.classList.add('hidden');
    this.rp.downed = false;
    this.rp.uncuff();
    const at = this.koReason === 'busted' ? this.city.policePoint : this.properties.nearestOwned(this.player.position)?.door ?? this.city.spawnPoint;
    if (this.koReason === 'busted') this.police.clear();
    this.raid.clear();
    this.closeInterior();
    this.player.position.copy(at);
    this.player.revive(1);
    this.lastHp = this.player.hp;
    this.crewSys.regroup(at);
    if (this.state.jail > 0) this.toJail();
    this.save();
  }

  /**
   * Läuft das ganze Spiel über: Bleibt die Bildrate mehrere Sekunden unter 24, werden weniger Passanten
   * und Leute an Bänken gezeigt (bis 40 %); läuft es wieder flüssig, kommen sie schrittweise zurück.
   */
  private adaptLoad(rawDt: number): void {
    if (this.bench || this.paused) return;
    this.loadAcc += Math.min(rawDt, 0.25);
    this.loadFrames++;
    if (this.loadAcc < 4) return;
    const fps = this.loadFrames / this.loadAcc;
    this.loadAcc = 0;
    this.loadFrames = 0;
    if (document.hidden) return;
    if (fps < 24) { this.loadLow++; this.loadHigh = 0; } else if (fps > 45) { this.loadHigh++; this.loadLow = 0; } else { this.loadLow = 0; this.loadHigh = 0; }
    const before = this.crowdScale;
    if (this.loadLow >= 2 && this.crowdScale > 0.4) { this.crowdScale = Math.max(0.4, this.crowdScale - 0.2); this.loadLow = 0; }
    else if (this.loadHigh >= 4 && this.crowdScale < 1) { this.crowdScale = Math.min(1, this.crowdScale + 0.2); this.loadHigh = 0; }
    if (this.crowdScale !== before) this.applyCrowd();
  }

  /** Misst die Bildrate der ersten Sekunden und senkt bei Bedarf automatisch die Grafikstufe. */
  private trackFps(rawDt: number): void {
    this.fpsAcc += rawDt;
    this.fpsFrames++;
    if (this.fpsAcc > 1) {
      const cpu = this.cpuAcc / Math.max(1, this.fpsFrames);
      this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsAcc)} FPS · ${cpu.toFixed(1)} ms CPU · ${this.graphics.quality}`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.cpuAcc = 0;
    }
    this.adaptLoad(rawDt);
    if (this.autoQualityDone || this.state.quality || this.bench) return;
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

/** Gemeinsame Uhrzeit aller Spieler: aus der echten Uhr (Stunden 0..24) */
function sharedHours(speed: number): number {
  return ((Date.now() / 1000) * speed + 9) % 24;
}

const JOB_INFO_COLOR = Object.fromEntries(Object.entries(JOB_INFO).map(([k, v]) => [k, v.color])) as Record<keyof typeof JOB_INFO, string>;
