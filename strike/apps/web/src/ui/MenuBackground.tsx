import harbor from '../assets/menu/bay.jpg';
import street from '../assets/menu/street.jpg';

/** Hintergrund: eigene Aufnahme der Basis (`bay`) bzw. der Map Neon (im Spiel erzeugt, Tiefenunschärfe nachträglich); auf Unterseiten abgedunkelt */
export function MenuBackground({ home, bay = false }: { home: boolean; bay?: boolean }) {
  return (
    <div className={`menu-bg ${home ? 'home' : ''}`} aria-hidden>
      <img className="menu-bg-pic" src={bay ? harbor : street} alt="" />
      <div className="menu-bg-vignette" />
    </div>
  );
}
