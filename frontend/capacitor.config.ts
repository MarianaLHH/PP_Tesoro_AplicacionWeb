import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tesoro.app',
  appName: 'Tesoro',
  webDir: 'dist',
  // La interfaz se sirve como https://localhost dentro del teléfono:
  // el backend debe incluirlo en CORS_ORIGINS.
  android: { backgroundColor: '#12100e' },
};

export default config;
