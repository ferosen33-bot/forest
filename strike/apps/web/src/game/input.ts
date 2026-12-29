import { BTN, DEG, clamp } from '@strike/shared';
import { settings, type Action } from '../settings';

/** CS-ähnliche Umrechnung: Grad pro Maus-Count = Sensitivität · 0.022 */
const M_YAW = 0.022;
const PITCH_LIMIT = 89 * DEG;

/** Tasten, die es nur in der Granatenübung gibt */
const NADE_ACTIONS = ['nadeMenu', 'nadeBack', 'nadeLine', 'nadeClear', 'nadeSave'] as const;
type NadeAction = (typeof NADE_ACTIONS)[number];
const isNade = (a: Action): a is NadeAction => (NADE_ACTIONS as readonly string[]).includes(a);

export type UiAction = 'buy' | 'scoreboardDown' | 'scoreboardUp' | 'voiceDown' | 'voiceUp' | 'chat' | 'teamChat' | 'quickBuy' | 'radio' | 'voteYes' | 'voteNo' | NadeAction | 'map' | 'debug' | 'escape';

/**
 * Tastatur/Maus-Eingabe. Blickwinkel werden pro Mausereignis (nicht pro Tick) aktualisiert,
 * damit die Kamera ohne Verzögerung reagiert; Tasten werden je Simulationstick abgetastet.
 */
export class InputManager {
  yaw = 0;
  pitch = 0;
  private down = new Set<string>();
  /** Tasten, die seit dem letzten Tick kurz gedrückt wurden (damit kurze Klicks nicht verloren gehen) */
  private pulsed = new Set<string>();
  /** Klick seit dem letzten Tick: Blickrichtung und das Bild, das dabei zu sehen war */
  private click: { yaw: number; pitch: number; back: number; view: number } | null = null;
  /** Es wurde geklickt, der nächste Tick hat es noch nicht verarbeitet */
  get clickPending() {
    return this.click !== null;
  }
  /** Vom Spiel nach jedem Bild gesetzt: Rückstand der eigenen Position (Ticks) und dargestellter Server-Tick */
  seen: { back: number; view: number } | null = null;
  private pendingSlot = 0;
  private lastSlot = 2;
  private curSlot = 2;
  locked = false;
  /** Eingaben werden ignoriert (Chat offen, Menü offen) */
  suspended = false;
  /** Tasten gelten auch ohne gefangene Maus (Basis: Karte, Chat und Laufen gehen sofort) */
  loose = false;
  zoomFactor = 1;
  /** Granatenübung: deren Tasten sind belegt */
  nades = false;
  onUi: (a: UiAction) => void = () => {};
  /** Gesetzt, solange das Funkmenü offen ist: bekommt die Zifferntasten statt der Waffenwahl */
  onDigit: ((n: number) => void) | null = null;
  /** Basis: Das Mausrad bewegt die Kamera statt der Waffenwahl */
  onWheel: ((dir: number) => void) | null = null;
  onLockChange: (locked: boolean) => void = () => {};
  private keyToAction = new Map<string, Action>();
  private cleanup: (() => void)[] = [];

