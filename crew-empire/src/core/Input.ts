// Eingabe für Handy (virtueller Joystick links, Kamera-Wischen rechts, Buttons)
// und PC (WASD, Maus, Leertaste). Liefert eine einheitliche Abfrage für das Spiel.

export class Input {
  /** Bewegung: x = rechts, y = vorwärts, Länge 0..1 */
  readonly move = { x: 0, y: 0 };
  /** Kamera-Drehung seit dem letzten Frame (Pixel) */
  readonly look = { x: 0, y: 0 };
  zoom = 0;
  attackHeld = false;
  private actionQueued = false;
  private hornQueued = false;
  private radioQueued = false;
  private handbrakeBtn = false;
  /** Handbremse/Drift (Button oder Leertaste) */
  handbrake = false;
  runKey = false;
  /** rechte Maustaste gehalten: Zielen (PC) */
  aimMouse = false;
  /** linke Maustaste beim Zielen: Schießen */
  private fireMouse = false;
  private carShootBtn = false;

  private keys = new Set<string>();
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private lookId: number | null = null;
  private lookLast = { x: 0, y: 0 };
  private mouseLook = false;
  private pinchDist = 0;

  private joyBase: HTMLElement;
  private joyKnob: HTMLElement;
  private readonly joyRadius = 56;

  constructor(surface: HTMLElement) {
    this.joyBase = document.getElementById('joy-base')!;
    this.joyKnob = document.getElementById('joy-knob')!;

    surface.addEventListener('touchstart', (e) => this.onTouchStart(e), { passive: false });
    surface.addEventListener('touchmove', (e) => this.onTouchMove(e), { passive: false });
    surface.addEventListener('touchend', (e) => this.onTouchEnd(e));
    surface.addEventListener('touchcancel', (e) => this.onTouchEnd(e));

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyE' && !e.repeat) this.actionQueued = true;
      if (e.code === 'KeyH' && !e.repeat) this.hornQueued = true;
      if (e.code === 'KeyR' && !e.repeat) this.radioQueued = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.aimMouse = this.fireMouse = false; });

    surface.addEventListener('mousedown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.mouseLook = true;
        this.lookLast = { x: e.clientX, y: e.clientY };
      }
      if (e.button === 2) this.aimMouse = true;
      if (e.button === 0 && this.aimMouse) this.fireMouse = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.aimMouse = false;
      if (e.button === 0) this.fireMouse = false;
      if (!e.buttons) this.mouseLook = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.mouseLook) return;
      this.look.x += e.clientX - this.lookLast.x;
      this.look.y += e.clientY - this.lookLast.y;
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('wheel', (e) => (this.zoom += Math.sign(e.deltaY)), { passive: true });

    this.bindButton('btn-attack', (down) => (this.attackHeld = down));
    this.bindButton('btn-action', (down) => { if (down) this.actionQueued = true; });
    this.bindButton('btn-exit', (down) => { if (down) this.actionQueued = true; });
    this.bindButton('btn-horn', (down) => { if (down) this.hornQueued = true; });
    this.bindButton('btn-radio', (down) => { if (down) this.radioQueued = true; });
    this.bindButton('btn-handbrake', (down) => (this.handbrakeBtn = down));
    this.bindButton('btn-carshoot', (down) => (this.carShootBtn = down));
  }

  private bindButton(id: string, fn: (down: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e: Event) => { e.preventDefault(); e.stopPropagation(); el.classList.add('pressed'); fn(true); };
    const up = (e: Event) => { e.preventDefault(); el.classList.remove('pressed'); fn(false); };
    el.addEventListener('touchstart', down, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    el.addEventListener('mousedown', down);
    el.addEventListener('mouseup', up);
    el.addEventListener('mouseleave', up);
  }

  private onTouchStart(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < window.innerWidth * 0.45 && this.joyId === null) {
        this.joyId = t.identifier;
        this.joyOrigin = { x: t.clientX, y: t.clientY };
        this.joyBase.style.display = 'block';
        this.joyBase.style.left = `${t.clientX}px`;
        this.joyBase.style.top = `${t.clientY}px`;
        this.joyKnob.style.transform = 'translate(-50%, -50%)';
      } else if (this.lookId === null) {
        this.lookId = t.identifier;
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }
    if (e.touches.length === 2 && this.joyId === null) {
      const [a, b] = [e.touches[0], e.touches[1]];
      this.pinchDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }
  }

  private onTouchMove(e: TouchEvent): void {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) {
        let dx = t.clientX - this.joyOrigin.x;
        let dy = t.clientY - this.joyOrigin.y;
        const len = Math.hypot(dx, dy);
        if (len > this.joyRadius) {
          dx = (dx / len) * this.joyRadius;
          dy = (dy / len) * this.joyRadius;
        }
        this.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
        this.move.x = dx / this.joyRadius;
        this.move.y = -dy / this.joyRadius;
      } else if (t.identifier === this.lookId) {
        this.look.x += t.clientX - this.lookLast.x;
        this.look.y += t.clientY - this.lookLast.y;
        this.lookLast = { x: t.clientX, y: t.clientY };
      }
    }
    if (e.touches.length === 2 && this.joyId === null && this.pinchDist > 0) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      this.zoom += (this.pinchDist - d) * 0.02;
      this.pinchDist = d;
    }
  }

  private onTouchEnd(e: TouchEvent): void {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) {
        this.joyId = null;
        this.move.x = this.move.y = 0;
        this.joyBase.style.display = 'none';
      } else if (t.identifier === this.lookId) {
        this.lookId = null;
      }
    }
    if (e.touches.length < 2) this.pinchDist = 0;
  }

  /** Einmal pro Frame aufrufen: liefert Tastatur-Zustand zusammen mit dem Joystick. */
  poll(): void {
    if (this.joyId === null) {
      const k = this.keys;
      let x = 0, y = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) y += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) y -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) x -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) x += 1;
      const len = Math.hypot(x, y) || 1;
      this.move.x = x / len;
      this.move.y = y / len;
    }
    this.runKey = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    this.handbrake = this.handbrakeBtn || this.keys.has('Space');
    if (this.keys.has('Space') || this.keys.has('KeyF') || this.fireMouse) this.attackHeld = true;
    else if (!document.getElementById('btn-attack')?.classList.contains('pressed')) this.attackHeld = false;
  }

  /** Schießen aus dem Auto: F oder Knopf (Leertaste ist dort die Handbremse) */
  get carShoot(): boolean {
    return this.carShootBtn || this.keys.has('KeyF') || this.fireMouse;
  }

  consumeAction(): boolean {
    const a = this.actionQueued;
    this.actionQueued = false;
    return a;
  }

  consumeHorn(): boolean {
    const h = this.hornQueued;
    this.hornQueued = false;
    return h;
  }

  consumeRadio(): boolean {
    const r = this.radioQueued;
    this.radioQueued = false;
    return r;
  }

  /** Alle gedrückten Tasten/Buttons vergessen (z. B. beim Ein-/Aussteigen) */
  reset(): void {
    this.actionQueued = this.hornQueued = this.radioQueued = false;
  }

  consumeLook(): { x: number; y: number; zoom: number } {
    const r = { x: this.look.x, y: this.look.y, zoom: this.zoom };
    this.look.x = this.look.y = 0;
    this.zoom = 0;
    return r;
  }
}
