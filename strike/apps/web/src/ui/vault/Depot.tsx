import { useEffect, useRef, useState } from 'react';
import { CASE_POINTS, CASES, itemOf, ITEMS, oddsOf, PITY, RARITIES, RARITY_BY_ID, WEAPON_BY_ID, type CaseDrop, type CaseId, type Item } from '@strike/shared';
import { audio } from '../../game/audio/audio';
import { showItem, shownOn, type OpenCue, type Show } from '../../game/render/itemStage';
import { craftBag, openBag, useBag, type BagSource } from '../../career';
import { settings } from '../../settings';
import type { Nav } from '../App';
import { Button } from '../common';
import { ItemPic, ItemTile, KIND_NAME, RarityTag, ShardIcon, TokenIcon, useSource, Vault, Wallet, type StageApi } from './Vault';

const percent = (n: number) => `${(n / 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %`;

/** Gegenstand anlegen: Lack auf die gezeigte Waffe, Handschuhe und Kleidung auf die Figur */
export function equip(i: Item, weapon = shownOn(i.paint)) {
  const s = settings.get();
  settings.set(i.kind === 'skin' ? { skins: { ...s.skins, [weapon]: i.id } } : { wear: { ...s.wear, [i.kind]: i.id } });
}
export const equipLabel = (i: Item) => (i.kind === 'skin' ? `Auf ${WEAPON_BY_ID[shownOn(i.paint)].name} anlegen` : 'Anziehen');
const equipped = (i: Item) => {
  const s = settings.get();
  return i.kind === 'skin' ? s.skins[shownOn(i.paint)] === i.id : s.wear[i.kind] === i.id;
};

/** Fehlendes aus Splittern bauen */
export function CraftButton({ item, source, nav }: { item: Item; source: BagSource; nav: Nav }) {
  const { supply } = useBag(source);
  const [busy, setBusy] = useState(false);
  const cost = RARITY_BY_ID[item.rarity].craft;
  return (
    <Button
      disabled={busy || supply.shards < cost}
      title={supply.shards < cost ? `Dir fehlen noch ${cost - supply.shards} Splitter. Splitter gibt es für doppelte Funde.` : 'Aus Splittern bauen'}
      testId="craft"
      onClick={() => {
        setBusy(true);
        craftBag(source, item.id)
          .then(() => audio.uiClick('buy'))
          .catch((e: Error) => nav.error(e.message))
          .finally(() => setBusy(false));
      }}
    >
      Bauen · {cost} <ShardIcon size={14} />
    </Button>
  );
}

