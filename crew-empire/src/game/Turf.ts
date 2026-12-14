// Reviere: Kreuzungen, die von rivalisierenden Gangs bewacht werden.
// Wache ausschalten → im Ring stehen bleiben → Revier gehört dir und bringt regelmäßig Geld.
import * as THREE from 'three';
import { BALANCE } from '../config';
import { Random } from '../core/Random';
import { Character } from '../entities/Character';
import * as Tex from '../world/Textures';
import { CREW_COLOR, factionById, RIVALS, rivalOutfit } from './Factions';
import type { GameContext } from './Context';
import { sameGang } from './Gang';
import { lineX, lineZ, TOWNS } from '../world/WorldMap';
import { GANG_CLAIM_TIME, GANG_INCOME, TurfLedger } from './GangTurf';

export interface Spot {
  id: number;
  name: string;
  position: THREE.Vector3;
  /** 0 = deine Crew, sonst Fraktions-ID */
  owner: number;
  tier: number;
  guards: Character[];
  progress: number;
  /** Fortschritt der Übernahme für die eigene Gang */
  gangProgress: number;
  /** Farbe der Gang, der das Revier gehört (null = keine) */
  gangColor: string | null;
  respawnTimer: number;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  beamMat: THREE.ShaderMaterial;
}

const STREET_NAMES = ['Hafenkreuz', 'Neonplatz', 'Ostbahnhof', 'Kanalstraße', 'Altmarkt', 'Glasviertel', 'Brückeneck',
  'Lagerhof', 'Südring', 'Nordtor', 'Westend', 'Spätiecke', 'Goldgasse', 'Schrottplatz', 'Unterführung', 'Markthalle'];

const beamVert = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDist;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;
const beamFrag = /* glsl */ `
  uniform vec3 uColor; uniform float uTime; uniform float uPulse;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDist;
  void main() {
    float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.5);
    float fade = pow(1.0 - vUv.y, 2.0);
    float bands = 0.75 + 0.25 * sin(vUv.y * 40.0 - uTime * 4.0);
    float a = (edge * 0.8 + 0.2) * fade * bands * (0.55 + uPulse * 0.6);
    a *= smoothstep(5.0, 16.0, vDist); // in der Nähe ausblenden, damit der Boss sichtbar bleibt
    gl_FragColor = vec4(uColor * a * 1.6, a);
  }`;

export interface GangTurfHooks {
  /** steht ein Mitglied dieser Gang im Ring (verteidigt)? */
  defended(spot: Spot, gang: string): boolean;
  /** eigene Gang hat übernommen */
  claimed(spot: Spot): void;
}

export class Turf {
  readonly spots: Spot[] = [];
  /** wem welches Revier gehört – zwischen echten Spielern geteilt */
  readonly ledger: TurfLedger;
  gangHooks: GangTurfHooks | null = null;
  /** Text und Fortschritt für den Eroberungsbalken (Gang-Übernahme) */
  captureLabel: string | null = null;
  captureProgress = 0;
  private incomeTimer = 0;
  private time = 0;
  private rng = new Random(4242);

