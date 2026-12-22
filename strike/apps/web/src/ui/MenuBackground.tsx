import street from '../assets/menu/street.jpg';

/** Hintergrund: eigene Aufnahme der Map Neon (im Spiel erzeugt, Tiefenunschärfe nachträglich); auf Unterseiten abgedunkelt */
export function MenuBackground({ home }: { home: boolean }) {
  return (
    <div className={`menu-bg ${home ? 'home' : ''}`} aria-hidden>
      <img className="menu-bg-pic" src={street} alt="" />
      <div className="menu-bg-vignette" />
    </div>
  );
}
