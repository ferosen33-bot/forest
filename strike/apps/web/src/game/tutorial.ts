/**
 * Grundkurs in der Trainingsarena: geführte Schritte, die anhand des tatsächlichen Spielzustands abgehakt werden
 * (keine Zeitsteuerung, kein „Weiter“-Knopf). Rein und deterministisch – getestet in test/tutorial.test.ts.
 */

export type KeyName = (action: string) => string;

export interface TutorialSample {
  /** Sekunden seit Start */
  t: number;
  yaw: number;
  pitch: number;
  x: number;
  z: number;
  onGround: boolean;
  duck: number;
  /** horizontale Geschwindigkeit (m/s) */
  speed: number;
  reloading: boolean;
  buyOpen: boolean;
  /** IDs aller getragenen Waffen (Reihenfolge egal) */
  weapons: string[];
  grenades: number;
  walking: boolean;
}

export interface TutorialStep {
  id: string;
  title: string;
  hint: (k: KeyName) => string;
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  { id: 'look', title: 'Umsehen', hint: () => 'Bewege die Maus und sieh dich einmal komplett um.' },
  { id: 'move', title: 'Laufen', hint: (k) => `Lauf mit ${k('forward')} ${k('left')} ${k('back')} ${k('right')} ein paar Meter.` },
  { id: 'jump', title: 'Springen', hint: (k) => `Springe mit ${k('jump')}. Mehrfaches Springen ermüdet und bremst dich.` },
  { id: 'crouch', title: 'Ducken', hint: (k) => `Halte ${k('crouch')} gedrückt, um dich zu ducken – leiser und genauer, aber langsam.` },
  { id: 'walk', title: 'Schleichen', hint: (k) => `Halte ${k('walk')} und lauf: Schritte sind dann für Gegner nicht zu hören.` },
  { id: 'shoot', title: 'Treffen', hint: () => 'Triff drei Mal eine der Zielscheiben (Linksklick).' },
  { id: 'stop', title: 'Stoppen vor dem Schuss', hint: (k) => `Im Laufen streuen Waffen stark. Lauf, lass los (oder kurz Gegenrichtung, z. B. ${k('left')} nach ${k('right')}) und triff im Stand.` },
  { id: 'head', title: 'Kopftreffer', hint: () => 'Triff ein Ziel am Kopf – Kopftreffer machen ein Vielfaches an Schaden.' },
  { id: 'reload', title: 'Nachladen', hint: (k) => `Lade mit ${k('reload')} nach. Während des Nachladens kannst du nicht schießen.` },
  { id: 'buy', title: 'Ausrüstung kaufen', hint: (k) => `Öffne mit ${k('buy')} das Kaufmenü und kaufe eine andere Waffe (im Training gratis).` },
  { id: 'nade', title: 'Granate werfen', hint: (k) => `Kaufe eine Granate, wähle sie mit ${k('slot4')} und wirf sie mit Linksklick.` },
];

export interface TutorialState {
  index: number;
  done: boolean;
  /** Fortschritt im aktuellen Schritt 0..1 (z. B. 2/3 Treffer) */
  progress: number;
}

/** Zustand des Grundkurses. Alle Ereignisse kommen vom Spiel (Samples jedes Frame, Schüsse, Zieltreffer). */
export class Tutorial {
  index = 0;
  private progress = 0;
  private prev: TutorialSample | null = null;
  private yawTurned = 0;
  private walked = 0;
  private sneakWalked = 0;
  private duckHeld = 0;
  private hits = 0;
  /** Zeitpunkt, bis zu dem der Spieler zuletzt schnell gelaufen ist */
  private fastUntil = -1;
  private shotSpeeds: { t: number; speed: number; limit: number; moved: boolean }[] = [];
  private buyBase: string | null = null;
  private maxNades = 0;

  get step(): TutorialStep | null {
    return TUTORIAL_STEPS[this.index] ?? null;
  }

  get done() {
    return this.index >= TUTORIAL_STEPS.length;
  }

  state(): TutorialState {
    return { index: this.index, done: this.done, progress: this.done ? 1 : this.progress };
  }

  private advance() {
    this.index++;
    this.progress = 0;
    this.hits = 0;
    this.buyBase = null;
    this.maxNades = 0;
  }

  sample(s: TutorialSample) {
    const p = this.prev;
    this.prev = s;
    if (s.speed > 3) this.fastUntil = s.t + 1.5; // Abstoppen + kurz Zielen
    if (!p || this.done) return;
    const dt = Math.max(0, s.t - p.t);
    const id = this.step!.id;
    if (id === 'look') {
      let d = s.yaw - p.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yawTurned += Math.abs(d);
      const need = Math.PI * 2 - 0.05; // volle Drehung (kleine Toleranz gegen Rundung)
      this.progress = Math.min(1, this.yawTurned / need);
      if (this.yawTurned >= need) this.advance();
    } else if (id === 'move') {
      this.walked += Math.hypot(s.x - p.x, s.z - p.z);
      this.progress = Math.min(1, this.walked / 8);
      if (this.walked >= 8) this.advance();
    } else if (id === 'jump') {
      if (p.onGround && !s.onGround && s.speed < 20) this.advance();
    } else if (id === 'crouch') {
      this.duckHeld = s.duck > 0.9 ? this.duckHeld + dt : 0;
      this.progress = Math.min(1, this.duckHeld / 0.6);
      if (this.duckHeld >= 0.6) this.advance();
    } else if (id === 'walk') {
      if (s.walking && s.duck < 0.1 && s.onGround) this.sneakWalked += Math.hypot(s.x - p.x, s.z - p.z);
      this.progress = Math.min(1, this.sneakWalked / 4);
      if (this.sneakWalked >= 4) this.advance();
    } else if (id === 'reload') {
      if (s.reloading) this.advance();
    } else if (id === 'buy') {
      const key = [...s.weapons].sort().join(',');
      if (s.buyOpen && this.buyBase === null) this.buyBase = key;
      this.progress = this.buyBase === null ? 0 : 0.5;
      if (this.buyBase !== null && key !== this.buyBase && s.weapons.length > 0) this.advance();
    } else if (id === 'nade') {
      this.maxNades = Math.max(this.maxNades, s.grenades);
      this.progress = this.maxNades > 0 ? 0.5 : 0;
      if (s.grenades < this.maxNades) this.advance();
    }
  }

  /**
   * Eigener Schuss: Tempo im Moment des Abfeuerns und die Grenze, unter der die Waffe volle Genauigkeit hat
   * (im Spiel 34 % des Lauftempos mit dieser Waffe, siehe currentInaccuracy).
   */
  onShot(t: number, speed: number, limit = 0.8) {
    this.shotSpeeds.push({ t, speed, limit, moved: t <= this.fastUntil });
    if (this.shotSpeeds.length > 16) this.shotSpeeds.shift();
  }

  /** Trainingsziel getroffen (Server-Ereignis, kommt kurz nach dem Schuss) */
  onTargetHit(t: number, head: boolean) {
    if (this.done) return;
    const id = this.step!.id;
    if (id === 'shoot') {
      this.hits++;
      this.progress = Math.min(1, this.hits / 3);
      if (this.hits >= 3) this.advance();
    } else if (id === 'stop') {
      // letzter Schuss bis 0,5 s vor dem Treffer: unter der Genauigkeitsgrenze, kurz nach schnellem Laufen
      const shot = [...this.shotSpeeds].reverse().find((x) => x.t <= t + 0.05 && t - x.t < 0.5);
      if (shot && shot.moved && shot.speed <= shot.limit) this.advance();
    } else if (id === 'head') {
      if (head) this.advance();
    }
  }
}