  constructor(private ctx: GameContext) {
    this.ledger = new TurfLedger(ctx.state.gangTurf);
    const ringTex = Tex.ringTexture(256);
    const { city } = ctx;
    const n = city.roadCenters.length;
    const mid = Math.floor((n - 1) / 2);
    const candidates: { i: number; k: number }[] = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const nearHq = (i === mid || i === mid + 1) && (k === mid || k === mid + 1);
        if (!nearHq && (i + k) % 2 === 0) candidates.push({ i, k });
      }
    }
    const places: { pos: THREE.Vector3; name: string; faction?: number }[] = candidates.map(({ i, k }, idx) => ({
      pos: new THREE.Vector3(city.roadCenters[i], 0, city.roadCenters[k]), name: STREET_NAMES[idx % STREET_NAMES.length],
    }));
    // je zwei Kreuzungen in den Kleinstädten (hinten angehängt, damit alte Spielstände passen)
    for (const t of TOWNS) {
      if (t.id === 'solara') continue;
      const pts: [number, number, string][] = [[t.i0 + 1, t.k0 + 1, 'Nord'], [t.i1 - 1, t.k1 - 1, 'Süd']];
      for (const [i, k, n] of pts) places.push({ pos: new THREE.Vector3(lineX(i), 0, lineZ(k)), name: `${t.name} ${n}`, faction: t.id === 'palmvale' ? 1 : 2 });
    }
    places.forEach(({ pos, name, faction: fi }, idx) => {
      // Fraktion nach Stadtviertel, Stärke nach Entfernung vom HQ
      const fx = pos.x < 0 ? 0 : 1;
      const fz = pos.z < 0 ? 0 : 1;
      const faction = RIVALS[(fi ?? fx + fz * 2) % RIVALS.length];
      const dist = pos.distanceTo(city.spawnPoint);
      const tier = dist < 90 ? 1 : dist < 160 ? 2 : 3;

      const ringMat = new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffffff });
      const r = BALANCE.turf.captureRadius;
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.4, r * 2.4).rotateX(-Math.PI / 2), ringMat);
      ring.position.copy(pos).setY(0.05);
      ctx.scene.add(ring);

      const beamMat = new THREE.ShaderMaterial({
        vertexShader: beamVert, fragmentShader: beamFrag, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uPulse: { value: 0 } },
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 60, 24, 1, true).translate(0, 30, 0), beamMat);
      beam.position.copy(pos);
      ctx.scene.add(beam);

      const spot: Spot = {
        id: idx, name, position: pos,
        owner: ctx.state.ownedSpots.includes(idx) ? 0 : faction.id, tier, guards: [], progress: 0, gangProgress: 0, gangColor: null, respawnTimer: 0,
        ring, beam, ringMat, beamMat,
      };
      this.spots.push(spot);
      if (spot.owner !== 0) this.spawnGuards(spot);
      this.refreshVisual(spot);
    });
  }

  get ownedCount(): number {
    return this.spots.filter((s) => s.owner === 0).length;
  }

  incomePerTick(): number {
    return this.spots.reduce((sum, s) => sum + (s.owner === 0 ? 30 + s.tier * 25 : 0), 0);
  }

  private spawnGuards(spot: Spot): void {
    const f = factionById(spot.owner)!;
    const count = 1 + spot.tier + Math.floor(this.rng.next() * 2);
    for (let g = 0; g < count; g++) {
      const hp = BALANCE.rival.maxHp * (1 + (spot.tier - 1) * 0.45);
      const c = new Character('rival', rivalOutfit(f, this.rng.int(0, 1e9)), Math.round(hp), f.color, f.name);
      const a = (g / count) * Math.PI * 2;
      c.position.set(spot.position.x + Math.cos(a) * 3, 0, spot.position.z + Math.sin(a) * 3);
      c.heading = a;
      (c as RivalCharacter).home = c.position.clone();
      (c as RivalCharacter).spot = spot;
      (c as RivalCharacter).idleTimer = this.rng.range(0, 3);
      // je gefährlicher das Revier, desto mehr Pistolen (Stufe 1: manchmal eine, Stufe 3: zwei)
      const armed = g < spot.tier - 1 || (g === 0 && spot.tier === 1 && this.rng.next() < 0.45);
      if (armed) { (c as RivalCharacter).armed = true; c.setWeapon('pistol'); }
      spot.guards.push(c);
      this.ctx.rivals.push(c);
      this.ctx.scene.add(c.object);
    }
  }

  private removeGuards(spot: Spot): void {
    for (const g of spot.guards) {
      g.dispose();
      const i = this.ctx.rivals.indexOf(g);
      if (i >= 0) this.ctx.rivals.splice(i, 1);
    }
    spot.guards = [];
  }

  /** Farben neu setzen (nach Änderungen im Register) */
  refresh(ids: readonly number[]): void {
    for (const id of ids) {
      const s = this.spots[id];
      if (s) this.refreshVisual(s);
    }
  }

  private refreshVisual(spot: Spot): void {
    const claim = this.ledger.get(spot.id);
    spot.gangColor = claim ? claim[3] : null;
    const color = new THREE.Color(claim ? claim[3] : spot.owner === 0 ? CREW_COLOR : factionById(spot.owner)!.color);
    spot.ringMat.color.copy(color).multiplyScalar(1.6);
    spot.beamMat.uniforms.uColor.value.copy(color);
  }

  /** Nächstes Revier, das (noch) nicht dir gehört – für Hinweise im HUD. */
  nearestEnemySpot(from: THREE.Vector3): Spot | null {
    let best: Spot | null = null;
    let bd = Infinity;
    for (const s of this.spots) {
      if (s.owner === 0) continue;
      const d = s.position.distanceToSquared(from);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** bewaffnete Wache hat geschossen (Leuchtspur, Knall) */
  onShot: ((g: Character, to: THREE.Vector3, hit: boolean) => void) | null = null;

  /** Das Revier, in dessen Ring der Boss gerade steht (für die Fortschrittsanzeige). */
  activeCapture: Spot | null = null;

  update(dt: number, onRivalKo: (c: Character) => void): void {
    const { player, crew, city, state } = this.ctx;
    const T = BALANCE.turf;
    const R = BALANCE.rival;
    this.time += dt;
    this.activeCapture = null;
    this.captureLabel = null;
    const gang = state.gang;

    for (const spot of this.spots) {
      spot.beamMat.uniforms.uTime.value = this.time;
      spot.ring.rotation.y += dt * 0.3;

      // Wachen-KI
      const friends = [player, ...crew];
      for (const g of spot.guards as RivalCharacter[]) {
        if (!g.alive) {
          g.update(dt, city);
          if (g.koTimer > 6) g.object.visible = Math.floor(g.koTimer * 8) % 2 === 0 && g.koTimer < 8;
          continue;
        }
        // angeschossen: Wache wird aufmerksam und sucht den Schützen auch auf Abstand
        if (g.lastHp !== undefined && g.hp < g.lastHp) g.alert = 12;
        g.lastHp = g.hp;
        g.alert = Math.max(0, (g.alert ?? 0) - dt);
        const aggro = g.alert > 0 ? 34 : g.armed ? R.aggroRange + 6 : R.aggroRange;
        const leash = g.alert > 0 ? R.leash + 20 : R.leash;
        let target: Character | null = null;
        let best = aggro * aggro;
        for (const f of friends) {
          if (!f.alive || f.inVehicle) continue;
          if (f.position.distanceToSquared(g.home) > leash * leash) continue;
          const d = f.position.distanceToSquared(g.position);
          if (d < best) { best = d; target = f; }
        }
        const dmg = R.damage * (1 + (spot.tier - 1) * 0.35);
        const dist = target ? Math.sqrt(best) : 0;
        if (target && g.armed && dist > 3 && dist < 22 && !city.collision.blocked(g.position.x, g.position.z, target.position.x, target.position.z)) {
          // Pistole: stehen bleiben (oder etwas näher), zielen, schießen
          if (dist > 15) g.move(target.position.clone().sub(g.position), R.speed * 0.7, dt);
          else g.speed = 0;
          g.faceTowards(target.position);
          g.aim(0.9);
          if (g.canAttack()) {
            g.attackCooldown = 1.1 + Math.random() * 0.8;
            const hit = Math.random() < 0.55 - dist * 0.014;
            if (hit) target.takeDamage(5 + spot.tier * 1.5, g.position);
            g.flash();
            this.onShot?.(g, target.position, hit);
          }
        } else if (target) {
          const d = dist;
          if (d > R.attackRange) {
            g.move(target.position.clone().sub(g.position), R.speed * (1 + spot.tier * 0.05), dt);
          } else {
            g.speed = 0;
            g.faceTowards(target.position);
            if (g.canAttack()) {
              g.attack(target, dmg * (0.8 + Math.random() * 0.4), R.attackCooldown * (0.85 + Math.random() * 0.3));
            }
          }
        } else {
          const toHome = g.home.clone().sub(g.position).setY(0);
          if (toHome.lengthSq() > 1) g.move(toHome, R.speed * 0.6, dt);
          else {
            g.speed = 0;
            g.idleTimer -= dt;
            if (g.idleTimer < 0) {
              g.idleTimer = 2 + Math.random() * 4;
              g.home.copy(spot.position).add(new THREE.Vector3((Math.random() - 0.5) * 7, 0, (Math.random() - 0.5) * 7));
            }
          }
        }
        g.update(dt, city);
      }
      // K.O.-Belohnung genau einmal vergeben
      for (const g of spot.guards as RivalCharacter[]) {
        if (!g.alive && !g.rewarded) {
          g.rewarded = true;
          onRivalKo(g);
        }
      }

      // Übernahme für die eigene Gang: nur Reviere, die du den KI-Gangs schon abgenommen hast
      if (spot.owner === 0 && gang) {
        const claim = this.ledger.get(spot.id);
        const inRing = player.alive && !player.inVehicle && Math.hypot(player.position.x - spot.position.x, player.position.z - spot.position.z) < T.captureRadius;
        if (inRing && !(claim && sameGang(claim[2], gang.name))) {
          this.activeCapture = spot;
          const blocked = !!claim && !!this.gangHooks?.defended(spot, claim[2]);
          if (!blocked) spot.gangProgress += dt / GANG_CLAIM_TIME;
          this.captureLabel = blocked ? `„${claim![2]}“ verteidigt – schalte sie aus` : claim ? `Übernimm „${spot.name}“ von „${claim[2]}“` : `„${spot.name}“ für „${gang.name}“ einnehmen`;
          this.captureProgress = Math.min(1, spot.gangProgress);
          if (spot.gangProgress >= 1) this.gangClaim(spot, gang.name, gang.color);
        } else spot.gangProgress = Math.max(0, spot.gangProgress - dt * 0.5);
        spot.beamMat.uniforms.uPulse.value = spot.gangProgress;
      }

      // Eroberung
      if (spot.owner !== 0) {
        const guardsUp = spot.guards.some((g) => g.alive && g.position.distanceTo(spot.position) < T.guardClearRadius);
        const inRing = player.alive && !player.inVehicle && Math.hypot(player.position.x - spot.position.x, player.position.z - spot.position.z) < T.captureRadius;
        if (inRing) this.activeCapture = spot;
        if (inRing && !guardsUp) {
          spot.progress += dt / T.captureTime;
          spot.beamMat.uniforms.uPulse.value = spot.progress;
          if (spot.progress >= 1) this.capture(spot);
        } else {
          spot.progress = Math.max(0, spot.progress - dt * 0.5);
          spot.beamMat.uniforms.uPulse.value = spot.progress;
        }
        // Alle Wachen k.o. und niemand erobert → nach einer Weile kommen neue
        if (!spot.guards.some((g) => g.alive)) {
          spot.respawnTimer += dt;
          if (spot.respawnTimer > T.respawnGuards && !inRing) {
            spot.respawnTimer = 0;
            this.removeGuards(spot);
            this.spawnGuards(spot);
          }
        }
      }
    }

    // Einkommen aus eigenen Revieren
    this.incomeTimer += dt;
    if (this.incomeTimer >= T.incomeInterval) {
      this.incomeTimer = 0;
      const income = this.incomePerTick();
      if (income > 0) {
        state.cash += income;
        this.ctx.bus.emit('toast', { text: `Schutzgeld aus ${this.ownedCount} Revieren: +${income} $`, kind: 'good' });
        this.ctx.bus.emit('stateChanged');
      }
      const mine = gang ? this.ledger.countOf(gang.name) : 0;
      if (mine > 0) {
        state.cash += mine * GANG_INCOME;
        this.ctx.bus.emit('toast', { text: `🏴 Gang-Schutzgeld aus ${mine} Revieren: +${mine * GANG_INCOME} $`, kind: 'good' });
        this.ctx.bus.emit('stateChanged');
      }
    }
  }

  private gangClaim(spot: Spot, name: string, color: string): void {
    spot.gangProgress = 0;
    this.ledger.claim(spot.id, name, color);
    this.ctx.state.gangTurf = this.ledger.list();
    this.refreshVisual(spot);
    this.ctx.bus.emit('toast', { text: `🏴 „${spot.name}“ gehört jetzt „${name}“!`, kind: 'level' });
    this.ctx.reward(30 * spot.tier, 0, spot.position);
    this.gangHooks?.claimed(spot);
    this.ctx.save();
  }

  private capture(spot: Spot): void {
    spot.owner = 0;
    spot.progress = 0;
    this.removeGuards(spot);
    this.refreshVisual(spot);
    if (!this.ctx.state.ownedSpots.includes(spot.id)) this.ctx.state.ownedSpots.push(spot.id);
    const r = BALANCE.rewards.capture;
    this.ctx.bus.emit('toast', { text: `Revier „${spot.name}“ erobert!`, kind: 'level' });
    this.ctx.reward(r.xp * spot.tier, r.cash * spot.tier, spot.position);
    this.ctx.save();
  }

  get incomeCountdown(): number {
    return Math.max(0, BALANCE.turf.incomeInterval - this.incomeTimer);
  }
}

interface RivalCharacter extends Character {
  home: THREE.Vector3;
  spot: Spot;
  idleTimer: number;
  rewarded?: boolean;
  /** trägt eine Pistole und schießt zurück */
  armed?: boolean;
  /** zuletzt gesehene Lebenspunkte (angeschossen → wird aufmerksam) */
  lastHp?: number;
  /** Sekunden, die die Wache nach einem Treffer auf Abstand jagt */
  alert?: number;
}
