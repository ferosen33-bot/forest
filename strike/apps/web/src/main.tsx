import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';

// Bewusst ohne StrictMode: Das Spiel hält eine einzige Netzwerkverbindung und WebGL-Kontext pro Match;
// doppelte Effekt-Ausführung im Entwicklungsmodus würde Nachrichten auf einen verworfenen Handler leiten.
createRoot(document.getElementById('root')!).render(<App />);
