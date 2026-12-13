// Ein anderer echter Spieler in deiner Welt: Figur (mit seinem Outfit), ggf. sein Auto (mit Tuning),
// Namensschild und Sprechblase. Bewegung kommt geglättet aus dem SnapBuffer.
import * as THREE from 'three';
import { Character, type Ground } from '../entities/Character';
import { defaultTune, SPECS, Vehicle } from '../entities/Vehicle';
import type { City } from '../world/City';
import { SnapBuffer, type Snap } from './Interp';
import type { JobId, NetCar, NetState } from './Protocol';

export const JOB_INFO: Record<JobId, { label: string; icon: string; color: string }> = {
  civ: { label: 'Zivilist', icon: '', color: '#ffffff' },
  police: { label: 'Polizei', icon: '👮', color: '#4aa3ff' },
  medic: { label: 'Sanitäter', icon: '🚑', color: '#ff5a6e' },
  mech: { label: 'Mechaniker', icon: '🔧', color: '#ffb347' },
  taxi: { label: 'Taxi', icon: '🚕', color: '#ffd23f' },
};

const head = new THREE.Vector3();
const proj = new THREE.Vector3();

export class RemotePlayer {
  /** im selben Raum wie ich (beide draußen oder in derselben Wohnung) */
  sameRoom = true;
  state: NetState;
  readonly char: Character;
  car: Vehicle | null = null;
  /** letztes verarbeitetes Ereignis (−1 = noch keins gesehen) */
  lastEvent = -1;
  /** zuletzt verarbeiteter Rohzustand (unverändert → nichts zu tun) */
  raw: unknown = null;
  /** geprüft der Admin (Abzeichen am Namensschild) */
  admin = false;
  /** stummgeschaltet / blockiert */
  muted = false;
  guest: boolean;
  private carKind = '';
  private tuneKey = '';
  private outfitKey = '';
  private buf = new SnapBuffer();
  private snap: Snap = { t: 0, x: 0, y: 0, z: 0, h: 0, s: 0 };
  private tag: HTMLDivElement;
  private tagGang: HTMLSpanElement;
  private tagName: HTMLSpanElement;
  private tagInfo: HTMLSpanElement;
  private bubble: HTMLDivElement;
  private bubbleT = 0;
  private talkT = 0;
  private tagKey = '';
  /** sichtbar in der Welt (nicht in Wohnung / nicht Mitfahrer) */
  shown = true;
  /** Auto, in dem er als Mitfahrer sitzt (vom Mehrspieler-Modul jedes Bild gesetzt) */
  rideCar: Vehicle | null = null;

  constructor(readonly id: string, state: NetState, private scene: THREE.Scene, layer: HTMLElement, guest: boolean) {
    this.state = state;
    this.guest = guest;
    this.char = new Character('civilian', state.o, 100, null, state.n);
    this.outfitKey = JSON.stringify(state.o);
    this.char.position.set(state.p[0], state.p[1], state.p[2]);
    this.char.heading = state.p[3];
    scene.add(this.char.object);

    this.tag = document.createElement('div');
    this.tag.className = 'nametag';
    this.tagName = document.createElement('span');
    this.tagName.className = 'nt-name';
    this.tagInfo = document.createElement('span');
    this.tagInfo.className = 'nt-info';
    this.tagGang = document.createElement('span');
    this.tagGang.className = 'nt-gang';
    this.bubble = document.createElement('div');
    this.bubble.className = 'bubble hidden';
    this.tag.append(this.bubble, this.tagGang, this.tagName, this.tagInfo);
    layer.appendChild(this.tag);
    this.apply(state, performance.now(), true);
  }

  get position(): THREE.Vector3 {
    return this.car ? this.car.position : this.char.position;
  }

  get name(): string {
    return this.state.n;
  }

  /** Neuer (geprüfter) Zustand vom Netz */
  apply(s: NetState, now: number, first = false): void {
    const prev = this.state;
    this.state = s;
    this.buf.push(s.t, now, s.p[0], s.p[1], s.p[2], s.p[3], s.p[4]);
    const ok = JSON.stringify(s.o);
    if (ok !== this.outfitKey) {
      this.outfitKey = ok;
      this.char.setOutfit(s.o);
      if (!this.char.seated) this.char.model.setPose(s.pose);
      if (!this.char.alive) this.char.model.setKnockedOut(true);
    }
    if (s.n !== prev.n) this.char.name = s.n;
    if (first || s.ko !== prev.ko) {
      if (s.ko && this.char.alive) this.char.knockOut();
      else if (!s.ko && !this.char.alive) this.char.revive(1);
    }
    if (!this.char.seated) this.char.model.setPose(s.pose);
    this.syncCar(s.car);
  }

  private syncCar(c: NetCar | null): void {
    if (!c || this.state.ride) {
      if (this.car) {
        this.car.dispose();
        this.car = null;
        this.carKind = '';
        this.tuneKey = '';
        // Figur steht dort, wo das Auto war (Tür)
        this.char.inVehicle = false;
      }
      return;
    }
    if (!this.car || this.carKind !== c.k) {
      this.car?.dispose();
      this.car = new Vehicle(c.k, c.c);
      this.car.occupied = true;
      this.carKind = c.k;
      this.tuneKey = '';
      this.car.position.set(this.state.p[0], this.state.p[1], this.state.p[2]);
      this.car.heading = this.state.p[3];
      this.scene.add(this.car.object);
    }
    const key = `${c.c}|${c.f}|${c.ne}|${c.ri}|${c.sp}|${c.ti}`;
    if (key !== this.tuneKey) {
      this.tuneKey = key;
      this.car.applyTune({ ...defaultTune(c.c), finish: c.f, neon: c.ne, rims: c.ri, spoiler: c.sp, tint: c.ti });
    }
    this.car.siren = c.si;
    this.car.braking = c.br;
    this.car.health = c.hp;
  }

