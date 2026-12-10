// Emote-Knopf: schnelle Gesten ohne Tippen (wichtig am Handy).
import type { Pose } from '../net/Protocol';

export const EMOTE_BUTTONS: { pose: Pose; icon: string; label: string }[] = [
  { pose: 'wave', icon: '👋', label: 'Winken' },
  { pose: 'cheer', icon: '🙌', label: 'Jubeln' },
  { pose: 'dance', icon: '💃', label: 'Tanzen' },
  { pose: 'point', icon: '👉', label: 'Zeigen' },
  { pose: 'salute', icon: '🫡', label: 'Salutieren' },
  { pose: 'facepalm', icon: '🤦', label: 'Facepalm' },
  { pose: 'yes', icon: '👍', label: 'Nicken' },
  { pose: 'no', icon: '🙅', label: 'Nein' },
  { pose: 'talk', icon: '🗣️', label: 'Reden' },
  { pose: 'fold', icon: '🙎', label: 'Arme' },
  { pose: 'phone', icon: '📱', label: 'Telefon' },
  { pose: 'sit', icon: '🪑', label: 'Sitzen' },
  { pose: 'crouch', icon: '🧎', label: 'Hocken' },
  { pose: 'handsup', icon: '🙌', label: 'Hände hoch' },
];

export class EmotePanel {
  private panel: HTMLElement;
  private btn: HTMLElement;

  constructor(pick: (p: Pose) => void, current: () => Pose, click: () => void) {
    this.btn = document.getElementById('btn-emote')!;
    this.panel = document.getElementById('emote-panel')!;
    this.panel.innerHTML = EMOTE_BUTTONS.map((e) => `<button data-pose="${e.pose}"><span>${e.icon}</span>${e.label}</button>`).join('')
      + '<button data-pose="none" class="stop"><span>✋</span>Stopp</button>';
    this.btn.addEventListener('click', () => {
      click();
      const open = this.panel.classList.toggle('hidden') === false;
      if (open) this.mark(current());
    });
    this.panel.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-pose]');
      if (!b) return;
      click();
      pick(b.dataset.pose as Pose);
      this.close();
    });
    for (const ev of ['touchstart', 'touchmove'] as const) this.panel.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  }

  close(): void {
    this.panel.classList.add('hidden');
  }

  private mark(p: Pose): void {
    this.panel.querySelectorAll<HTMLElement>('[data-pose]').forEach((b) => b.classList.toggle('on', b.dataset.pose === p && p !== 'none'));
  }
}
