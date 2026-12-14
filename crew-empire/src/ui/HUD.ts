// Bildschirm-Oberfläche (HTML über dem 3D-Bild): Level, Geld, Crew, Hinweise, Minikarte.
import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import type { Character } from '../entities/Character';
import { CREW_COLOR, factionById } from '../game/Factions';
import { rankTitle, xpToNext } from '../game/Progression';
import type { GameStateData } from '../game/State';
import type { Spot } from '../game/Turf';
import { worldMapImage, MAP_BOUNDS, MAP_SCALE } from './WorldMapImage';
import type { City } from '../world/City';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface HudFrame {
  state: GameStateData;
  player: Character;
  crew: Character[];
  crewCapacity: number;
  rivals: Character[];
  spots: Spot[];
  ownedSpots: number;
  capture: Spot | null;
  /** Gang-Übernahme: eigener Text und Fortschritt */
  captureLabel: string | null;
  captureProgress: number;
  action: string | null;
  objective: string;
  cameraYaw: number;
  jobTarget: THREE.Vector3 | null;
  jobGivers: THREE.Vector3[];
  hq: THREE.Vector3;
  clock: string;
  stars: number;
  /** Sterne blinken, solange die Polizei dich gerade nicht sieht */
  starsBlink: boolean;
  vehicle: { kmh: number; label: string; health: number; radio: boolean; /** Tank 0..1, -1 = Dienstwagen */ fuel: number } | null;
  /** GPS-Ziel (Taxi-Fahrgast, Wegpunkt …) */
  waypoint: THREE.Vector3 | { x: number; z: number } | null;
  /** Navi: Weg entlang der Straßen zum Ziel */
  route: { x: number; z: number }[];
  police: THREE.Vector3[];
  /** andere echte Spieler (Farbe nach Dienst) */
  players: { x: number; z: number; color: string }[];
  cars: THREE.Vector3[];
  /** Orte: Wohnungen (weiß = zu kaufen, grün = deine), Tuning (pink) */
  pois: { x: number; z: number; color: string }[];
}

export class HUD {
  private last = new Map<string, string>();
  private mm: CanvasRenderingContext2D;
  private mmCanvas: HTMLCanvasElement;
  private mmTimer = 0;
  private crewListKey = '';

