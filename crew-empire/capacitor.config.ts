// Capacitor verpackt den Web-Build (dist/) als echte Android-/iOS-App.
// Einmalig: npx cap add android   (bzw. ios auf einem Mac)
// Danach:   npm run android
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.crewempire.game',
  appName: 'Crew Empire',
  webDir: 'dist',
  android: { backgroundColor: '#05060a' },
  ios: { backgroundColor: '#05060a', contentInset: 'never' },
};

export default config;
