import { chapterOf, CHAPTER_TOKENS, CHAPTER_XP, goalText, JOB_MAX, knows, PERSON, rungOf, SKIN_BY_ID, type Dossier } from '@strike/shared';
import { useFile } from '../dossier';
import { Button } from './common';
import { Portrait } from './PlayerCard';
import { ItemPic, TokenIcon } from './vault/Vault';

const de = (n: number) => n.toLocaleString('de-DE');

/** Ein laufender Auftrag als Zeile mit Balken */
export function JobLine({ who, file }: { who: string; file: Dossier }) {
  const p = PERSON[who],
    c = chapterOf(file, who);
  if (!p || !c) return null;
  const at = file.jobs[who] ?? 0;
  return (
    <div className="gain-job" style={{ ['--pc' as string]: p.color }} data-testid={`job-${who}`}>
      <Portrait who={who} />
      <div>
        <b>
          {p.name}: {c.title}
        </b>
        <span>{goalText(c.goal)}</span>
        <span className="gain-bar thin">
          <i style={{ transform: `scaleX(${at / c.goal.n})` }} />
        </span>
      </div>
      <strong>
        {de(at)}/{de(c.goal.n)}
      </strong>
    </div>
  );
}

/** Eine Person mit ihrer Geschichte: Erledigtes nachlesen, das nächste Kapitel annehmen oder zurückgeben */
export function PersonSheet({ who, talk }: { who: string; talk?: boolean }) {
  const f = useFile(),
    d = f.file,
    p = PERSON[who];
  const step = d.bonds[who] ?? 0,
    has = who in d.jobs,
    c = chapterOf(d, who),
    ok = knows(d, who),
    full = !has && Object.keys(d.jobs).length >= JOB_MAX,
    paint = SKIN_BY_ID[p.paint];
  const last = p.chapters[step - 1];
  return (
    <div className={`person ${talk ? 'talk' : ''}`} style={{ ['--pc' as string]: p.color }} data-testid={`person-${who}`}>
      <div className="person-pic">
        <Portrait who={who} />
        <span className="person-steps" aria-label={`${step} von ${p.chapters.length} Kapiteln erzählt`}>
          {p.chapters.map((_, i) => (
            <i key={i} className={i < step ? 'done' : i === step && has ? 'now' : ''} />
          ))}
        </span>
      </div>
      <div className="person-text">
        <h3>{p.name}</h3>
        <span className="person-job">{p.job}</span>
        {!talk && <p>{p.bio}</p>}
        {!ok ? (
          <p className="person-say">
            „{p.line}“
            <small>
              {p.name} gibt dir ab Stufe {p.from} Aufträge. Du bist auf Stufe {rungOf(d.xp).level}.
            </small>
          </p>
        ) : c ? (
          <>
            {talk && last && !has && <p className="person-say old">„{last.done}“</p>}
            <p className="person-say">„{c.ask}“</p>
            <div className="person-goal">
              <b>
                Kapitel {step + 1}: {c.title}
              </b>
              <span>{goalText(c.goal)}</span>
              {has && (
                <span className="gain-bar">
                  <i style={{ transform: `scaleX(${d.jobs[who] / c.goal.n})` }} />
                </span>
              )}
              <span className="person-pay">
                {has && (
                  <strong>
                    {de(d.jobs[who])} von {de(c.goal.n)}
                  </strong>
                )}
                +{CHAPTER_XP[step]} Erfahrung · <TokenIcon size={16} /> {CHAPTER_TOKENS[step]}
              </span>
            </div>
            <div className="row-actions">
              {has ? (
                <Button onClick={() => f.drop(who)} testId="job-drop" title="Der Stand geht dabei verloren">
                  Auftrag zurückgeben
                </Button>
              ) : (
                <Button kind="primary" disabled={full} onClick={() => f.take(who)} testId="job-take">
                  Auftrag annehmen
                </Button>
              )}
              {full && <span className="muted">Du hast schon {JOB_MAX} Aufträge. Erledige einen oder gib einen zurück.</span>}
            </div>
          </>
        ) : (
          <>
            <p className="person-say">„{last.done}“</p>
            <p className="muted">
              Ganze Geschichte erzählt. Du trägst dafür den Titel „{p.title}“, wenn du willst.
            </p>
          </>
        )}
        {!talk && (
          <>
            <div className="person-prize">
              <ItemPic id={p.paint} />
              <span>
                <b>{paint?.name}</b>
                Lackierung, Karte und Titel „{p.title}“ nach dem vierten Kapitel
              </span>
            </div>
            {step > 0 && (
              <details className="person-past">
                <summary>Was bisher war</summary>
                {p.chapters.slice(0, step).map((x) => (
                  <div key={x.title}>
                    <b>{x.title}</b>
                    <p>„{x.done}“</p>
                  </div>
                ))}
              </details>
            )}
            <small className="person-civil">In der Akte: {p.civil}</small>
          </>
        )}
      </div>
    </div>
  );
}