  constructor(private el: HTMLElement) {
    this.rebind();
    this.cleanup.push(settings.subscribe(() => this.rebind()));
    const on = <K extends keyof DocumentEventMap>(t: K, fn: (e: DocumentEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      document.addEventListener(t, fn as EventListener, opts);
      this.cleanup.push(() => document.removeEventListener(t, fn as EventListener, opts));
    };
    on('keydown', (e) => this.key(e, true));
    on('keyup', (e) => this.key(e, false));
    on('mousemove', (e) => this.mouse(e));
    on('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0 && !this.click && this.seen && !this.down.has('Mouse0')) this.click = { yaw: this.yaw, pitch: this.pitch, ...this.seen };
      this.press(`Mouse${e.button}`, true);
      e.preventDefault();
    });
    on('mouseup', (e) => this.press(`Mouse${e.button}`, false));
    on('wheel', (e) => {
      if (!this.locked || this.suspended) return;
      if (this.onWheel) return this.onWheel(e.deltaY < 0 ? -1 : 1);
      const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
      this.pulsed.add(code);
      const a = this.keyToAction.get(code);
      if (a) this.action(a, true);
      else this.cycle(e.deltaY < 0 ? -1 : 1);
    }, { passive: true });
    on('pointerlockchange', () => {
      const got = document.pointerLockElement === this.el;
      // Der Browser fängt die Maus verspätet: Inzwischen ist die Karte oder ein Menü offen
      if (got && !this.want) return this.unlock();
      this.locked = got;
      if (!this.locked) this.releaseAll();
      this.onLockChange(this.locked);
    });
    on('contextmenu', (e) => {
      if (this.locked) e.preventDefault();
    });
    window.addEventListener('blur', this.releaseAll);
    this.cleanup.push(() => window.removeEventListener('blur', this.releaseAll));
  }

  dispose() {
    for (const c of this.cleanup) c();
    if (document.pointerLockElement === this.el) document.exitPointerLock();
  }

  rebind() {
    this.keyToAction.clear();
    // Die Tasten der Granatenübung stehen hinten: dort gehen sie vor, in allen anderen Modi sind sie frei
    for (const [k, code] of Object.entries(settings.get().keys)) {
      const a = k as Action;
      if (!isNade(a) || this.nades) this.keyToAction.set(code, a);
    }
  }

