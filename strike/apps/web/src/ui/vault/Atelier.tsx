import { useState } from 'react';
import { personOf, CASES, EMBLEM_FRAMES, itemOf, ITEMS, RARITIES, TEAM_LOOKS, type LookSide } from '@strike/shared';
import type { Show } from '../../game/render/itemStage';
import { audio } from '../../game/audio/audio';
import { useCareers } from '../../career';
import { settings, useSettings } from '../../settings';
import type { Nav } from '../App';
import { Button } from '../common';
import { mySide, setMySide } from '../side';
import { Portrait } from '../PlayerCard';
import { RankBadge } from '../RankBadge';
import { SideCards, Tabs } from './Armory';
import { CraftButton } from './Depot';
import { Goal } from './Goal';
import { ItemPic, ItemTile, nameOf, rarityOf, RarityTag, useSource, Vault, Wallet } from './Vault';

type Tab = 'outfit' | 'glove' | 'frame';
const RANK = (id: string) => RARITIES.findIndex((r) => r.id === itemOf(id)?.rarity);

/** Atelier: Figur je Seite, Kleidung, Handschuhe und Emblem-Rahmen */
export function AtelierScreen({ nav, onSide }: { nav: Nav; onSide?: (t: 1 | 2) => void }) {
  const s = useSettings();
  const c = useCareers();
  const [source, setSource, both] = useSource();
  const [tab, setTab] = useState<Tab>('outfit');
  const [side, setSide] = useState<LookSide>(mySide);
  const [peek, setPeek] = useState<string | null>(null);
  const kind = tab === 'frame' ? 'outfit' : tab;
  const cur = s.wear[kind];
  const seen = tab === 'frame' ? cur : (peek ?? cur);
  const item = itemOf(seen);
  const mine = (id: string) => c.where(id) !== null;
  const owned = seen ? mine(seen) : true;
  const choose = (id: string | null) => {
    const wear = { ...s.wear };
    if (id) wear[kind] = id;
    else delete wear[kind];
    settings.set({ wear });
    setPeek(null);
  };
  const list = ITEMS.filter((i) => i.kind === kind)
    .map((i) => i.id)
    .sort((a, b) => +mine(b) - +mine(a) || RANK(b) - RANK(a));
  const gun = s.loadout.primary[side === 2 ? 2 : 1];
  const look = s.looks[side];
  const show: Show = tab === 'glove' ? { kind: 'glove', glove: seen } : { kind: 'figure', team: side, look: Math.max(0, look), wear: { ...s.wear, ...(seen && { [kind]: seen }) }, weapon: gun, skin: s.skins[gun] };
  return (
    <Vault
      testId="atelier"
      title="Atelier"
      onBack={() => nav.go('menu')}
      onEsc={() => (peek ? setPeek(null) : nav.go('menu'))}
      show={show}
      tint={tab === 'frame' ? null : (rarityOf(seen)?.color ?? null)}
      head={
        <>
          <Tabs
            value={tab}
            set={(t) => {
              setTab(t);
              setPeek(null);
            }}
            tabs={[['outfit', 'Kleidung'], ['glove', 'Handschuhe'], ['frame', 'Emblem']]}
          />
          {tab !== 'frame' && <Wallet source={source} onSource={setSource} both={both} />}
        </>
      }
      left={
        <>
          <SideCards
            side={side}
            sides={[1, 2, 3]}
            set={(t) => {
              setSide(t);
              setMySide(t);
              if (t !== 3) onSide?.(t);
            }}
          />
          <h3>Figur</h3>
          <div className="look-row" role="group" aria-label="Aussehen der Figur">
            {[-1, ...Array.from({ length: TEAM_LOOKS }, (_, n) => n)].map((n) => (
              <button
                key={n}
                className={look === n ? 'on' : ''}
                aria-pressed={look === n}
                data-testid={`look-${n}`}
                title={n < 0 ? 'Das Spiel verteilt die Figuren so, dass sich ein Team unterscheidet' : personOf(side, n).job}
                onClick={() => {
                  audio.uiClick('click');
                  settings.set({ looks: { ...s.looks, [side]: n } });
                }}
              >
                {n < 0 ? (
                  'Auto'
                ) : (
                  <>
                    <Portrait who={personOf(side, n).id} />
                    <span>{personOf(side, n).name}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <p className="look-line">{look < 0 ? 'Jedes Match jemand anderes.' : `„${personOf(side, look).line}“`}</p>
          <p className="vault-note">Weste, Helm und Stiefel behalten die Farben der Seite. So bleibt im Match auf einen Blick klar, wer zu wem gehört.</p>
        </>
      }
      right={
        tab === 'frame' ? (
          <div data-testid="frames">
            <p className="vault-note">Ein Rahmen um dein Emblem in der Punktetafel, bei der MVP-Anzeige und im Profil. Alle Rahmen werden freigespielt.</p>
            <div className="item-grid frames">
              <ItemTile id="none" name="Ohne Rahmen" testId="frame-none" active={!s.emblemFrame} pic={<RankBadge rank={-1} size={56} animated={false} />} onClick={() => settings.set({ emblemFrame: '' })} />
              {EMBLEM_FRAMES.map((f) => {
                const where = c.where(f.id);
                return (
                  <button key={f.id} className={`item-tile ${s.emblemFrame === f.id ? 'active' : ''} ${where === null ? 'locked' : ''}`} disabled={where === null} onClick={() => settings.set({ emblemFrame: f.id })} data-testid={`frame-${f.id}`}>
                    <RankBadge rank={-1} size={74} animated={false} frame={f.id} />
                    <span className="item-name">{f.name}</span>
                    {where ? <small className="where">{where}</small> : null}
                    {where === null && <Goal id={f.id} local={c.local} server={c.server} />}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="item-grid">
            <ItemTile id="none" name="Teamfarben" testId="wear-none" active={!cur && !peek} pic={<ItemPic id={kind === 'glove' ? 'g_nylon' : 'o_nylon'} className="plain" />} onClick={() => choose(null)} />
            {list.map((id) => {
              const where = c.where(id);
              return <ItemTile key={id} id={id} active={cur === id} peek={peek === id} locked={where === null} note={where ? <small className="where">{where}</small> : null} onClick={() => (where === null ? setPeek(peek === id ? null : id) : choose(id))} />;
            })}
          </div>
        )
      }
      foot={
        tab !== 'frame' && (
          <div className="look" data-testid="look">
            <span>
              {item && <RarityTag id={item.rarity} />}
              <b>{seen ? nameOf(seen) : 'Teamfarben'}</b>
              <small>
                {item?.desc ?? (kind === 'glove' ? 'Die Handschuhe deiner Figur' : 'Die Kleidung deiner Figur')}
                {!owned && item && ` – aus der ${CASES.find((k) => k.id === item.case)!.name}`}
              </small>
            </span>
            {!owned && item && <CraftButton item={item} source={source} nav={nav} />}
            {!owned && item && <Button onClick={() => nav.go('cases')}>Zum Depot</Button>}
          </div>
        )
      }
    />
  );
}