  constructor(bus: EventBus, private camera: THREE.Camera, private city: City) {
    this.mmCanvas = $<HTMLCanvasElement>('minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.mmCanvas.width = 160 * dpr;
    this.mmCanvas.height = 160 * dpr;
    this.mm = this.mmCanvas.getContext('2d')!;
    this.mm.scale(dpr, dpr);

    bus.on('toast', ({ text, kind }) => this.toast(text, kind));
    bus.on('reward', ({ xp, cash, at }) => {
      const parts = [];
      if (xp) parts.push(`+${xp} XP`);
      if (cash) parts.push(`+${cash} $`);
      if (parts.length) this.floater(parts.join('  '), at);
    });
    bus.on('levelUp', ({ level }) => this.levelUp(level));
  }

  show(v: boolean): void {
    $('hud').classList.toggle('hidden', !v);
  }

  private set(id: string, value: string, prop: 'text' | 'width' = 'text'): void {
    const key = `${id}:${prop}`;
    if (this.last.get(key) === value) return;
    this.last.set(key, value);
    const el = $(id);
    if (prop === 'text') el.textContent = value;
    else el.style.width = value;
  }

  toast(text: string, kind: 'info' | 'good' | 'bad' | 'level' = 'info'): void {
    const box = $('toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    box.appendChild(el);
    while (box.children.length > 4) box.firstElementChild?.remove();
    setTimeout(() => el.remove(), 3300);
  }

  /** Kurzer weißer Blitz über dem Bild (Rotlichtblitzer) */
  flash(): void {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none;background:#fff;opacity:.85;transition:opacity .45s ease-out';
    document.body.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '0'; }));
    setTimeout(() => el.remove(), 600);
  }

  floater(text: string, at?: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'floater';
    el.textContent = text;
    let x = window.innerWidth / 2;
    let y = window.innerHeight * 0.42;
    if (at) {
      const p = at.clone().add(new THREE.Vector3(0, 2.2, 0)).project(this.camera);
      if (p.z < 1) {
        x = (p.x * 0.5 + 0.5) * window.innerWidth;
        y = (-p.y * 0.5 + 0.5) * window.innerHeight;
      }
    }
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    $('floaters').appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  private levelUp(level: number): void {
    const el = $('levelup');
    $('levelup-num').textContent = String(level);
    $('levelup-text').textContent = `${rankTitle(level)} · Crew-Plätze erweitert`;
    el.classList.remove('hidden');
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    setTimeout(() => el.classList.add('hidden'), 2700);
  }

  update(dt: number, f: HudFrame): void {
    const s = f.state;
    this.set('level-num', String(s.level));
    this.set('rank', rankTitle(s.level));
    this.set('crew-name', s.crewName);
    const need = xpToNext(s.level);
    this.set('xp-fill', `${Math.min(100, (s.xp / need) * 100).toFixed(1)}%`, 'width');
    this.set('xp-text', `${s.xp} / ${need} XP`);
    this.set('cash', s.cash.toLocaleString('de-DE'));
    this.set('clock', f.clock);
    const starKey = `${f.stars}${f.starsBlink}`;
    if (this.last.get('stars') !== starKey) {
      this.last.set('stars', starKey);
      const st = $('stars');
      st.innerHTML = f.stars > 0 ? Array.from({ length: 5 }, (_, i) => `<span class="${i < f.stars ? 'on' : ''}">★</span>`).join('') : '';
      st.classList.toggle('blink', f.starsBlink);
    }
    $('speedo').classList.toggle('hidden', !f.vehicle);
    $('car-buttons').classList.toggle('hidden', !f.vehicle);
    $('foot-buttons').classList.toggle('hidden', !!f.vehicle);
    if (f.vehicle) {
      this.set('speed-num', String(Math.round(f.vehicle.kmh)));
      this.set('car-name', f.vehicle.label);
      this.set('car-health-fill', `${Math.round(f.vehicle.health * 100)}%`, 'width');
      const fuel = f.vehicle.fuel;
      this.set('car-fuel-fill', `${Math.round(Math.max(0, fuel) * 100)}%`, 'width');
      const fk = fuel < 0 ? 'off' : fuel < 0.15 ? 'low' : 'ok';
      if (this.last.get('fuel') !== fk) { this.last.set('fuel', fk); $('car-fuel').className = fk; }
      const rk = String(f.vehicle.radio);
      if (this.last.get('radio') !== rk) { this.last.set('radio', rk); $('btn-radio').classList.toggle('on', f.vehicle.radio); }
    }
    this.set('player-hp-fill', `${(f.player.hp / f.player.maxHp) * 100}%`, 'width');
    this.set('objective', f.objective);

    // Crew-Liste
    const key = f.crew.map((c) => `${c.name}${c.alive ? 1 : 0}${Math.round((c.hp / c.maxHp) * 20)}`).join('|');
    if (key !== this.crewListKey) {
      this.crewListKey = key;
      $('crew-list').innerHTML = f.crew.map((c) =>
        `<div class="member ${c.alive ? '' : 'ko'}"><span>${c.name}</span><div class="hp"><div style="width:${(c.hp / c.maxHp) * 100}%"></div></div></div>`).join('');
    }

    // Eroberungsbalken
    const cap = $('capture');
    if (f.capture) {
      cap.classList.add('show');
      const guards = f.capture.guards.filter((g) => g.alive).length;
      this.set('capture-label', f.captureLabel ?? (guards > 0 ? `Schalte die Wache aus (${guards})` : `Erobere „${f.capture.name}“`));
      this.set('capture-fill', `${(f.captureLabel ? f.captureProgress : f.capture.progress) * 100}%`, 'width');
    } else cap.classList.remove('show');

    // Aktions-Button
    const btn = $('btn-action');
    btn.classList.toggle('hidden', !f.action);
    if (f.action) this.set('action-label', f.action);

    this.mmTimer -= dt;
    if (this.mmTimer <= 0) {
      this.mmTimer = 1 / 20;
      this.drawMinimap(f);
    }
  }

  private drawMinimap(f: HudFrame): void {
    const ctx = this.mm;
    const size = 160;
    const R = size / 2;
    const scale = R / (f.vehicle ? 130 : 85); // Radius: 85 m zu Fuß, 130 m im Auto
    const p = f.player.position;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(R, R, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#0f4c6e';
    ctx.fillRect(0, 0, size, size);
    // Karte dreht mit der Kamera: oben = Blickrichtung
    ctx.translate(R, R);
    ctx.rotate(f.cameraYaw);
    ctx.scale(scale, scale);
    ctx.translate(-p.x, -p.z);

    // Landkarte (Gelände, Straßen, Blöcke) als fertiges Bild – nur der sichtbare Ausschnitt
    const img = worldMapImage(this.city);
    const B = MAP_BOUNDS, k = MAP_SCALE, r = 200;
    const sx = Math.max(0, (p.x - r - B.x0) * k), sz = Math.max(0, (p.z - r - B.z0) * k);
    const sw = Math.min(img.width - sx, 2 * r * k), sh = Math.min(img.height - sz, 2 * r * k);
    if (sw > 0 && sh > 0) ctx.drawImage(img, sx, sz, sw, sh, B.x0 + sx / k, B.z0 + sz / k, sw / k, sh / k);
    // HQ
    ctx.fillStyle = CREW_COLOR;
    ctx.fillRect(f.hq.x - 3, f.hq.z - 3, 6, 6);
    // Reviere
    for (const s of f.spots) {
      ctx.fillStyle = s.gangColor ?? (s.owner === 0 ? CREW_COLOR : factionById(s.owner)!.color);
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(s.position.x, s.position.z, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Telefonzellen / Auftragsziel
    ctx.fillStyle = '#5ce1ff';
    for (const g of f.jobGivers) ctx.fillRect(g.x - 2.5, g.z - 2.5, 5, 5);
    if (f.jobTarget) {
      ctx.strokeStyle = '#5ce1ff';
      ctx.lineWidth = 2.5 / scale;
      ctx.beginPath();
      ctx.arc(f.jobTarget.x, f.jobTarget.z, 6 + Math.sin(performance.now() / 150) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Orte (Wohnungen, Werkstatt)
    for (const o of f.pois) {
      ctx.fillStyle = '#111';
      ctx.fillRect(o.x - 4, o.z - 4, 8, 8);
      ctx.fillStyle = o.color;
      ctx.fillRect(o.x - 2.8, o.z - 2.8, 5.6, 5.6);
    }
    // Fahrzeuge & Polizei
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (const c of f.cars) ctx.fillRect(c.x - 1.4, c.z - 1.4, 2.8, 2.8);
    const blink = Math.floor(performance.now() / 250) % 2;
    for (const c of f.police) {
      ctx.fillStyle = blink ? '#ff3d5a' : '#3d7bff';
      ctx.beginPath();
      ctx.arc(c.x, c.z, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // andere Spieler: Raute mit dunklem Rand
    for (const o of f.players) {
      ctx.save();
      ctx.translate(o.x, o.z);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#111';
      ctx.fillRect(-4.2, -4.2, 8.4, 8.4);
      ctx.fillStyle = o.color;
      ctx.fillRect(-3, -3, 6, 6);
      ctx.restore();
    }
    // GPS-Ziel
    if (f.waypoint) {
      ctx.strokeStyle = '#ff3d8b';
      ctx.lineWidth = 3.5 / scale;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.z);
      for (const q of f.route) ctx.lineTo(q.x, q.z);
      ctx.lineTo(f.waypoint.x, f.waypoint.z);
      ctx.stroke();
      ctx.fillStyle = '#ff3d8b';
      ctx.beginPath();
      ctx.arc(f.waypoint.x, f.waypoint.z, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Figuren
    for (const r of f.rivals) {
      if (!r.alive) continue;
      ctx.fillStyle = '#ff4a5a';
      ctx.fillRect(r.position.x - 1.3, r.position.z - 1.3, 2.6, 2.6);
    }
    for (const c of f.crew) {
      ctx.fillStyle = c.alive ? CREW_COLOR : '#6b5a2a';
      ctx.beginPath();
      ctx.arc(c.position.x, c.position.z, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Ziel außerhalb der Karte → Pfeil am Rand
    for (const [tgt, col] of [[f.jobTarget, '#5ce1ff'], [f.waypoint, '#ff3d8b']] as const) {
      if (!tgt) continue;
      const dx = tgt.x - p.x, dz = tgt.z - p.z;
      const c = Math.cos(f.cameraYaw), s = Math.sin(f.cameraYaw);
      const rx = dx * c - dz * s, rz = dx * s + dz * c;
      const dist = Math.hypot(rx, rz) * scale;
      if (dist > R - 8) {
        const a = Math.atan2(rz, rx);
        ctx.fillStyle = col;
        ctx.beginPath();
        const ex = R + Math.cos(a) * (R - 8), ey = R + Math.sin(a) * (R - 8);
        ctx.moveTo(ex + Math.cos(a) * 7, ey + Math.sin(a) * 7);
        ctx.lineTo(ex + Math.cos(a + 2.4) * 6, ey + Math.sin(a + 2.4) * 6);
        ctx.lineTo(ex + Math.cos(a - 2.4) * 6, ey + Math.sin(a - 2.4) * 6);
        ctx.fill();
      }
    }
    // Spieler-Pfeil in der Mitte
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(f.cameraYaw - f.player.heading + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