  /** Zuletzt gewünscht: Maus gefangen oder frei */
  private want = false;
  async lock() {
    this.want = true;
    if (this.locked) return;
    try {
      // unadjustedMovement: rohe Mausdaten ohne Beschleunigung des Betriebssystems (wo unterstützt)
      await (this.el.requestPointerLock as (o?: unknown) => Promise<void>).call(this.el, { unadjustedMovement: true });
    } catch {
      try {
        await this.el.requestPointerLock();
      } catch {
        /* Nutzer muss erneut klicken */
      }
    }
    // Inzwischen liegt ein Bildschirm darüber
    if (this.suspended) this.unlock();
  }
  unlock() {
    this.want = false;
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private releaseAll = () => {
    this.down.clear();
  };

  private key(e: KeyboardEvent, isDown: boolean) {
    if (e.code === 'Escape' && isDown) {
      this.onUi('escape');
      return;
    }
    // Loslassen der Sprechtaste immer melden – auch wenn inzwischen Chat/Menü offen ist
    if (!isDown && this.keyToAction.get(e.code) === 'voice') {
      this.onUi('voiceUp');
      return;
    }
    if (this.suspended) return;
    if (!this.locked && !this.loose && e.code !== 'Tab') return;
    const a = this.keyToAction.get(e.code);
    if (a || e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('F')) e.preventDefault();
    if (e.repeat) return;
    // Offenes Funkmenü: die Zifferntasten wählen eine Ansage statt einer Waffe
    if (this.onDigit && isDown && /^(Digit|Numpad)\d$/.test(e.code)) {
      e.preventDefault();
      this.onDigit(Number(e.code.at(-1)));
      return;
    }
    this.press(e.code, isDown);
  }

  private press(code: string, isDown: boolean) {
    if (isDown) {
      this.down.add(code);
      this.pulsed.add(code);
    } else this.down.delete(code);
    const a = this.keyToAction.get(code) ?? (code === 'Mouse0' ? null : null);
    if (a) this.action(a, isDown);
  }

  private action(a: Action, isDown: boolean) {
    if (a === 'scoreboard') {
      this.onUi(isDown ? 'scoreboardDown' : 'scoreboardUp');
      return;
    }
    if (a === 'voice') {
      this.onUi(isDown ? 'voiceDown' : 'voiceUp');
      return;
    }
    if (!isDown) return;
    switch (a) {
      case 'slot1':
      case 'slot2':
      case 'slot3':
      case 'slot4':
        this.selectSlot(Number(a.slice(4)));
        break;
      case 'lastWeapon':
        this.selectSlot(this.lastSlot);
        break;
      case 'buy':
        this.onUi('buy');
        break;
      case 'chat':
        this.onUi('chat');
        break;
      case 'teamChat':
        this.onUi('teamChat');
        break;
      case 'quickBuy':
        this.onUi('quickBuy');
        break;
      case 'radio':
        this.onUi('radio');
        break;
      case 'voteYes':
      case 'voteNo':
      case 'nadeMenu':
      case 'nadeBack':
      case 'nadeLine':
      case 'nadeClear':
      case 'nadeSave':
        this.onUi(a);
        break;
      case 'map':
      case 'debug':
        this.onUi(a);
        break;
    }
  }

  private selectSlot(s: number) {
    if (s !== this.curSlot) this.lastSlot = this.curSlot;
    this.pendingSlot = s;
  }
  /** Mausrad: zyklisch durch die Slots */
  private cycle(dir: number) {
    const order = [1, 2, 3, 4];
    const i = order.indexOf(this.curSlot);
    this.selectSlot(order[(i + dir + order.length) % order.length]);
  }
  /** Vom Spiel gemeldeter aktiver Slot (für „letzte Waffe“ und Mausrad) */
  setCurrentSlot(s: number) {
    if (s !== this.curSlot) {
      this.curSlot = s;
    }
  }

  private mouse(e: MouseEvent) {
    if (!this.locked || this.suspended) return;
    const s = settings.get();
    // Browser liefern bei Pointer-Lock gelegentlich riesige Ausreißer (bekannter Chromium-Bug) – verwerfen
    if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
    const k = s.sensitivity * M_YAW * DEG * (this.zoomFactor < 1 ? this.zoomFactor * s.zoomSensitivity : 1);
    this.yaw -= e.movementX * k;
    this.pitch -= e.movementY * k * (s.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -PITCH_LIMIT, PITCH_LIMIT);
    const tau = Math.PI * 2;
    if (this.yaw > tau * 4 || this.yaw < -tau * 4) this.yaw = ((this.yaw % tau) + tau) % tau;
  }

  private isDown(a: Action): boolean {
    const k = settings.get().keys[a];
    return this.down.has(k) || this.pulsed.has(k);
  }

  /** Tasten-Bitmaske für den aktuellen Tick; setzt kurzzeitige Tastendrücke zurück. */
  sampleButtons(): { buttons: number; sw: number; click: { yaw: number; pitch: number; back: number; view: number } | null } {
    let b = 0;
    const click = this.click;
    this.click = null;
    if (!this.suspended && (this.locked || this.loose)) {
      if (this.isDown('forward')) b |= BTN.FORWARD;
      if (this.isDown('back')) b |= BTN.BACK;
      if (this.isDown('left')) b |= BTN.LEFT;
      if (this.isDown('right')) b |= BTN.RIGHT;
      if (this.isDown('jump') || this.pulsed.has('WheelDown') && settings.get().keys.jump === 'WheelDown') b |= BTN.JUMP;
      if (this.isDown('crouch')) b |= BTN.CROUCH;
      if (this.isDown('walk')) b |= BTN.WALK;
      if (this.down.has('Mouse0') || this.pulsed.has('Mouse0')) b |= BTN.ATTACK;
      if (this.down.has('Mouse2') || this.pulsed.has('Mouse2')) b |= BTN.ATTACK2;
      if (this.isDown('reload')) b |= BTN.RELOAD;
      if (this.isDown('use')) b |= BTN.USE;
      if (this.isDown('inspect')) b |= BTN.INSPECT;
      if (this.isDown('drop')) b |= BTN.DROP;
      if (this.isDown('light')) b |= BTN.LIGHT;
      if (this.isDown('gadget')) b |= BTN.GADGET;
    }
    this.pulsed.clear();
    const sw = this.pendingSlot;
    this.pendingSlot = 0;
    return { buttons: b, sw, click: b & BTN.ATTACK ? click : null };
  }
}
