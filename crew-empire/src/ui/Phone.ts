// Das Handy: zentrale RP-Oberfläche. Karte mit GPS, Aufträge, Garage & Autohaus, Crew, Konto,
// Aussehen und Einstellungen. Das Spiel läuft weiter, während das Handy offen ist.
import type { BoardRow, RaceStats } from '../net/Cloud';
import type { Sms } from '../game/Messages';
import { ago, type Post } from '../game/Feed';
import type { Bill } from '../game/Bills';
import { GANG_COLORS, GANG_PRICE, type Gang } from '../game/Gang';
import { pricePerLiter } from '../game/Fuel';
import type { ItemDef, ItemId } from '../game/Items';
import type * as THREE from 'three';
import { QUALITY_LABEL, QUALITY_ORDER, type QualityLevel } from '../config';
import { SPECS, type VehicleKind } from '../entities/Vehicle';
import { CREW_COLOR, factionById } from '../game/Factions';
import { rankTitle, xpToNext } from '../game/Progression';
import type { GameStateData } from '../game/State';
import type { Spot } from '../game/Turf';
import { CITY, type City, type PropertyDef } from '../world/City';
import { WORLD } from '../world/WorldMap';
import { MAP_BOUNDS, townLabels, worldMapImage } from './WorldMapImage';
import { JOB_DEFS } from '../game/Roleplay';
import { JOB_IDS, type JobId } from '../net/Protocol';
import { JOB_INFO } from '../net/RemotePlayer';
import { JOB_TITLE, QUESTIONS, STAFF_JOBS, type Application, type StaffJob, type StaffRole } from '../net/Staff';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Was das Handy vom Spiel braucht (hält Phone unabhängig von Game). */
export interface PhoneHost {
  state: GameStateData;
  city: City;
  clock(): string;
  /** Spielstunde 0..24 (für Spritpreise) */
  hour(): number;
  playerPos(): THREE.Vector3;
  playerHeading(): number;
  spots(): Spot[];
  booths(): THREE.Vector3[];
  crewInfo(): { names: string[]; capacity: number; nextCost: number };
  waypoint: { x: number; z: number } | null;
  /** Navi-Route entlang der Straßen */
  gpsRoute: { x: number; z: number }[];
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
  nearestEnemySpot(): THREE.Vector3 | null;
  nearestBooth(): THREE.Vector3 | null;
  nearestTaxi(): THREE.Vector3 | null;
  deliverVehicle(index: number): string;
  buyVehicle(kind: VehicleKind, color: string): string;
  openCreator(): void;
  quality: QualityLevel;
  setQuality(q: QualityLevel): void;
  /** Leistungstest starten */
  benchmark(): void;
  muted: boolean;
  setMuted(m: boolean): void;
  radio: boolean;
  toggleRadio(): void;
  incomeInfo(): string;
  properties(): { def: PropertyDef; owned: boolean }[];
  tuningPoint: THREE.Vector3;
  reset(): void;
  click(): void;
  toast(text: string): void;
  bag: PhoneBag;
  rp: PhoneRp;
  work: PhoneWork;
}

/** Jobcenter fürs Handy */
export interface PhoneWork {
  rows(): { id: string; icon: string; name: string; text: string; pay: string; lock: string | null; active: boolean }[];
  /** laufende Schicht (HUD-Text) oder null */
  readonly status: string | null;
  readonly shifts: number;
  quit(): void;
  gpsCenter(): void;
  gpsFishing(): void;
}

export interface PhonePlayer {
  id: string;
  name: string;
  job: JobId;
  /** Meter, −1 = nicht sichtbar (Wohnung / Mitfahrer) */
  dist: number;
  wanted: number;
  muted: boolean;
  guest: boolean;
  x: number;
  z: number;
}

/** Rollenspiel & Mehrspieler fürs Handy */
export interface PhoneRp {
  job: JobId;
  setJob(j: JobId): void;
  dutyCar(): void;
  onDuty(j: JobId): number;
  status: 'offline' | 'connecting' | 'online' | 'failed';
  label: string;
  count: number;
  players(): PhonePlayer[];
  mute(id: string): void;
  call(text: string): void;
  server: string | null;
  /** false = Adresse ungültig */
  setServer(url: string | null): boolean;
  openChat(): void;
  /** Straßenrennen ausschreiben (nur am Steuer) */
  race(): void;
  readonly inCar: boolean;
  /** Cloud-Speicher: on = aktiv, read = nur lesen, off = nur auf diesem Gerät */
  readonly cloud: 'on' | 'read' | 'off';
  readonly board: BoardRow[] | null;
  readonly boardSlow: boolean;
  readonly raceStats: RaceStats | null;
  readonly sms: PhoneSms;
  readonly feed: PhoneFeed;
  /** anrufen. null = es klingelt, sonst Hinweis */
  dial(id: string): string | null;
  /** überweisen. null = ok, sonst Hinweis */
  wire(id: string, n: number): string | null;
  readonly gang: PhoneGang;
  readonly bills: PhoneBills;
  readonly staff: PhoneStaff;
}

/** Rollen, Bewerbungen und Admin-Werkzeuge */
export interface PhoneStaff {
  readonly admin: boolean;
  /** cloud = Claude-Konto, server = eigener Server (Admin-Schlüssel), local = Einzelspieler */
  readonly kind: 'cloud' | 'server' | 'local';
  myRole(): StaffJob | null;
  myApp(): Application | null;
  mayWork(j: JobId): boolean;
  apps(): Application[];
  staff(): StaffRole[];
  /** online-Spieler mit Konto-Kennung (für direkte Rollenvergabe) */
  players(): { id: string; uid: string; name: string; verified: boolean; role: StaffJob | null; admin: boolean }[];
  decide(uid: string, ok: boolean): Promise<string | null>;
  grant(uid: string, name: string, job: StaffJob): Promise<string | null>;
  revoke(uid: string): Promise<string | null>;
  /** zum Spieler springen (Admin) */
  teleport(id: string): string | null;
  readonly adminSkin: boolean;
  toggleAdminSkin(): void;
  /** GPS zum Revier / Krankenhaus */
  gpsStation(j: StaffJob): void;
  adminKey: string;
  setAdminKey(k: string): void;
}

export interface PhoneBills {
  list(): readonly Bill[];
  /** null = bezahlt, sonst Hinweis */
  pay(i: number): string | null;
  decline(i: number): void;
}

export interface PhoneGang {
  readonly mine: Gang | null;
  found(name: string, color: string): string | null;
  leave(): void;
  members(): { id: string; name: string; leader: boolean }[];
}

/** Birdy: öffentliche und anonyme Posts */
export interface PhoneFeed {
  unread(dark?: boolean): number;
  list(dark: boolean): readonly Post[];
  read(dark: boolean): void;
  /** null = gepostet, sonst Hinweis */
  post(tx: string, dark: boolean): string | null;
}

/** Rucksack: Gegenstände benutzen und verschenken */
export interface PhoneBag {
  list(): (ItemDef & { n: number })[];
  /** null = ok, sonst Hinweis */
  use(id: ItemId): string | null;
  give(id: ItemId): string | null;
  /** an den Spieler direkt daneben verkaufen (öffnet die Preisauswahl) */
  sell(id: ItemId): string | null;
}

/** Handy-Nachrichten an andere Spieler */
export interface PhoneSms {
  readonly unread: number;
  list(): { id: string; name: string; number: string; online: boolean; unread: number; last: string }[];
  thread(id: string): { name: string; number: string; online: boolean; msgs: readonly Sms[] } | null;
  /** null = gesendet, sonst Fehlertext */
  send(id: string, tx: string): string | null;
  read(id: string): void;
}

