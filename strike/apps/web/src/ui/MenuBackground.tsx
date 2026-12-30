// klein und unscharf: steckt mit im Programm statt in einer eigenen Datei
import street from '../assets/menu/street.webp?inline';
import { artOf } from './places';

/** Hintergrund: Bild der Basis (`bay`) bzw. eigene Aufnahme der Map Neon (im Spiel erzeugt, Tiefenunschärfe nachträglich); auf Unterseiten abgedunkelt */
export function MenuBackground({ home, bay = false }: { home: boolean; bay?: boolean }) {
  return (
    <div className={`menu-bg ${home ? 'home' : ''}`} aria-hidden>
      <img className="menu-bg-pic" src={bay ? artOf('hub') : street} alt="" />
      <div className="menu-bg-vignette" />
    </div>
  );
}
