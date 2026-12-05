import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative Pfade: Der Build läuft so auch aus einem Unterordner oder in der Capacitor-App.
  base: './',
  // host: true → im WLAN vom Handy aus erreichbar (http://<PC-IP>:5174)
  server: { host: true, port: 5174 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'three', test: /node_modules[\\/]three/ }],
        },
      },
    },
  },
  test: { environment: 'node' },
});