export function DepotScreen({ nav }: { nav: Nav }) {
  const [source, setSource, both] = useSource();
  const { supply, items } = useBag(source);
  const [id, setId] = useState<CaseId>('harbor');
  const [peek, setPeek] = useState<string | null>(null);
  const [drop, setDrop] = useState<CaseDrop | null>(null);
  const [phase, setPhase] = useState<'idle' | 'open' | 'done'>('idle');
  const [, redraw] = useState(0);
  const api = useRef<StageApi>(null);
  useEffect(() => audio.prepareCases(), []);
  const c = CASES.find((x) => x.id === id)!;
  const pool = ITEMS.filter((i) => i.case === id);
  const odds = oddsOf(supply.pity);
  const sure = PITY - supply.pity;
  const won = drop ? itemOf(drop.item)! : null;
  const seen = peek ? itemOf(peek)! : null;

  const open = async () => {
    if (phase === 'open' || supply.tokens < 1) return;
    setPeek(null);
    setPhase('open');
    try {
      const d = await openBag(source, id);
      setDrop(d);
      const item = itemOf(d.item)!;
      await api.current!.open(id, item, (cue: OpenCue) => {
        audio.caseCue(cue, RARITIES.findIndex((r) => r.id === item.rarity));
        if (cue === 'done') setPhase('done');
      });
    } catch (e) {
      setPhase('idle');
      setDrop(null);
      nav.error((e as Error).message);
    }
  };
  const close = () => {
    setPhase('idle');
    setDrop(null);
  };
  const show: Show | null = phase !== 'idle' ? null : seen ? showItem(seen) : { kind: 'case', id };
  const tint = phase === 'done' && won ? RARITY_BY_ID[won.rarity].color : phase === 'open' ? null : seen ? RARITY_BY_ID[seen.rarity].color : c.color;

  return (
    <Vault
      testId="depot"
      title="Depot"
      onBack={() => (phase === 'open' ? api.current?.skip() : phase === 'done' ? close() : nav.go('menu'))}
      onEsc={() => (phase === 'open' ? api.current?.skip() : phase === 'done' ? close() : peek ? setPeek(null) : nav.go('menu'))}
      api={api}
      show={show}
      tint={tint}
      cinema={phase !== 'idle'}
      head={<Wallet source={source} onSource={setSource} both={both} />}
      left={
        <>
          <h3>Kisten</h3>
          {CASES.map((k) => {
            const all = ITEMS.filter((i) => i.case === k.id);
            const have = all.filter((i) => items.includes(i.id)).length;
            return (
              <button
                key={k.id}
                className={`case-card ${k.id === id ? 'active' : ''}`}
                style={{ '--r': k.color } as React.CSSProperties}
                aria-pressed={k.id === id}
                data-testid={`case-${k.id}`}
                onClick={() => {
                  audio.uiClick('click');
                  setId(k.id);
                  setPeek(null);
                }}
              >
                <ItemPic id={`case_${k.id}`} />
                <span>
                  <b>{k.name}</b>
                  <small>{k.desc}</small>
                  <small className="have">
                    {have} von {all.length} gesammelt
                  </small>
                </span>
              </button>
            );
          })}
          <p className="vault-note">Nur durch Spielen: Jedes beendete Match füllt den Nachschub, ein voller Balken ist eine Marke. Kisten und Marken kann man nicht kaufen, und nichts davon macht stärker.</p>
        </>
      }
      right={
        <>
          <h3>Inhalt und Chancen</h3>
          <p className="vault-note" data-testid="pity">
            {sure <= 1 ? 'Diese Kiste enthält sicher Episch oder besser.' : `Spätestens in ${sure} Kisten ist Episch oder besser dabei.`} Was dir fehlt, kommt zuerst; Doppeltes wird zu Splittern.
          </p>
          {[...RARITIES].reverse().map((r) => {
            const list = pool.filter((i) => i.rarity === r.id);
            const o = odds[RARITIES.indexOf(r)];
            return (
              <section key={r.id} className="odds" style={{ '--r': r.color } as React.CSSProperties}>
                <h4>
                  <RarityTag id={r.id} />
                  <b data-testid={`odds-${r.id}`}>{percent(o)}</b>
                </h4>
                <div className="item-grid">
                  {list.map((i) => (
                    <ItemTile key={i.id} id={i.id} peek={peek === i.id} locked={!items.includes(i.id)} note={items.includes(i.id) ? <small className="ok">✓ {KIND_NAME[i.kind]}</small> : <small>{KIND_NAME[i.kind]}</small>} title={i.desc} onClick={() => setPeek(peek === i.id ? null : i.id)} />
                  ))}
                </div>
              </section>
            );
          })}
        </>
      }
      foot={
        phase === 'open' ? (
          <span className="vault-skip">Esc überspringt</span>
        ) : phase === 'done' && won && drop ? (
          <div className="loot" data-testid="loot" style={{ '--r': RARITY_BY_ID[won.rarity].color } as React.CSSProperties}>
            <RarityTag id={won.rarity} />
            <h3 data-testid="loot-name">{won.name}</h3>
            <p>
              {KIND_NAME[won.kind]} · {won.desc}
            </p>
            {drop.dup && (
              <p className="loot-dup">
                Hattest du schon: <b>+{drop.shards}</b> <ShardIcon size={14} /> Splitter
              </p>
            )}
            <div className="row-actions">
              {equipped(won) ? (
                <Button disabled testId="loot-on">
                  Angelegt ✓
                </Button>
              ) : (
                <Button
                  kind="primary"
                  testId="loot-equip"
                  onClick={() => {
                    equip(won);
                    redraw((n) => n + 1);
                  }}
                >
                  {equipLabel(won)}
                </Button>
              )}
              {supply.tokens > 0 && (
                <Button onClick={() => void open()} testId="loot-again">
                  Noch eine <TokenIcon size={14} /> {supply.tokens}
                </Button>
              )}
              <Button kind="ghost" onClick={close} testId="loot-close">
                Fertig
              </Button>
            </div>
          </div>
        ) : seen ? (
          <div className="look" data-testid="look">
            <span>
              <RarityTag id={seen.rarity} />
              <b>{seen.name}</b>
              <small>
                {KIND_NAME[seen.kind]} · {seen.desc}
              </small>
            </span>
            {!items.includes(seen.id) ? (
              <CraftButton item={seen} source={source} nav={nav} />
            ) : equipped(seen) ? (
              <Button disabled>Angelegt ✓</Button>
            ) : (
              <Button
                kind="primary"
                onClick={() => {
                  equip(seen);
                  redraw((n) => n + 1);
                }}
              >
                {equipLabel(seen)}
              </Button>
            )}
            <Button kind="ghost" onClick={() => setPeek(null)}>
              Zur Kiste
            </Button>
          </div>
        ) : (
          <div className="look open" data-testid="look">
            <span>
              <b>{c.name}</b>
              <small>{supply.tokens > 0 ? c.desc : `Keine Marke übrig. Noch ${CASE_POINTS - supply.points} Punkte Nachschub bis zur nächsten.`}</small>
            </span>
            <Button kind="primary" disabled={supply.tokens < 1} onClick={() => void open()} testId="case-open">
              Kiste öffnen <TokenIcon size={16} /> 1
            </Button>
          </div>
        )
      }
    />
  );
}
