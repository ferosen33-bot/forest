import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './styles.css';
import './theme.css';

// Der Leistungstest wertet aus, was geladen wurde; Browser merken sich sonst nur 250 Dateien
performance.setResourceTimingBufferSize?.(2000);

// Bewusst ohne StrictMode: Das Spiel hält eine einzige Netzwerkverbindung und WebGL-Kontext pro Match;
// doppelte Effekt-Ausführung im Entwicklungsmodus würde Nachrichten auf einen verworfenen Handler leiten.
createRoot(document.getElementById('root')!).render(<App />);