  /** Kurz die Sprechblase zeigen (und den Mund bewegen) */
  say(text: string, style: string): void {
    this.bubble.textContent = text;
    this.bubble.className = `bubble ${style}`;
    this.bubbleT = Math.min(9, 3.5 + text.length * 0.06);
    this.talkT = Math.min(4, 1 + text.length * 0.05);
  }

  /** Schlag-Animation (er hat jemanden geschlagen) */
  punch(): void {
    if (!this.car) this.char.model.punch();
  }

  update(dt: number, now: number, city: City, ground: Ground): void {
    const s = this.state;
    this.shown = this.sameRoom && !s.ride;
    this.buf.sample(now, this.snap);
    const sn = this.snap;
    if (this.car) {
      const v = this.car;
      v.position.set(sn.x, v.position.y, sn.z);
      v.heading = sn.h;
      v.speed = sn.s;
      v.steer += ((s.car?.st ?? 0) * 0.55 - v.steer) * Math.min(1, dt * 10);
      v.object.visible = this.shown;
      this.char.inVehicle = true;
      // sitzt sichtbar am Steuer (Ersatzmodell ohne Innenraum: unsichtbar)
      if (v.seatOf(this.char) !== 0 && !v.seat(0, this.char)) this.char.object.visible = false;
      v.updateVisual(dt, city);
      this.char.position.copy(v.position);
    } else if (this.rideCar && !s.in) {
      // Mitfahrer: Platz im Auto des Fahrers (dessen Auto aktualisiert die Figur)
      const v = this.rideCar;
      this.char.inVehicle = true;
      if (v.seatOf(this.char) < 0) {
        const i = v.freeSeat(1);
        if (i < 0 || !v.seat(i, this.char)) this.char.object.visible = false;
      }
      this.char.position.copy(v.position);
    } else {
      if (this.char.seatedIn) this.char.seatedIn.unseat(this.char);
      this.char.inVehicle = false;
      this.char.object.visible = this.shown;
      this.char.position.set(sn.x, this.char.position.y, sn.z);
      this.char.heading = sn.h;
      this.char.speed = Math.abs(sn.s);
      // Reden ohne eigenes Emote: Gesprächs-Animation
      this.talkT -= dt;
      if (s.pose === 'none') this.char.model.setPose(this.talkT > 0 && this.char.speed < 0.3 ? 'talk' : 'none');
      this.char.update(dt, ground);
    }
    this.bubbleT -= dt;
  }

  /** Namensschild über dem Kopf; `viewerJob` = eigener Dienst (Polizei sieht Fahndungssterne) */
  updateTag(camera: THREE.Camera, viewer: THREE.Vector3, w: number, h: number, viewerJob: JobId): void {
    const p = this.position;
    const d = p.distanceTo(viewer);
    const maxD = this.bubbleT > 0 ? 45 : 28;
    if (!this.shown || d > maxD) { this.tag.style.display = 'none'; return; }
    head.copy(p);
    head.y += this.car ? SPECS[this.car.kind].bodyH + SPECS[this.car.kind].cabinH + 0.9 : this.char.alive ? 2.05 : 0.7;
    proj.copy(head).project(camera);
    if (proj.z > 1 || Math.abs(proj.x) > 1.2 || Math.abs(proj.y) > 1.2) { this.tag.style.display = 'none'; return; }
    const s = this.state;
    const ji = JOB_INFO[s.job];
    const stars = viewerJob === 'police' && s.w > 0 ? ' ' + '★'.repeat(s.w) : '';
    const status = s.ko ? ' · bewusstlos' : s.pose === 'cuffed' ? ' · gefesselt' : '';
    const key = `${s.n}|${s.job}|${stars}|${status}|${this.guest}|${this.muted}|${s.g}|${s.gc}|${s.gl}|${this.admin}`;
    if (key !== this.tagKey) {
      this.tagKey = key;
      this.tagName.textContent = `${ji.icon ? ji.icon + ' ' : ''}${s.n}${this.guest ? ' (Gast)' : ''}${this.muted ? ' 🔇' : ''}`;
      this.tagName.style.color = this.admin ? '' : ji.color;
      this.tag.classList.toggle('admin', this.admin);
      if (this.admin) this.tagName.textContent = `⚑ ADMIN · ${this.tagName.textContent}`;
      this.tagInfo.textContent = `${stars}${status}`;
      this.tagGang.textContent = s.g ? `◆ ${s.g}${s.gl ? ' ★' : ''}` : '';
      this.tagGang.style.color = s.gc;
    }
    const x = (proj.x * 0.5 + 0.5) * w;
    const y = (-proj.y * 0.5 + 0.5) * h;
    const scale = THREE.MathUtils.clamp(1.25 - d / 40, 0.6, 1.1);
    this.tag.style.display = '';
    this.tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(2)})`;
    this.tag.style.opacity = String(THREE.MathUtils.clamp((maxD - d) / 8, 0, 1));
    this.bubble.classList.toggle('hidden', this.bubbleT <= 0);
  }

  dispose(): void {
    this.char.seatedIn?.unseat(this.char);
    this.char.dispose();
    this.car?.dispose();
    this.tag.remove();
  }
}
