/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL del servidor para el APK, p. ej. https://tesoro.ejemplo.com (sin /api). */
  readonly VITE_API_URL?: string;
}
