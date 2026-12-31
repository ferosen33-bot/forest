import './desktop'; // zuerst: legt den Spielstand aus der Steam-Cloud bereit
import { createRoot } from 'react-dom/client';
import { watchErrors } from './errors';
import { settings } from './settings';
import { account } from './ui/account';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/CrashScreen';
import '@fontsource/chakra-petch/latin-500.css';
import '@fontsource/chakra-petch/latin-600.css';
import '@fontsource/chakra-petch/latin-700.css';
import '@fontsource/covered-by-your-grace/latin-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/londrina-solid/latin-400.css';
import '@fontsource/inter/latin-700.css';
import './styles.css';
import './theme.css';
import './ui/hub/hub.css';
import './ui/vault/vault.css';
import './world.css';

// Der Leistungstest wertet aus, was geladen wurde; Browser merken sich sonst nur 250 Dateien
performance.setResourceTimingBufferSize?.(2000);

watchErrors(() => [account.get().me?.user.name, settings.get().playerName]);

// Bewusst ohne StrictMode: Das Spiel hält eine einzige Netzwerkverbindung und WebGL-Kontext pro Match;
// doppelte Effekt-Ausführung im Entwicklungsmodus würde Nachrichten auf einen verworfenen Handler leiten.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