export const SHOP: { kind: VehicleKind; price: number; colors: string[] }[] = [
  { kind: 'van', price: 1500, colors: ['#f2f2f2', '#2b6cb0', '#c9a227'] },
  { kind: 'sedan', price: 2500, colors: ['#1d3557', '#b5e6d8', '#f7b9c8', '#141414'] },
  { kind: 'suv', price: 4500, colors: ['#141414', '#f2f2f2', '#6b8f71'] },
  { kind: 'muscle', price: 6500, colors: ['#ff6a3d', '#141414', '#38e8ff'] },
  { kind: 'sport', price: 12000, colors: ['#ff2e63', '#ffd166', '#7cff6b', '#b46bff'] },
];

type App = 'home' | 'map' | 'jobs' | 'garage' | 'homes' | 'crew' | 'bank' | 'settings' | 'duty' | 'players' | 'sms' | 'bag' | 'birdy' | 'gang' | 'admin';

const APPS: { id: App | 'style' | 'radio'; label: string; icon: string; bg: string }[] = [
  { id: 'admin', label: 'Admin', icon: '⚑', bg: 'linear-gradient(135deg,#ffd76a,#b8860b)' },
  { id: 'players', label: 'Spieler', icon: '🌐', bg: 'linear-gradient(135deg,#7f5cff,#2d1b8a)' },
  { id: 'sms', label: 'Nachrichten', icon: '💬', bg: 'linear-gradient(135deg,#5cff8a,#16a34a)' },
  { id: 'birdy', label: 'Birdy', icon: '🐦', bg: 'linear-gradient(135deg,#5cc8ff,#1d6fd8)' },
  { id: 'duty', label: 'Dienst', icon: '🪪', bg: 'linear-gradient(135deg,#4aa3ff,#c8102e)' },
  { id: 'map', label: 'Karte', icon: '🗺️', bg: 'linear-gradient(135deg,#2ec4b6,#1d6fa5)' },
  { id: 'jobs', label: 'Jobs', icon: '💼', bg: 'linear-gradient(135deg,#ffc23d,#ff7a3d)' },
  { id: 'garage', label: 'Garage', icon: '🚗', bg: 'linear-gradient(135deg,#ff3d8b,#8a3dff)' },
  { id: 'homes', label: 'Immobilien', icon: '🏠', bg: 'linear-gradient(135deg,#7cffb2,#2ec4b6)' },
  { id: 'crew', label: 'Crew', icon: '👥', bg: 'linear-gradient(135deg,#ffd166,#b8860b)' },
  { id: 'gang', label: 'Gang', icon: '🏴', bg: 'linear-gradient(135deg,#3a3a46,#111118)' },
  { id: 'bag', label: 'Rucksack', icon: '🎒', bg: 'linear-gradient(135deg,#c08a52,#6b4423)' },
  { id: 'bank', label: 'Konto', icon: '💳', bg: 'linear-gradient(135deg,#55ff9a,#1f8a5a)' },
  { id: 'style', label: 'Aussehen', icon: '👕', bg: 'linear-gradient(135deg,#ff9ac1,#ff3d8b)' },
  { id: 'radio', label: 'Radio', icon: '📻', bg: 'linear-gradient(135deg,#38e8ff,#3d5bff)' },
  { id: 'settings', label: 'Einstellungen', icon: '⚙️', bg: 'linear-gradient(135deg,#8892a6,#3a4152)' },
];

// Kartenausschnitte in Weltkoordinaten: Solara Bay (Stadt + Strand) oder das ganze Land
const CITY_VIEW = { x0: -CITY.half - 12, x1: CITY.shore + 40, z0: 0, z1: 0 };
{
  const w = CITY_VIEW.x1 - CITY_VIEW.x0;
  CITY_VIEW.z0 = -w / 2;
  CITY_VIEW.z1 = w / 2;
}
const LAND_VIEW = (() => {
  const side = Math.max(CITY.shore + 60 - (WORLD.minX - 20), WORLD.maxZ - WORLD.minZ + 40);
  const cx = (WORLD.minX - 20 + CITY.shore + 60) / 2, cz = (WORLD.minZ + WORLD.maxZ) / 2;
  return { x0: cx - side / 2, x1: cx + side / 2, z0: cz - side / 2, z1: cz + side / 2 };
})();
let MAP = CITY_VIEW;

export class Phone {
  private app: App = 'home';
  private openState = false;
  private mapTimer = 0;
  private resetArmed = false;
  /** offenes Gespräch in „Nachrichten“ */
  private smsWith: string | null = null;
  private darkTab = false;
  private gangColor: string = GANG_COLORS[0];

  /** Birdy: ist der anonyme Kanal offen? */
  get birdyDark(): boolean {
    return this.darkTab;
  }

