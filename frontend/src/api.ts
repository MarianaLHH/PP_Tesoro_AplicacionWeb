/**
 * Dirección de la API.
 *
 * En la web la PWA y la API comparten dominio, así que basta con `/api/...`.
 * En el APK (Capacitor) la interfaz vive dentro del teléfono y la API está en
 * otro dominio: se define al compilar con `VITE_API_URL` (ver `.env.android`).
 */
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/+$/, '');

/** `rutaApi('/sync')` → `https://servidor/api/sync` (o `/api/sync` en la web). */
export function rutaApi(ruta: string): string {
  return `${BASE}/api${ruta}`;
}
