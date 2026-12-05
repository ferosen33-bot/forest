// Tuning-Werkstatt „Neon Motors“: Lack, Finish, Motor, Fahrwerk, Unterbodenneon, Felgen,
// Scheibentönung, Spoiler und Reparatur. Änderungen sind sofort am Auto zu sehen;
// bezahlt wird am Ende alles zusammen (oder „Verlassen“ setzt alles zurück).
import type { Finish, Tune, Vehicle } from '../entities/Vehicle';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const PAINT = ['#ff2e63', '#ff6a3d', '#ffc300', '#7cff6b', '#08d9d6', '#3d8bff', '#8a3dff', '#ff7ad9', '#ffffff', '#c0c4cc', '#3a3d42', '#0c0c0e', '#6e0d14', '#0f2147', '#1e3a2a', '#d4af37'];
const NEON = ['#ff3d8b', '#38e8ff', '#8a3dff', '#7cff6b', '#ffc300', '#ff3b3b', '#ffffff'];
const RIMS = ['#0c0c0e', '#ffffff', '#d4af37', '#ff2e63', '#38e8ff', '#7cff6b', '#8a3dff'];

export const PRICES = {
  paint: 400,
  finish: { gloss: 0, metallic: 600, matte: 900, pearl: 1800, chrome: 4000 } as Record<Finish, number>,
  engine: [0, 1500, 4000, 9000],
  grip: [0, 1200, 3500],
  neon: 1500,
  rims: 700,
  tint: [0, 400, 900],
  spoiler: 1200,
};

const FINISH_LABEL: [Finish, string][] = [['gloss', 'Glanz'], ['metallic', 'Metallic'], ['matte', 'Matt'], ['pearl', 'Perleffekt'], ['chrome', 'Chrom']];

export function repairCost(health: number): number {
  return health >= 0.999 ? 0 : Math.round((1 - health) * 900 + 50);
}

/** Kosten von `from` nach `to` (Rückbau ist kostenlos) */
export function tuneCost(from: Tune, to: Tune): number {
  let c = 0;
  if (to.color !== from.color) c += PRICES.paint;
  if (to.finish !== from.finish) c += PRICES.finish[to.finish];
  c += Math.max(0, PRICES.engine[to.engine] - PRICES.engine[from.engine]);
  c += Math.max(0, PRICES.grip[to.grip] - PRICES.grip[from.grip]);
  if (to.neon && to.neon !== from.neon) c += PRICES.neon;
  if (to.rims && to.rims !== from.rims) c += PRICES.rims;
  c += Math.max(0, PRICES.tint[to.tint] - PRICES.tint[from.tint]);
  if (to.spoiler && !from.spoiler) c += PRICES.spoiler;
  return c;
}

export interface TuningResult {
  tune: Tune;
  cost: number;
  repaired: boolean;
  repainted: boolean;
}

export class TuningShop {
  private car: Vehicle | null = null;
  private original!: Tune;
  private draft!: Tune;
  private owned = false;
  private cash = 0;
  private openState = false;

  constructor(private onPay: (r: TuningResult) => void, private onClose: () => void, private click: () => void) {
    $('tn-pay').addEventListener('click', () => this.pay());
    $('tn-leave').addEventListener('click', () => this.leave());
  }

  get isOpen(): boolean {
    return this.openState;
  }

  open(car: Vehicle, owned: boolean, cash: number): void {
    this.car = car;
    this.owned = owned;
    this.cash = cash;
    this.original = car.tune;
    this.draft = car.tune;
    this.openState = true;
    $('tuning').classList.remove('hidden');
    this.render();
  }

  private close(): void {
    this.openState = false;
    $('tuning').classList.add('hidden');
    this.car = null;
    this.onClose();
  }

  private leave(): void {
    this.click();
    this.car?.applyTune(this.original);
    this.close();
  }

  private total(): { tune: number; repair: number } {
    return { tune: tuneCost(this.original, this.draft), repair: repairCost(this.car?.health ?? 1) };
  }

  private pay(): void {
    const t = this.total();
    const cost = t.tune + t.repair;
    if (cost > this.cash) return;
    this.click();
    this.onPay({ tune: { ...this.draft }, cost, repaired: t.repair > 0, repainted: this.draft.color !== this.original.color || this.draft.finish !== this.original.finish });
    this.close();
  }

  private set(change: Partial<Tune>): void {
    this.click();
    this.draft = { ...this.draft, ...change };
    this.car?.applyTune(this.draft);
    const panel = $('tn-options').parentElement!;
    const sc = panel.scrollTop;
    this.render();
    panel.scrollTop = sc;
  }

