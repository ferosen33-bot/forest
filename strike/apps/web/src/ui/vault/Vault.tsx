import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { CASE_POINTS, itemOf, RARITY_BY_ID, REWARD_BY_ID, SKIN_BY_ID, type CaseId, type Item, type RarityId } from '@strike/shared';
import { assetUrl } from '../../game/render/assets';
import { ItemStage, type OpenCue, type Show } from '../../game/render/itemStage';
import { audio } from '../../game/audio/audio';
import { useBag, type BagSource } from '../../career';
import { useAccount } from '../account';
import { SHEET, SHEET_COLS, SHEET_ROWS } from '../itemSheet';

/**
 * Gemeinsamer Rahmen von Depot, Waffenkammer und Atelier: Der Gegenstand steht groß in der Mitte auf der 3D-Bühne,
 * links und rechts liegen die Listen, unten, was man gerade ansieht. Beim Öffnen einer Kiste gehört der ganze
 * Bildschirm der Szene (`cinema`).
 */
export interface StageApi {
  open(id: CaseId, item: Item, cue: (c: OpenCue) => void): Promise<void>;
  skip(): void;
}

export function Vault(p: { title: string; onBack: () => void; /** Esc, falls es erst eine Vorschau schließt; sonst wie „Zurück“ */ onEsc?: () => void; show: Show | null; tint?: string | null; api?: Ref<StageApi>; cinema?: boolean; head?: ReactNode; left?: ReactNode; right?: ReactNode; foot?: ReactNode; testId: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const hole = useRef<HTMLDivElement>(null);
  const stage = useRef<ItemStage | null>(null);
  const [flat, setFlat] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = canvas.current!;
    let st: ItemStage;
    try {
      st = stage.current = new ItemStage(c);
    } catch (e) {
      // Ohne WebGL bleiben die Bilder in den Listen
      console.warn('Bühne nicht möglich', e);
      setFlat(true);
      return;
    }
    const fit = () => {
      const a = c.getBoundingClientRect(),
        h = hole.current!.getBoundingClientRect();
      if (a.width && h.width) st.margins(h.left - a.left, h.top - a.top, a.right - h.right, a.bottom - h.bottom + h.height * 0.06);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    ro.observe(hole.current!);
    let drag: number | null = null,
      x = 0,
      y = 0;
    const down = (e: PointerEvent) => {
      drag = e.pointerId;
      x = e.clientX;
      y = e.clientY;
      c.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (drag !== e.pointerId) return;
      st.drag(e.clientX - x, e.clientY - y);
      x = e.clientX;
      y = e.clientY;
    };
    const up = () => (drag = null);
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    return () => {
      ro.disconnect();
      st.dispose();
      stage.current = null;
    };
  }, []);

  useImperativeHandle(p.api, () => ({
    open: async (id, item, cue) => {
      if (!stage.current) return cue('done');
      await stage.current.open(id, item, cue);
    },
    skip: () => stage.current?.skip(),
  }));

  const key = JSON.stringify(p.show);
  useEffect(() => {
    if (!p.show) return;
    let on = true;
    const wait = setTimeout(() => on && setBusy(true), 200);
    stage.current
      ?.show(p.show)
      .catch((e) => console.warn('Bühne', e))
      .finally(() => {
        clearTimeout(wait);
        if (on) setBusy(false);
      });
    return () => {
      on = false;
      clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => stage.current?.tint(p.tint ?? null), [p.tint, key]);

  const back = useRef(p.onBack);
  back.current = p.onEsc ?? p.onBack;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape') back.current();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // Über allem anderen, auch über der Kopfzeile des einfachen Menüs
  return createPortal(
    <div className={`vault ${p.cinema ? 'cinema' : ''}`} data-testid={p.testId} style={p.tint ? ({ '--tint': p.tint } as React.CSSProperties) : undefined}>
      <canvas ref={canvas} className="vault-stage" role="img" aria-label="3D-Ansicht, mit der Maus drehbar" />
      <header className="vault-head">
        <button className="back" onClick={p.onBack} data-testid="back">
          ← Zurück
        </button>
        <h2>{p.title}</h2>
        {p.head}
      </header>
      <aside className="vault-left">{p.left}</aside>
      <div className="vault-hole" ref={hole} aria-hidden="true">
        {busy && <span className="vault-busy" />}
        {flat && <span className="muted">Die 3D-Ansicht braucht WebGL.</span>}
      </div>
      <aside className="vault-right">{p.right}</aside>
      <footer className="vault-foot">{p.foot}</footer>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------------------ Bausteine

/** Vorschaubild eines Gegenstands, eines Skins oder einer Kiste (`case_<id>`) aus dem gemeinsamen Bildbogen */
export function ItemPic({ id, className = '' }: { id: string; className?: string }) {
  const n = SHEET.indexOf(id);
  if (n < 0) return <span className={`item-pic ${className}`} />;
  return (
    <span
      className={`item-pic ${className}`}
      style={{
        backgroundImage: `url(${assetUrl('paint/items.webp')})`,
        backgroundSize: `${SHEET_COLS * 100}% ${SHEET_ROWS * 100}%`,
        backgroundPosition: `${((n % SHEET_COLS) / (SHEET_COLS - 1)) * 100}% ${(Math.floor(n / SHEET_COLS) / (SHEET_ROWS - 1)) * 100}%`,
      }}
    />
  );
}

export const KIND_NAME = { skin: 'Lackierung', glove: 'Handschuhe', outfit: 'Kleidung' } as const;
export const rarityOf = (id: string | null | undefined) => {
  const i = itemOf(id);
  return i ? RARITY_BY_ID[i.rarity] : null;
};
export const nameOf = (id: string | undefined) => (id ? (SKIN_BY_ID[id]?.name ?? itemOf(id)?.name ?? id) : 'Werkszustand');

/** Kachel in einer Liste: Bild, Name, Farbkante der Seltenheit */
export function ItemTile(p: { id: string; name?: string; note?: ReactNode; active?: boolean; peek?: boolean; locked?: boolean; onClick: () => void; testId?: string; pic?: ReactNode; title?: string }) {
  const r = rarityOf(p.id);
  return (
    <button
      className={`item-tile ${p.active ? 'active' : ''} ${p.peek ? 'peek' : ''} ${p.locked ? 'locked' : ''}`}
      style={r ? ({ '--r': r.color } as React.CSSProperties) : undefined}
      title={p.title}
      aria-pressed={p.active}
      data-testid={p.testId ?? `item-${p.id}`}
      onMouseEnter={() => audio.uiClick('hover')}
      onClick={() => {
        audio.uiClick('click');
        p.onClick();
      }}
    >
      {p.pic ?? <ItemPic id={p.id} />}
      <span className="item-name">{p.name ?? nameOf(p.id)}</span>
      {p.note}
    </button>
  );
}

export function RarityTag({ id }: { id: RarityId }) {
  const r = RARITY_BY_ID[id];
  return (
    <span className="rarity" style={{ '--r': r.color } as React.CSSProperties}>
      {r.name}
    </span>
  );
}

export const TokenIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 2h10l5 5v10l-5 5H7l-5-5V7z" fill="none" stroke="#ffb02e" strokeWidth="2" />
    <path d="M12 6.5 14 10l4 .6-3 2.7.7 4-3.7-1.9-3.7 1.9.7-4-3-2.7 4-.6z" fill="#ffb02e" />
  </svg>
);
export const ShardIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 1.500 18.500 9 12 22.500 5.500 9z" fill="#19d3ff" />
    <path d="M12 1.500 18.500 9 12 10.500z" fill="#c9f5ff" />
    <path d="M12 10.500 18.500 9 12 22.500z" fill="#0c86a8" />
  </svg>
);

// ------------------------------------------------------------------ Bestand

/** Konto oder Gerät: gilt für alle drei Orte, bis das Spiel neu geladen wird */
let chosen: BagSource | null = null;
export function useSource(): [BagSource, (s: BagSource) => void, boolean] {
  const me = useAccount().me;
  const [, again] = useState(0);
  const src: BagSource = me ? (chosen ?? 'account') : 'device';
  return [
    src,
    (s) => {
      chosen = s;
      again((n) => n + 1);
    },
    !!me,
  ];
}

export function Wallet({ source, onSource, both }: { source: BagSource; onSource: (s: BagSource) => void; both: boolean }) {
  const { supply } = useBag(source);
  return (
    <div className="wallet" data-testid="wallet">
      {both && (
        <div className="wallet-src" role="group" aria-label="Bestand">
          {(['account', 'device'] as const).map((s) => (
            <button key={s} className={source === s ? 'on' : ''} aria-pressed={source === s} onClick={() => onSource(s)} title={s === 'account' ? 'Gilt in Online-Matches' : 'Gilt in Spielen gegen Bots und mit Freunden auf diesem Gerät'}>
              {s === 'account' ? 'Konto' : 'Dieses Gerät'}
            </button>
          ))}
        </div>
      )}
      <div className="wallet-bar" title="Jedes beendete Match füllt den Nachschub: Spielzeit, Sieg, Abschüsse und MVP zählen">
        <span>
          Nachschub <b data-testid="supply-points">{supply.points}</b> / {CASE_POINTS}
        </span>
        <i style={{ transform: `scaleX(${supply.points / CASE_POINTS})` }} />
      </div>
      <span className="wallet-n" title="Kistenmarken: Eine Marke öffnet eine Kiste">
        <TokenIcon />
        <b data-testid="tokens">{supply.tokens}</b> {supply.tokens === 1 ? 'Marke' : 'Marken'}
      </span>
      <span className="wallet-n" title="Splitter aus doppelten Funden: Damit baust du, was dir fehlt">
        <ShardIcon />
        <b data-testid="shards">{supply.shards}</b> Splitter
      </span>
    </div>
  );
}

/** Ziel einer Freischaltung durch Spielen */
export const goalOf = (id: string) => REWARD_BY_ID[id];