  constructor(private host: PhoneHost) {
    $('btn-phone').addEventListener('click', () => this.toggle());
    $('phone-home').addEventListener('click', () => (this.app === 'home' ? this.close() : this.go('home')));
    // Tippen neben das Handy schließt es
    $('phone').addEventListener('click', (e) => { if (e.target === $('phone')) this.close(); });
    // Touch-Events nicht zum Spiel (Kamera) durchreichen
    for (const ev of ['touchstart', 'touchmove'] as const) $('phone').addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyP' || (e.code === 'Escape' && this.openState)) this.toggle();
    });
  }

  get isOpen(): boolean {
    return this.openState;
  }

  /** Daten einer App haben sich geändert (z. B. Bestenliste) – neu zeichnen, wenn sie offen ist */
  refresh(app: App): void {
    if (!this.openState || this.app !== app) return;
    const inp = document.activeElement;
    if (inp instanceof HTMLInputElement) {
      if (inp.id !== 'sms-input' && inp.id !== 'post-input') return;
      // im Gespräch: neu zeichnen, getippten Text und Fokus behalten
      const text = inp.value;
      this.go(app);
      const again = document.getElementById(inp.id) as HTMLInputElement | null;
      if (again) { again.value = text; again.focus(); }
      return;
    }
    this.go(app);
  }

  /** ist gerade diese App (und bei Nachrichten: dieses Gespräch) offen? */
  viewing(app: App, chat?: string): boolean {
    return this.openState && this.app === app && (chat === undefined || this.smsWith === chat);
  }

  /** Gespräch mit einem Spieler öffnen */
  openSms(id: string): void {
    this.smsWith = id;
    if (this.openState) this.go('sms');
    else this.openPhone('sms');
  }

  toggle(): void {
    if (this.openState) this.close();
    else this.openPhone();
  }

  openPhone(app: App = 'home'): void {
    this.openState = true;
    $('phone').classList.remove('hidden');
    this.host.click();
    this.go(app);
  }

  close(): void {
    this.openState = false;
    $('phone').classList.add('hidden');
  }

  /** jede Frame aufrufen: Uhr & Live-Karte aktualisieren */
  update(dt: number): void {
    if (!this.openState) return;
    $('phone-time').textContent = this.host.clock();
    if (this.app === 'map') {
      this.mapTimer -= dt;
      if (this.mapTimer <= 0) { this.mapTimer = 0.2; this.drawMap(); }
    }
  }

  private go(app: App): void {
    this.app = app;
    const scr = $('phone-screen');
    scr.scrollTop = 0;
    scr.innerHTML = this.render(app);
    this.bind(app);
    if (app === 'map') this.drawMap();
  }

  private header(title: string): string {
    return `<div class="phone-title"><button data-nav="home">‹</button>${title}</div>`;
  }

  private render(app: App): string {
    const h = this.host;
    const s = h.state;
    switch (app) {
      case 'home':
        return `<div class="phone-hello">${h.clock()}</div>
          <div class="phone-sub">Solara Bay · ${esc(s.playerName)} · Level ${s.level}</div>
          <div class="apps">${APPS.filter((a) => a.id !== 'admin' || h.rp.staff.admin).map((a) => `<button class="app" data-app="${a.id}"><i style="background:${a.bg}">${a.icon}</i>${a.label}${a.id === 'radio' ? (h.radio ? ' ●' : '') : ''}${a.id === 'sms' && h.rp.sms.unread ? `<b class="badge">${h.rp.sms.unread}</b>` : ''}${a.id === 'birdy' && h.rp.feed.unread() ? `<b class="badge">${Math.min(99, h.rp.feed.unread())}</b>` : ''}${a.id === 'admin' && openApps(h) ? `<b class="badge">${openApps(h)}</b>` : ''}</button>`).join('')}</div>`;
      case 'map':
        return `${this.header('Karte')}
          <div class="row2" style="margin-bottom:8px"><button class="pbtn${MAP === CITY_VIEW ? '' : ' alt'}" data-act="map-city">Solara Bay</button><button class="pbtn${MAP === LAND_VIEW ? '' : ' alt'}" data-act="map-land">Ganzes Land</button></div>
          <canvas id="phone-map" width="520" height="520"></canvas>
          <div class="legend"><span style="--c:#fff">Du</span><span style="--c:${CREW_COLOR}">HQ / deine Reviere</span><span style="--c:#ff4a5a">Feind-Revier</span><span style="--c:#5ce1ff">Telefonzelle</span><span style="--c:#4aa3ff">Polizei</span><span style="--c:#3dffa8">Jobcenter / Fischmarkt</span><span style="--c:#ff4b3a">Waffenladen</span><span style="--c:#ff3d8b">GPS / Tuning</span><span style="--c:#55ff9a">Wohnung</span></div>
          <div class="card" style="margin-top:10px"><div class="row2"><p>Tippe auf die Karte, um einen GPS-Wegpunkt zu setzen.</p><button class="pbtn alt" data-act="clear-wp">Löschen</button></div></div>`;
      case 'jobs': {
        const w = h.work;
        const rows = w.rows().map((r) => `<div class="card${r.active ? ' on' : ''}${r.lock ? ' locked' : ''}"><h4>${r.icon} ${esc(r.name)}${r.active ? ' · läuft' : ''}</h4><p>${esc(r.text)}</p><p class="lock">${r.lock ? `🔒 ${esc(r.lock)}` : `💵 ${esc(r.pay)}`}</p>${r.id === 'fishing' ? '<div class="row2" style="margin-top:8px"><span></span><button class="pbtn alt" data-act="fishgps">Angelplatz</button></div>' : ''}</div>`).join('');
        return `${this.header('Jobs')}
          <div class="card"><div class="row2"><div><h4>🏢 Jobcenter</h4><p>${w.status ? esc(w.status) : 'Jobs nimmst du am Schalter vor dem Jobcenter an. Das Fahrzeug steht dann in der Ladezone am Betriebshof.'} · Schichten: ${w.shifts}</p></div>
            ${w.status && !w.status.startsWith('🎣') ? '<button class="pbtn danger" data-act="workquit">Beenden</button>' : '<button class="pbtn" data-act="jobcenter">GPS</button>'}</div></div>
          ${rows}
          <div class="phone-title" style="font-size:16px;margin-top:16px">Nebenher</div>
          <div class="card"><h4>🚕 Taxifahrer</h4><p>Steig in ein Taxi – Fahrgäste melden sich automatisch. Schnell fahren gibt Trinkgeld. Fahrten bisher: ${s.taxiFares}</p>
            <div class="row2" style="margin-top:8px"><span></span><button class="pbtn" data-act="taxi">Taxi finden</button></div></div>
          <div class="card"><h4>📦 Kurier</h4><p>An Telefonzellen gibt es eilige Lieferungen. Erledigt: ${s.jobsDone}</p>
            <div class="row2" style="margin-top:8px"><span></span><button class="pbtn" data-act="booth">Zur Telefonzelle</button></div></div>
          <div class="card"><h4>⚑ Reviere</h4><p>Erobere Gang-Reviere mit deiner Crew. Sie bringen regelmäßig Geld. ${esc(h.incomeInfo())}</p>
            <div class="row2" style="margin-top:8px"><span></span><button class="pbtn" data-act="turf">Nächstes Revier</button></div></div>`;
      }
      case 'garage': {
        const owned = s.ownedVehicles.map((v, i) => `<div class="card"><div class="row2"><div><h4><span style="color:${v.color}">●</span> ${SPECS[v.kind].label}</h4><p>${Math.round(SPECS[v.kind].maxSpeed * (1 + 0.07 * (v.tune?.engine ?? 0)) * 3.6)} km/h Spitze${v.tune && (v.tune.engine || v.tune.neon || v.tune.spoiler) ? ' · getunt' : ''}</p></div><button class="pbtn" data-deliver="${i}">Herbringen</button></div></div>`).join('');
        const shop = SHOP.map((o) => {
          const sp = SPECS[o.kind];
          return `<div class="card"><div class="row2"><div><h4>${sp.label}</h4><p>${Math.round(sp.maxSpeed * 3.6)} km/h · ${o.price.toLocaleString('de-DE')} $</p></div>
            <button class="pbtn${s.cash < o.price ? ' alt' : ''}" data-buy="${o.kind}" ${s.cash < o.price ? 'disabled' : ''}>Kaufen</button></div>
            <div class="swatches" style="margin-top:8px">${o.colors.map((c, i) => `<button class="sw${i === 0 ? ' on' : ''}" data-color="${o.kind}" data-c="${c}" style="background:${c}"></button>`).join('')}</div></div>`;
        }).join('');
        const hr = Math.floor(h.hour());
        const stations = [...new Set(h.city.pumps.map((p) => p.station))];
        const eur = (n: number) => n.toFixed(2).replace('.', ',');
        const cheapest = Math.min(...stations.map((st) => pricePerLiter('super', st, hr)));
        const fuelCard = `<div class="card"><h4>⛽ Spritpreise (${hr} Uhr)</h4><p>Eigene Autos verbrauchen Sprit. Benziner tanken Super E10 oder Super Plus (etwas mehr Leistung), SUV, Lieferwagen und Taxi tanken Diesel. Morgens ist Sprit am teuersten, abends am günstigsten.</p>
          ${stations.map((st, i) => `<div class="row2" style="margin-top:8px"><div><b>${esc(st)}</b>${pricePerLiter('super', st, hr) === cheapest ? ' <span style="color:#55ff9a">· am günstigsten</span>' : ''}<br><small>Super ${eur(pricePerLiter('super', st, hr))} · Plus ${eur(pricePerLiter('plus', st, hr))} · Diesel ${eur(pricePerLiter('diesel', st, hr))} $/l</small></div><button class="pbtn" data-gas="${i}">GPS</button></div>`).join('')}</div>`;
        return `${this.header('Garage')}<div class="card"><div class="row2"><div><h4>🔧 Neon Motors Tuning</h4><p>Lack, Motor, Neon, Felgen, Spoiler. Einfach in die Halle fahren und anhalten.</p></div><button class="pbtn" data-act="tuning">GPS</button></div></div>${fuelCard}${owned || '<p>Noch keine Autos.</p>'}<div class="phone-title" style="font-size:16px;margin-top:16px">Autohaus „Bay Motors“</div>${shop}`;
      }
      case 'homes': {
        const list = h.properties().map(({ def, owned }, i) => `<div class="card"><div class="row2"><div><h4>${owned ? '✅' : '🏠'} ${esc(def.name)}</h4><p>${['Zimmer', 'Wohnung', 'Loft mit Meerblick', 'Penthouse mit Pool'][def.tier]} · ${owned ? 'Gehört dir' : `${def.price.toLocaleString('de-DE')} $`}</p></div><button class="pbtn${owned ? ' alt' : ''}" data-home="${i}">GPS</button></div></div>`).join('');
        return `${this.header('Immobilien')}<p style="font-size:12px;opacity:.75;margin:0 0 10px">Kaufen kannst du direkt an der Haustür. In deiner Wohnung: schlafen (Zeit vorspulen, heilen), Kleiderschrank, Fernsehen. Nach einem K.O. wachst du zu Hause auf.</p>${list}`;
      }
      case 'crew': {
        const c = h.crewInfo();
        return `${this.header('Crew')}
          <div class="card"><div class="row2"><div><h4>${esc(s.crewName)}</h4><p>${c.names.length} / ${c.capacity} Mitglieder</p></div><button class="pbtn" data-act="hq">Zum HQ</button></div></div>
          ${c.names.map((n) => `<div class="card"><h4>${esc(n)}</h4><p>Folgt dir und kämpft mit.</p></div>`).join('')}
          <p style="font-size:12px;opacity:.7">Neue Mitglieder rekrutierst du am goldenen HQ-Schild (${c.nextCost} $). Mehr Plätze gibt es mit höherem Level.</p>`;
      }
      case 'bank': {
        const need = xpToNext(s.level);
        return `${this.header('Konto')}
          <div class="card"><p>Kontostand</p><div class="big-num">${s.cash.toLocaleString('de-DE')} $</div></div>
          <div class="card"><h4>Level ${s.level} · ${rankTitle(s.level)}</h4><p>${s.xp} / ${need} XP</p></div>
          ${this.billsCard()}
          ${this.wireCard()}
          <div class="card"><p>Reviere: ${h.spots().filter((x) => x.owner === 0).length} / ${h.spots().length}<br>Rivalen ausgeschaltet: ${s.totalKos}<br>Kurierjobs: ${s.jobsDone} · Taxifahrten: ${s.taxiFares}<br>Fahrzeuge: ${s.ownedVehicles.length}</p></div>`;
      }
      case 'duty': {
        const rp = h.rp;
        const cards = JOB_IDS.map((j) => {
          const d = JOB_DEFS[j];
          const on = rp.job === j;
          const n = rp.onDuty(j);
          const locked = !rp.staff.mayWork(j);
          const app = rp.staff.myApp();
          const lockText = j === 'police' || j === 'medic'
            ? `<p class="lock">${locked
              ? app && app.job === j && app.status === 'open' ? '⏳ Bewerbung wird geprüft' : `🔒 Nur nach Bewerbung am Empfang ${j === 'police' ? 'im Polizeirevier' : 'im Krankenhaus'}${app && app.job === j && app.status === 'rejected' ? ' · letzte Bewerbung abgelehnt' : ''}`
              : rp.staff.admin && rp.staff.myRole() !== j ? '⚑ Admin' : '✅ Rolle vergeben'}</p>` : '';
          const btn = on ? (d.car ? `<button class="pbtn" data-act="dutycar">Dienstwagen</button>` : '')
            : locked ? `<button class="pbtn alt" data-station="${j}">GPS</button>`
            : `<button class="pbtn${j === 'civ' ? ' alt' : ''}" data-job="${j}">${j === 'civ' ? 'Dienst beenden' : 'Antreten'}</button>`;
          return `<div class="card${on ? ' on' : ''}${locked ? ' locked' : ''}"><div class="row2"><div><h4>${d.icon} ${d.label}${on ? ' · im Dienst' : ''}</h4><p>${d.text}${d.salary ? ` Gehalt: ${d.salary} $ alle 3 Min.` : ''}${j !== 'civ' ? ` · ${n} im Dienst` : ''}</p>${lockText}</div>
            ${btn}</div></div>`;
        }).join('');
        return `${this.header('Dienst')}<p style="font-size:12px;opacity:.75;margin:0 0 10px">Rollenspiel mit echten Spielern. Polizei und Sanitäter vergibt der Admin – bewirb dich am Empfang im Revier bzw. Krankenhaus. Mechaniker und Taxi kannst du frei wählen. Gehalt gibt es nur, wenn andere Spieler online sind.</p>${cards}`;
      }
      case 'players': {
        const rp = h.rp;
        const st = { online: `🟢 Verbunden · ${rp.count} in der Stadt`, connecting: '🟡 Verbinde …', offline: '⚪ Einzelspieler (kein Server)', failed: '🔴 Verbindung getrennt' }[rp.status];
        const list = rp.players().map((p) => {
          const ji = JOB_INFO[p.job];
          return `<div class="card"><div class="row2"><div><h4 style="color:${ji.color}">${ji.icon} ${esc(p.name)}${p.guest ? ' <small>(Gast)</small>' : ''}${p.wanted ? ` <span style="color:#ffd23f">${'★'.repeat(p.wanted)}</span>` : ''}</h4><p>${ji.label} · ${p.dist < 0 ? 'drinnen / unterwegs' : `${p.dist} m`}${p.muted ? ' · stumm' : ''}</p></div>
            <div style="display:flex;gap:6px"><button class="pbtn alt" data-ring="${esc(p.id)}">📞</button><button class="pbtn alt" data-sms="${esc(p.id)}">💬</button>${p.dist >= 0 ? `<button class="pbtn" data-gps="${esc(p.id)}">GPS</button>` : ''}<button class="pbtn alt" data-mute="${esc(p.id)}">${p.muted ? '🔊' : '🔇'}</button></div></div></div>`;
        }).join('');
        return `${this.header('Spieler')}
          <div class="card"><h4>${st}</h4><p>${rp.label ? `Raum: ${esc(rp.label)}` : 'Andere Spieler siehst du, sobald ihr im selben Raum seid.'}</p>
            <div class="row2" style="margin-top:8px"><button class="pbtn" data-act="chat">💬 Chat</button><button class="pbtn danger" data-act="call">📞 Notruf</button></div></div>
          <div class="card"><h4>🏁 Straßenrennen</h4><p>${rp.inCar ? 'Fahrer in der Nähe (140 m) werden gefragt, ob sie mitfahren. Allein fährst du gegen die Uhr.' : 'Setz dich ans Steuer, dann kannst du ein Rennen ausschreiben (oder /rennen im Chat).'}</p>
            <button class="pbtn" data-act="race" style="margin-top:8px"${rp.inCar ? '' : ' disabled'}>Rennen ausschreiben</button></div>
          ${this.boardCard()}
          ${list || '<p style="opacity:.7">Gerade ist niemand sonst online.</p>'}
          <div class="card"><h4>Server</h4><p>Eigener Mehrspieler-Server (Ordner <i>server/</i>), z. B. <i>meinserver.de</i>. Leer lassen = automatisch.</p>
            <input id="srv-url" class="pinput" placeholder="wss://…" value="${esc(rp.server ?? '')}" maxlength="200" />
            <div class="row2" style="margin-top:8px"><button class="pbtn alt" data-act="srv-clear">Automatisch</button><button class="pbtn" data-act="srv-save">Verbinden</button></div></div>
          ${rp.staff.kind === 'server' ? `<div class="card"><h4>⚑ Admin-Schlüssel</h4><p>Nur für den Server-Betreiber (ADMIN_KEY). ${rp.staff.admin ? 'Du bist als Admin angemeldet.' : ''}</p>
            <input id="admin-key" class="pinput" type="password" placeholder="Schlüssel" value="${esc(rp.staff.adminKey)}" maxlength="200" />
            <div class="row2" style="margin-top:8px"><span></span><button class="pbtn" data-act="admin-key">Anmelden</button></div></div>` : ''}`;
      }
      case 'admin':
        return this.renderAdmin();
      case 'sms':
        return this.renderSms();
      case 'birdy':
        return this.renderBirdy();
      case 'gang':
        return this.renderGang();
      case 'bag': {
        const items = h.bag.list().map((it) => `<div class="card"><h4>${it.icon} ${esc(it.name)} <small style="opacity:.7">×${it.n}</small></h4><p>${esc(it.text)}</p>
          <div class="bag-btns"><button class="pbtn alt" data-give="${it.id}">🎁 Schenken</button><button class="pbtn alt" data-sell="${it.id}">🏷️ Verkaufen</button>${it.id === 'lockpick' ? '' : `<button class="pbtn" data-use="${it.id}">Benutzen</button>`}</div></div>`).join('');
        return `${this.header('Rucksack')}
          ${items || '<p style="opacity:.7">Leer. In den Läden (gelb auf der Karte) gibt es Essen, Verbandskästen, Blumen und Werkzeug.</p>'}
          <p style="font-size:11px;opacity:.6;margin-top:8px">Schenken und Verkaufen gehen an den Spieler direkt neben dir (oder über sein Menü). Beim Verkaufen wählst du den Preis, der andere muss zustimmen.</p>`;
      }
      case 'settings':
        return `${this.header('Einstellungen')}
          <div class="card"><h4>Grafik</h4><div class="chips" style="margin-top:6px">${QUALITY_ORDER.map((q) => `<button class="chip${h.quality === q ? ' on' : ''}" data-q="${q}">${QUALITY_LABEL[q]}</button>`).join('')}</div>
            <p style="margin-top:8px">Fährt 30 Sekunden eine feste Strecke und misst Bildrate, CPU- und GPU-Zeit.</p>
            <button class="pbtn alt" data-act="bench" style="margin-top:6px">Leistungstest starten</button></div>
          <div class="card"><div class="row2"><h4>Ton</h4><button class="pbtn alt" data-act="mute">${h.muted ? 'Aus' : 'An'}</button></div></div>
          <div class="card"><h4>Steuerung</h4><p>Links ziehen: laufen / lenken + Gas. Rechts wischen: Kamera. PC: WASD, Shift, Leertaste (Schlag / Handbremse), E (Einsteigen), H (Hupe), R (Radio), P (Handy).</p></div>
          <div class="card"><h4>☁️ Spielstand</h4><p>${{ on: 'Wird zusätzlich in deinem Claude-Konto gespeichert – auf jedem Gerät weiterspielen. Nur du siehst ihn.', read: 'Nur Leserechte für dieses Spiel: gespeichert wird nur auf diesem Gerät.', off: 'Wird nur auf diesem Gerät gespeichert.' }[h.rp.cloud]}</p></div>
          <div class="card"><button class="pbtn danger" data-act="reset">Spielstand löschen</button></div>`;
    }
  }

  private renderAdmin(): string {
    const st = this.host.rp.staff;
    if (!st.admin) return `${this.header('Admin')}<p>Nur für den Admin.</p>`;
    const date = (t: number) => (t ? new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    const apps = st.apps();
    const open = apps.filter((a) => a.status === 'open');
    const done = apps.filter((a) => a.status !== 'open').slice(0, 8);
    const appCard = (a: Application) => `<div class="card adm-app"><h4>📝 ${esc(a.name)} → ${JOB_TITLE[a.job]}</h4><p>${date(a.at)}</p>
      ${QUESTIONS[a.job].map((q, i) => `<div class="qa"><b>${esc(q)}</b><span>${esc(a.answers[i] ?? '') || '<i>(leer)</i>'}</span></div>`).join('')}
      <div class="row2" style="margin-top:8px"><button class="pbtn danger" data-decide="${esc(a.uid)}" data-ok="0">✗ Ablehnen</button><button class="pbtn" data-decide="${esc(a.uid)}" data-ok="1">✓ Annehmen</button></div></div>`;
    const team = st.staff().sort((a, b) => a.job.localeCompare(b.job) || a.name.localeCompare(b.name));
    const players = st.players();
    return `${this.header('⚑ Admin')}
      <p style="font-size:12px;opacity:.75;margin:0 0 10px">${st.kind === 'cloud' ? 'Du bist Besitzer des Spiels und damit Admin.' : st.kind === 'server' ? 'Angemeldet mit dem Admin-Schlüssel des Servers.' : 'Einzelspieler: du bist dein eigener Admin.'} Polizei und Sanitäter gibt es nur über dich.</p>
      <div class="phone-title" style="font-size:16px">Offene Bewerbungen (${open.length})</div>
      ${open.map(appCard).join('') || '<p style="opacity:.7">Keine offenen Bewerbungen.</p>'}
      <div class="phone-title" style="font-size:16px;margin-top:14px">Team (${team.length})</div>
      ${team.map((r) => `<div class="card"><div class="row2"><div><h4>${JOB_INFO[r.job].icon} ${esc(r.name)}</h4><p>${JOB_TITLE[r.job]} seit ${date(r.at)}</p></div><button class="pbtn danger" data-revoke="${esc(r.uid)}">Entlassen</button></div></div>`).join('') || '<p style="opacity:.7">Noch niemand im Team.</p>'}
      <div class="phone-title" style="font-size:16px;margin-top:14px">Spieler online</div>
      ${players.map((p) => `<div class="card"><div class="row2"><div><h4>${p.admin ? '⚑ ' : ''}${esc(p.name)}</h4><p>${p.role ? JOB_TITLE[p.role] : 'keine Rolle'}${p.verified ? '' : ' · Konto nicht bestätigt'}</p></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${p.verified && !p.admin ? STAFF_JOBS.filter((j) => j !== p.role).map((j) => `<button class="pbtn alt" data-grant="${esc(p.uid)}" data-name="${esc(p.name)}" data-gjob="${j}" title="${JOB_TITLE[j]}">${JOB_INFO[j].icon}+</button>`).join('') : ''}<button class="pbtn alt" data-tp="${esc(p.id)}">📍</button></div></div></div>`).join('') || '<p style="opacity:.7">Gerade ist niemand sonst online.</p>'}
      ${done.length ? `<div class="phone-title" style="font-size:16px;margin-top:14px">Zuletzt entschieden</div>${done.map((a) => `<div class="card"><h4>${a.status === 'accepted' ? '✅' : '❌'} ${esc(a.name)} → ${JOB_TITLE[a.job]}</h4><p>${date(a.at)}</p></div>`).join('')}` : ''}
      <div class="card" style="margin-top:14px"><div class="row2"><div><h4>⚑ Admin-Skin</h4><p>Gold-schwarzer Anzug, „ADMIN“ am Namensschild sehen alle.</p></div><button class="pbtn${st.adminSkin ? '' : ' alt'}" data-act="admin-skin">${st.adminSkin ? 'An' : 'Aus'}</button></div></div>`;
  }

  private bindAdmin(): void {
    const h = this.host;
    const st = h.rp.staff;
    const scr = $('phone-screen');
    const run = (b: HTMLElement, p: Promise<string | null>, ok: string) => {
      b.setAttribute('disabled', '');
      void p.then((err) => { h.toast(err ?? ok); this.refresh('admin'); });
    };
    scr.querySelectorAll<HTMLElement>('[data-decide]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const yes = b.dataset.ok === '1';
      run(b, st.decide(b.dataset.decide!, yes), yes ? 'Angenommen ✓' : 'Abgelehnt');
    }));
    scr.querySelectorAll<HTMLElement>('[data-revoke]').forEach((b) => b.addEventListener('click', () => { h.click(); run(b, st.revoke(b.dataset.revoke!), 'Rolle entzogen'); }));
    scr.querySelectorAll<HTMLElement>('[data-grant]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const j = b.dataset.gjob as StaffJob;
      run(b, st.grant(b.dataset.grant!, b.dataset.name ?? '', j), `${JOB_TITLE[j]} vergeben`);
    }));
    scr.querySelectorAll<HTMLElement>('[data-tp]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = st.teleport(b.dataset.tp!);
      if (err) h.toast(err); else this.close();
    }));
    scr.querySelector('[data-act="admin-skin"]')?.addEventListener('click', () => { h.click(); st.toggleAdminSkin(); this.go('admin'); });
  }

  private billsCard(): string {
    const bills = this.host.rp.bills.list();
    if (!bills.length) return '';
    return `<div class="card"><h4>🧾 Offene Rechnungen (${bills.length})</h4>${bills.map((b, i) => `
      <div class="row2" style="margin-top:8px"><div><b>${b.amount.toLocaleString('de-DE')} $</b> · ${esc(b.reason)}<br><span style="opacity:.6;font-size:12px">von ${esc(b.name)}</span></div>
      <div style="display:flex;gap:6px"><button class="pbtn alt" data-bill-no="${i}">✕</button><button class="pbtn" data-bill-pay="${i}">Bezahlen</button></div></div>`).join('')}</div>`;
  }

  private wireCard(): string {
    const ps = this.host.rp.players();
    if (!ps.length) return '<div class="card"><h4>📲 Überweisen</h4><p>Geld an Spieler schicken, die gerade online sind – egal wo sie sind.</p></div>';
    return `<div class="card"><h4>📲 Überweisen</h4><p>An Spieler, die gerade online sind – egal wo sie sind.</p>
      <select id="wire-to" class="pinput" style="margin-top:8px">${ps.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
      <div class="row2" style="margin-top:8px;gap:6px"><input id="wire-n" class="pinput" type="number" inputmode="numeric" min="1" max="10000" placeholder="Betrag $" /><button class="pbtn" data-act="wire">Senden</button></div></div>`;
  }

  private renderGang(): string {
    const gh = this.host.rp.gang;
    const g = gh.mine;
    if (!g) {
      return `${this.header('Gang')}
        <div class="card"><h4>🏴 Eigene Gang gründen</h4><p>Name und Farbe stehen über euren Köpfen. Als Chef lädst du Leute über ihr Spielermenü ein und kannst sie rauswerfen. Gang-Chat mit /g – überall in der Stadt.</p>
          <input id="gang-name" class="pinput" maxlength="20" placeholder="Name, z. B. Ocean Kings" autocomplete="off" style="margin-top:8px" />
          <div class="gang-colors">${GANG_COLORS.map((c) => `<button data-gcol="${c}" class="${c === this.gangColor ? 'on' : ''}" style="background:${c}" aria-label="Farbe"></button>`).join('')}</div>
          <button class="pbtn" data-act="gang-found">Gründen (${GANG_PRICE} $)</button></div>
        <p style="font-size:11px;opacity:.6">Oder lass dich von einem Gang-Chef einladen.</p>`;
    }
    const ms = gh.members();
    const list = ms.map((m) => `<div class="card"><div class="row2"><h4>${esc(m.name)}${m.leader ? ' ★' : ''}</h4><span style="opacity:.6;font-size:12px">${m.leader ? 'Chef' : 'Mitglied'} · online</span></div></div>`).join('');
    return `${this.header('Gang')}
      <div class="card" style="border-color:${g.color}"><h4 style="color:${g.color};font-size:20px">◆ ${esc(g.name)}</h4><p>${g.leader ? 'Du bist der Chef ★ – einladen und rauswerfen über das Spielermenü.' : 'Du bist Mitglied.'} Gang-Chat: /g Text</p></div>
      <h4 style="margin:10px 0 6px">Online (${ms.length + 1})</h4>
      <div class="card"><h4>Du${g.leader ? ' ★' : ''}</h4></div>
      ${list}
      <button class="pbtn danger" data-act="gang-leave" style="margin-top:10px;width:100%">${g.leader ? 'Gang auflösen' : 'Gang verlassen'}</button>`;
  }

  private renderBirdy(): string {
    const f = this.host.rp.feed;
    const dark = this.darkTab;
    f.read(dark);
    const now = Date.now();
    const posts = f.list(dark).map((p) => `<div class="card post${p.dark ? ' dark' : ''}"><h4>${p.dark ? '🕶️ Anonym' : `@${esc(p.name)}`}${p.mine ? ' <small>(du)</small>' : ''} <small style="opacity:.55;font-weight:600">· ${ago(p.t, now)}</small></h4><p>${esc(p.tx)}</p></div>`).join('');
    const pub = f.unread(false), dk = f.unread(true);
    return `${this.header('Birdy')}
      <div class="chips" style="margin-bottom:8px"><button class="chip${dark ? '' : ' on'}" data-tab="pub">🐦 Alle${pub ? ` (${pub})` : ''}</button><button class="chip${dark ? ' on' : ''}" data-tab="dark">🕶️ Dark${dk ? ` (${dk})` : ''}</button></div>
      <div class="card${dark ? ' post dark' : ''}"><p style="margin-bottom:6px">${dark ? 'Anonym posten – niemand sieht deinen Namen. Für Schwarzmarkt, Gerüchte und Aufträge.' : 'Was ist los in Solara Bay? Alle Spieler sehen deinen Post.'}</p>
        <div class="sms-send"><input id="post-input" class="pinput" maxlength="140" placeholder="${dark ? 'Anonym posten …' : 'Neuer Post …'}" autocomplete="off" /><button class="pbtn" data-act="post-send">➤</button></div></div>
      ${posts || `<p style="opacity:.65;text-align:center">${dark ? 'Noch nichts im Dark-Kanal.' : 'Noch keine Posts. Sei der Erste!'}</p>`}
      <p style="font-size:11px;opacity:.55;margin-top:8px">Posts sieht nur, wer gerade online ist. Auch im Chat: /birdy Text, /dark Text</p>`;
  }

  private renderSms(): string {
    const sms = this.host.rp.sms;
    const t = this.smsWith ? sms.thread(this.smsWith) : null;
    if (!t) {
      this.smsWith = null;
      const list = sms.list().map((c) => `<button class="card sms-contact" data-chat="${esc(c.id)}"><div class="row2"><div><h4>${c.online ? '🟢' : '⚪'} ${esc(c.name)}</h4><p>${esc(c.last || c.number)}</p></div>${c.unread ? `<b class="badge static">${c.unread}</b>` : ''}</div></button>`).join('');
      return `${this.header('Nachrichten')}
        ${list || '<p style="opacity:.7">Noch keine Kontakte. Sobald andere Spieler online sind, kannst du ihnen hier schreiben.</p>'}
        <p style="font-size:11px;opacity:.6;margin-top:8px">Nachrichten kommen nur an, solange ihr beide online seid, und werden nicht gespeichert.</p>`;
    }
    sms.read(this.smsWith!);
    const msgs = t.msgs.map((m) => `<div class="sms ${m.me ? 'me' : 'them'}"><span>${esc(m.tx)}</span><small>${esc(m.at)}</small></div>`).join('');
    return `<div class="phone-title"><button data-act="sms-back">‹</button>${esc(t.name)} <small style="opacity:.6;font-weight:600">${t.number}</small></div>
      <div class="sms-list">${msgs || '<p style="opacity:.6;text-align:center">Schreib die erste Nachricht.</p>'}</div>
      ${t.online ? `<div class="sms-send"><input id="sms-input" class="pinput" maxlength="140" placeholder="Nachricht …" autocomplete="off" /><button class="pbtn" data-act="sms-send">➤</button></div>` : '<p style="opacity:.7;text-align:center">Nicht erreichbar (offline).</p>'}`;
  }

  private boardCard(): string {
    const rp = this.host.rp;
    if (rp.cloud === 'off') return '';
    const st = rp.raceStats;
    const mine = st && st.races ? `<p>Du: ${st.wins} ${st.wins === 1 ? 'Sieg' : 'Siege'} · ${st.podiums}× Podest · ${st.races} Rennen · Bestschnitt ${Math.round(st.bestKmh)} km/h</p>` : '<p>Fahr ein Rennen, dann stehst du hier.</p>';
    let rows: string;
    if (!rp.board) rows = `<p style="opacity:.7">${rp.boardSlow ? 'Bestenliste gerade nicht erreichbar …' : 'Bestenliste wird geladen …'}</p>`;
    else if (!rp.board.length) rows = '<p style="opacity:.7">Noch keine Einträge.</p>';
    else rows = `<ol class="board">${rp.board.map((r) => `<li${r.me ? ' class="me"' : ''}><b>${esc(r.name)}</b><span>${r.wins} 🏆 · ${Math.round(r.bestKmh)} km/h</span></li>`).join('')}</ol>`;
    return `<div class="card"><h4>🏆 Bestenliste</h4>${mine}${rows}</div>`;
  }

  private bind(app: App): void {
    const scr = $('phone-screen');
    const h = this.host;
    scr.querySelectorAll<HTMLElement>('[data-nav]').forEach((b) => b.addEventListener('click', () => { h.click(); this.go('home'); }));
    scr.querySelectorAll<HTMLElement>('[data-app]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const id = b.dataset.app!;
      if (id === 'style') { this.close(); h.openCreator(); return; }
      if (id === 'radio') { h.toggleRadio(); this.go('home'); return; }
      this.go(id as App);
    }));
    const act = (name: string, fn: () => void) => scr.querySelector(`[data-act="${name}"]`)?.addEventListener('click', () => { h.click(); fn(); });
    const route = (p: THREE.Vector3 | null, label: string, fail: string) => {
      if (p) { h.setWaypoint({ x: p.x, z: p.z }, label); this.close(); } else h.setWaypoint(null, fail);
    };
    act('clear-wp', () => { h.setWaypoint(null); this.drawMap(); });
    act('map-city', () => { MAP = CITY_VIEW; this.go('map'); });
    act('map-land', () => { MAP = LAND_VIEW; this.go('map'); });
    act('taxi', () => route(h.nearestTaxi(), 'GPS: Taxi', 'Kein Taxi in der Nähe'));
    act('booth', () => route(h.nearestBooth(), 'GPS: Telefonzelle', 'Keine Telefonzelle frei'));
    act('turf', () => route(h.nearestEnemySpot(), 'GPS: Feind-Revier', 'Alle Reviere gehören dir!'));
    act('hq', () => route(h.city.hqRecruitPoint, 'GPS: HQ', ''));
    act('tuning', () => route(h.tuningPoint, 'GPS: nächste Werkstatt', ''));
    scr.querySelectorAll<HTMLElement>('[data-gas]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const st = [...new Set(h.city.pumps.map((p) => p.station))][Number(b.dataset.gas)];
      const pm = h.city.pumps.find((p) => p.station === st);
      if (pm) route(h.playerPos().clone().set(pm.x, 0, pm.z), `GPS: ${st}`, '');
    }));
    act('fuel', () => {
      const p = h.playerPos();
      let best: THREE.Vector3 | null = null;
      for (const pm of h.city.pumps) {
        const v = p.clone().set(pm.x, 0, pm.z);
        if (!best || v.distanceTo(p) < best.distanceTo(p)) best = v;
      }
      route(best, 'GPS: nächste Tankstelle', 'Keine Tankstelle gefunden');
    });
    scr.querySelectorAll<HTMLElement>('[data-home]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const p = h.properties()[Number(b.dataset.home)];
      route(p.def.door, `GPS: ${p.def.name}`, '');
    }));
    act('mute', () => { h.setMuted(!h.muted); this.go('settings'); });
    act('dutycar', () => { h.rp.dutyCar(); this.close(); });
    act('jobcenter', () => { h.work.gpsCenter(); this.close(); });
    act('fishgps', () => { h.work.gpsFishing(); this.close(); });
    act('workquit', () => { h.work.quit(); this.go('jobs'); });
    scr.querySelectorAll<HTMLElement>('[data-station]').forEach((b) => b.addEventListener('click', () => { h.click(); h.rp.staff.gpsStation(b.dataset.station as StaffJob); this.close(); }));
    if (app === 'admin') this.bindAdmin();
    act('admin-key', () => {
      const k = (document.getElementById('admin-key') as HTMLInputElement | null)?.value.trim() ?? '';
      h.rp.staff.setAdminKey(k);
      h.toast(k ? 'Admin-Schlüssel gespeichert – verbinde neu …' : 'Admin-Schlüssel entfernt');
    });
    act('chat', () => { this.close(); h.rp.openChat(); });
    act('race', () => h.rp.race());
    scr.querySelectorAll<HTMLElement>('[data-use]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = h.bag.use(b.dataset.use as ItemId);
      if (err) h.toast(err);
      this.go('bag');
    }));
    scr.querySelectorAll<HTMLElement>('[data-ring]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = h.rp.dial(b.dataset.ring!);
      if (err) h.toast(err);
    }));
    act('wire', () => {
      const to = scr.querySelector<HTMLSelectElement>('#wire-to')?.value;
      const n = Number(scr.querySelector<HTMLInputElement>('#wire-n')?.value);
      if (!to) return;
      const err = h.rp.wire(to, n);
      if (err) { h.toast(err); return; }
      h.toast(`📲 ${n.toLocaleString('de-DE')} $ überwiesen`);
      this.go('bank');
    });
    scr.querySelectorAll<HTMLElement>('[data-gcol]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      this.gangColor = b.dataset.gcol!;
      scr.querySelectorAll<HTMLElement>('[data-gcol]').forEach((x) => x.classList.toggle('on', x === b));
    }));
    act('gang-found', () => {
      const name = scr.querySelector<HTMLInputElement>('#gang-name')?.value ?? '';
      const err = h.rp.gang.found(name, this.gangColor);
      if (err) { h.toast(err); return; }
      this.go('gang');
    });
    act('gang-leave', () => { h.rp.gang.leave(); this.go('gang'); });
    scr.querySelectorAll<HTMLElement>('[data-bill-pay]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = h.rp.bills.pay(Number(b.dataset.billPay));
      if (err) h.toast(err);
      this.go('bank');
    }));
    scr.querySelectorAll<HTMLElement>('[data-bill-no]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      h.rp.bills.decline(Number(b.dataset.billNo));
      this.go('bank');
    }));
    for (const id of ['#wire-n', '#gang-name']) {
      const el = scr.querySelector<HTMLInputElement>(id);
      if (el) for (const ev of ['keydown', 'keyup', 'keypress'] as const) el.addEventListener(ev, (e) => e.stopPropagation());
    }
    scr.querySelectorAll<HTMLElement>('[data-sell]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = h.bag.sell(b.dataset.sell as ItemId);
      if (err) { h.toast(err); this.go('bag'); }
    }));
    scr.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => { h.click(); this.darkTab = b.dataset.tab === 'dark'; this.go('birdy'); }));
    const postIn = scr.querySelector<HTMLInputElement>('#post-input');
    if (postIn) {
      const send = () => {
        const err = h.rp.feed.post(postIn.value, this.darkTab);
        if (err) { h.toast(err); return; }
        postIn.value = '';
        this.go('birdy');
      };
      for (const ev of ['keyup', 'keypress'] as const) postIn.addEventListener(ev, (e) => e.stopPropagation());
      postIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') send(); });
      act('post-send', send);
    }
    scr.querySelectorAll<HTMLElement>('[data-give]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const err = h.bag.give(b.dataset.give as ItemId);
      if (err) h.toast(err);
      this.go('bag');
    }));
    scr.querySelectorAll<HTMLElement>('[data-sms]').forEach((b) => b.addEventListener('click', () => { h.click(); this.openSms(b.dataset.sms!); }));
    scr.querySelectorAll<HTMLElement>('[data-chat]').forEach((b) => b.addEventListener('click', () => { h.click(); this.openSms(b.dataset.chat!); }));
    act('sms-back', () => { this.smsWith = null; this.go('sms'); });
    const smsIn = scr.querySelector<HTMLInputElement>('#sms-input');
    const sendSms = () => {
      if (!smsIn || !this.smsWith) return;
      const err = h.rp.sms.send(this.smsWith, smsIn.value);
      if (err) { h.toast(err); return; }
      smsIn.value = '';
      this.go('sms');
      (document.getElementById('sms-input') as HTMLInputElement | null)?.focus();
    };
    if (smsIn) {
      for (const ev of ['keyup', 'keypress'] as const) smsIn.addEventListener(ev, (e) => e.stopPropagation());
      smsIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') sendSms(); });
      act('sms-send', sendSms);
      const list = scr.querySelector('.sms-list');
      if (list) scr.scrollTop = scr.scrollHeight;
    }
    act('call', () => { h.rp.call('Ich brauche Hilfe!'); this.close(); });
    act('srv-clear', () => { h.rp.setServer(null); this.go('players'); });
    act('srv-save', () => {
      const v = scr.querySelector<HTMLInputElement>('#srv-url')!.value;
      if (!h.rp.setServer(v || null)) { scr.querySelector<HTMLInputElement>('#srv-url')!.style.borderColor = '#ff4a5a'; return; }
      setTimeout(() => { if (this.app === 'players') this.go('players'); }, 1500);
      this.go('players');
    });
    const srv = scr.querySelector<HTMLInputElement>('#srv-url');
    if (srv) for (const ev of ['keydown', 'keyup', 'keypress'] as const) srv.addEventListener(ev, (e) => e.stopPropagation());
    scr.querySelectorAll<HTMLElement>('[data-job]').forEach((b) => b.addEventListener('click', () => { h.click(); h.rp.setJob(b.dataset.job as JobId); this.go('duty'); }));
    scr.querySelectorAll<HTMLElement>('[data-gps]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      const p = h.rp.players().find((x) => x.id === b.dataset.gps);
      if (p) { h.setWaypoint({ x: p.x, z: p.z }, `GPS: ${p.name}`); this.close(); }
    }));
    scr.querySelectorAll<HTMLElement>('[data-mute]').forEach((b) => b.addEventListener('click', () => { h.click(); h.rp.mute(b.dataset.mute!); this.go('players'); }));
    act('bench', () => { this.close(); h.benchmark(); });
    act('reset', () => {
      const b = scr.querySelector<HTMLButtonElement>('[data-act="reset"]')!;
      if (!this.resetArmed) {
        this.resetArmed = true;
        b.textContent = 'Wirklich? Nochmal tippen';
        setTimeout(() => { this.resetArmed = false; if (b.isConnected) b.textContent = 'Spielstand löschen'; }, 3000);
        return;
      }
      h.reset();
    });
    scr.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => b.addEventListener('click', () => { h.setQuality(b.dataset.q as QualityLevel); this.go('settings'); }));
    scr.querySelectorAll<HTMLElement>('[data-deliver]').forEach((b) => b.addEventListener('click', () => {
      h.click();
      h.deliverVehicle(Number(b.dataset.deliver));
      this.close();
    }));
    // Farbwahl im Autohaus
    const chosen = new Map<string, string>();
    scr.querySelectorAll<HTMLElement>('[data-color]').forEach((b) => b.addEventListener('click', () => {
      const kind = b.dataset.color!;
      chosen.set(kind, b.dataset.c!);
      scr.querySelectorAll<HTMLElement>(`[data-color="${kind}"]`).forEach((x) => x.classList.toggle('on', x === b));
    }));
    scr.querySelectorAll<HTMLElement>('[data-buy]').forEach((b) => b.addEventListener('click', () => {
      const kind = b.dataset.buy as VehicleKind;
      const offer = SHOP.find((o) => o.kind === kind)!;
      h.buyVehicle(kind, chosen.get(kind) ?? offer.colors[0]);
      this.go('garage');
    }));
    if (app === 'map') {
      const cv = scr.querySelector<HTMLCanvasElement>('#phone-map')!;
      cv.addEventListener('click', (e) => {
        const r = cv.getBoundingClientRect();
        const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
        h.setWaypoint({ x: MAP.x0 + u * (MAP.x1 - MAP.x0), z: MAP.z0 + v * (MAP.z1 - MAP.z0) }, 'GPS-Wegpunkt gesetzt');
        h.click();
        this.drawMap();
      });
    }
  }

  private drawMap(): void {
    const cv = document.getElementById('phone-map') as HTMLCanvasElement | null;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    const W = cv.width;
    const k = W / (MAP.x1 - MAP.x0);
    const X = (x: number) => (x - MAP.x0) * k;
    const Z = (z: number) => (z - MAP.z0) * k;
    const h = this.host;
    // Landkarte (Gelände, Meer, Straßen, Blöcke) als fertiges Bild
    const land = MAP === LAND_VIEW;
    ctx.fillStyle = '#0f4c6e';
    ctx.fillRect(0, 0, W, W);
    const img = worldMapImage(h.city);
    const B = MAP_BOUNDS;
    ctx.drawImage(img, X(B.x0), Z(B.z0), (B.x1 - B.x0) * k, (B.z1 - B.z0) * k);
    for (const b of h.city.blocks) {
      if (!b.hq && !b.police) continue;
      ctx.fillStyle = b.hq ? '#5a4a1e' : '#22355a';
      ctx.fillRect(X(b.x0), Z(b.z0), (b.x1 - b.x0) * k, (b.z1 - b.z0) * k);
    }
    const dot = (x: number, z: number, r: number, c: string) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(X(x), Z(z), r, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const s of h.spots()) dot(s.position.x, s.position.z, 7, s.owner === 0 ? CREW_COLOR : factionById(s.owner)?.color ?? '#ff4a5a');
    for (const b of h.booths()) dot(b.x, b.z, 4, '#5ce1ff');
    for (const sv of h.city.services) {
      if (sv.kind === 'police') dot(sv.pos.x, sv.pos.z, 6, '#4aa3ff');
      else if (sv.kind === 'hospital') dot(sv.pos.x, sv.pos.z, 6, '#ff5a5a');
      else if (sv.kind === 'jobcenter') dot(sv.pos.x, sv.pos.z, 6, '#3dffa8');
      else if (sv.kind === 'gun') dot(sv.pos.x, sv.pos.z, 6, '#ff4b3a');
    }
    dot(h.city.fishMarketPoint.x, h.city.fishMarketPoint.z, 5, '#3dffa8');
    for (const { def, owned } of h.properties()) {
      ctx.fillStyle = '#111';
      ctx.fillRect(X(def.door.x) - 7, Z(def.door.z) - 7, 14, 14);
      ctx.fillStyle = owned ? '#55ff9a' : '#ffffff';
      ctx.fillRect(X(def.door.x) - 5, Z(def.door.z) - 5, 10, 10);
    }
    ctx.fillStyle = '#ff3d8b';
    ctx.font = 'bold 15px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const sv of h.city.services) if (sv.kind === 'tuning') ctx.fillText('🔧', X(sv.pos.x), Z(sv.pos.z));
    const seen = new Set<string>();
    ctx.font = 'bold 13px system-ui';
    for (const pm of h.city.pumps) {
      if (seen.has(pm.station)) continue;
      seen.add(pm.station);
      ctx.fillText('⛽', X(pm.x), Z(pm.z));
    }
    const hq = h.city.hqRecruitPoint;
    ctx.fillStyle = CREW_COLOR;
    ctx.fillRect(X(hq.x) - 7, Z(hq.z) - 7, 14, 14);
    ctx.fillStyle = '#1a1205';
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HQ', X(hq.x), Z(hq.z) + 1);
    // Texte
    if (land) {
      ctx.font = 'bold 15px system-ui';
      for (const t of townLabels()) {
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        const w = ctx.measureText(t.name).width + 12;
        ctx.fillRect(X(t.x) - w / 2, Z(t.z) - 11, w, 22);
        ctx.fillStyle = '#fff';
        ctx.fillText(t.name, X(t.x), Z(t.z));
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = 'italic bold 14px system-ui';
      ctx.save();
      ctx.translate(X(CITY.shore + 22), W / 2);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('S O L A R A   B A Y', 0, 0);
      ctx.restore();
    }
    // GPS
    const wp = h.waypoint;
    if (wp) {
      const p = h.playerPos();
      ctx.strokeStyle = '#ff3d8b';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(X(p.x), Z(p.z));
      for (const q of h.gpsRoute) ctx.lineTo(X(q.x), Z(q.z));
      ctx.lineTo(X(wp.x), Z(wp.z));
      ctx.stroke();
      dot(wp.x, wp.z, 8, '#ff3d8b');
      dot(wp.x, wp.z, 3, '#fff');
    }
    // Spieler
    const p = h.playerPos();
    ctx.save();
    ctx.translate(X(p.x), Z(p.z));
    ctx.rotate(-h.playerHeading() + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function openApps(h: PhoneHost): number {
  return h.rp.staff.admin ? h.rp.staff.apps().filter((a) => a.status === 'open').length : 0;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