  private render(): void {
    const car = this.car!;
    const d = this.draft;
    const box = $('tn-options');
    box.innerHTML = '';
    const group = (title: string, price?: string) => {
      const g = document.createElement('div');
      g.className = 'group';
      g.innerHTML = `<b>${title}${price ? ` <span class="price">${price}</span>` : ''}</b>`;
      box.appendChild(g);
      return g;
    };
    const swatches = (g: HTMLElement, colors: string[], current: string | null, pick: (c: string) => void, offLabel?: string, off?: () => void) => {
      const row = document.createElement('div');
      row.className = 'swatches';
      if (offLabel) {
        const b = document.createElement('button');
        b.className = `chip${current === null ? ' on' : ''}`;
        b.textContent = offLabel;
        b.addEventListener('click', () => off!());
        row.appendChild(b);
      }
      for (const c of colors) {
        const b = document.createElement('button');
        b.className = `sw${current === c ? ' on' : ''}`;
        b.style.background = c;
        b.addEventListener('click', () => pick(c));
        row.appendChild(b);
      }
      g.appendChild(row);
    };
    const chips = <T,>(g: HTMLElement, opts: [T, string][], current: T, pick: (v: T) => void) => {
      const row = document.createElement('div');
      row.className = 'chips';
      for (const [v, label] of opts) {
        const b = document.createElement('button');
        b.className = `chip${current === v ? ' on' : ''}`;
        b.textContent = label;
        b.addEventListener('click', () => pick(v));
        row.appendChild(b);
      }
      g.appendChild(row);
    };
    const fmt = (n: number) => `${n.toLocaleString('de-DE')} $`;

    // Werte
    const stats = document.createElement('div');
    stats.className = 'tn-stats';
    const bar = (label: string, v: number) => `<div class="tn-stat"><span>${label}</span><i><em style="width:${Math.min(100, v * 100)}%"></em></i></div>`;
    stats.innerHTML = `<div class="tn-car">${car.spec.label} · ${Math.round(car.maxSpeed * 3.6)} km/h</div>`
      + bar('Leistung', car.accel / 22) + bar('Spitze', car.maxSpeed / 65) + bar('Grip', car.grip / 12)
      + (car.health < 0.999 ? bar('Zustand', car.health) : '');
    box.appendChild(stats);

    if (!this.owned) {
      const n = document.createElement('p');
      n.className = 'tn-note';
      n.textContent = 'Das ist nicht dein Auto. Wir reparieren und lackieren – ohne Fragen. Für echtes Tuning brauchst du ein eigenes Auto (Handy → Garage).';
      box.appendChild(n);
    }
    swatches(group('Lackfarbe', fmt(PRICES.paint)), PAINT, d.color, (c) => this.set({ color: c }));
    chips(group('Finish'), FINISH_LABEL.map(([f, l]) => [f, `${l}${PRICES.finish[f] ? ` · ${fmt(PRICES.finish[f])}` : ''}`] as [Finish, string]), d.finish, (f) => this.set({ finish: f }));
    if (this.owned) {
      chips(group('Motor'), [[0, 'Serie'], [1, 'Stufe 1'], [2, 'Stufe 2'], [3, 'Stufe 3']] as [number, string][], d.engine, (v) => this.set({ engine: v }));
      chips(group('Reifen & Fahrwerk'), [[0, 'Serie'], [1, 'Sport'], [2, 'Rennsport']] as [number, string][], d.grip, (v) => this.set({ grip: v }));
      swatches(group('Unterbodenneon', fmt(PRICES.neon)), NEON, d.neon, (c) => this.set({ neon: c }), 'Aus', () => this.set({ neon: null }));
      swatches(group('Felgen', fmt(PRICES.rims)), RIMS, d.rims, (c) => this.set({ rims: c }), 'Chrom', () => this.set({ rims: null }));
      chips(group('Scheiben'), [[0, 'Klar'], [1, `Getönt · ${fmt(PRICES.tint[1])}`], [2, `Limo · ${fmt(PRICES.tint[2])}`]] as [number, string][], d.tint, (v) => this.set({ tint: v }));
      chips(group('Heckflügel', fmt(PRICES.spoiler)), [[false, 'Ohne'], [true, 'GT-Flügel']] as [boolean, string][], d.spoiler, (v) => this.set({ spoiler: v }));
    }

    const t = this.total();
    const sum = t.tune + t.repair;
    $('tn-total').innerHTML = `${t.repair ? `Reparatur ${fmt(t.repair)}<br>` : ''}${t.tune ? `Tuning ${fmt(t.tune)}<br>` : ''}<b>Gesamt: ${fmt(sum)}</b> <small>(Konto: ${fmt(this.cash)})</small>`;
    const pay = $<HTMLButtonElement>('tn-pay');
    pay.disabled = sum === 0 || sum > this.cash;
    pay.textContent = sum > this.cash ? 'Zu wenig Geld' : sum === 0 ? 'Nichts geändert' : `Bezahlen ${fmt(sum)}`;
  }
}
