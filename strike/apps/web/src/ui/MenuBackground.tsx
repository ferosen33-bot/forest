/** Rein CSS-basierter, animierter Hintergrund (keine Fremd-Assets, kaum GPU-Last im Menü). */
export function MenuBackground() {
  return (
    <div className="menu-bg" aria-hidden>
      <div className="menu-bg-sky" />
      <div className="menu-bg-sun" />
      <div className="menu-bg-skyline far" />
      <div className="menu-bg-skyline near" />
      <div className="menu-bg-grid" />
      <div className="menu-bg-scan" />
      <div className="menu-bg-vignette" />
    </div>
  );
}
