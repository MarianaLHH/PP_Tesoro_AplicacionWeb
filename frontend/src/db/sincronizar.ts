import { rutaApi } from '../api';
import {
  db,
  type Cliente,
  type Compra,
  type Cotizacion,
  type Fundicion,
  type Lote,
  type Outbox,
  type Venta,
} from './db';
import {
  dispositivoId,
  marcarSesionVencida,
  mensajeDeError,
  obtenerSesion,
  type Sesion,
} from '../sesion';

/**
 * Sincronización en dos sentidos con el servidor.
 *
 * SUBIDA (`POST /api/sync`): vacía la cola de salida en orden y por tramos.
 * - Sin red, sin sesión o con la sesión vencida no hace nada: la cola espera.
 * - Una operación rechazada (dato inválido) queda marcada con su mensaje y
 *   se salta: no bloquea al resto. Lo que dependa de ella también será
 *   rechazado por el servidor, con su propio mensaje.
 * - Un fallo del servidor o de red se reintenta en la siguiente vuelta.
 *
 * BAJADA (`GET /api/sync/cambios`): trae lo que se registró en otros
 * dispositivos desde la última descarga y lo guarda como sincronizado.
 * Nunca pisa lo que este dispositivo todavía no envió.
 */

const TRAMO = 25;
const CURSOR_DESCARGA = 'cursorDescarga';

type Resultado =
  | { id: string; estado: 'ok'; numero?: number }
  | { id: string; estado: 'rechazada'; mensaje: string };

type SinEstado<T> = Omit<T, 'estadoSync'>;

/** Respuesta de `GET /api/sync/cambios` (ver `backend/src/sync/descarga.ts`). */
interface Cambios {
  hasta: string;
  clientes: SinEstado<Cliente>[];
  cotizaciones: SinEstado<Cotizacion>[];
  compras: SinEstado<Compra>[];
  lotes: SinEstado<Lote>[];
  fundiciones: SinEstado<Fundicion>[];
  ventas: SinEstado<Venta>[];
}

let enCurso: Promise<void> | null = null;

/** Seguro de llamar muchas veces: si ya hay una vuelta en curso, se une a ella. */
export function sincronizar(): Promise<void> {
  if (!enCurso) enCurso = ejecutar().finally(() => (enCurso = null));
  return enCurso;
}

/**
 * Vuelve a poner en la cola las operaciones rechazadas. Sirve cuando el
 * rechazo dependía de otra cosa que ya se resolvió (p. ej. una compra cuyo
 * cliente no había llegado al servidor).
 */
export async function reintentarRechazadas(): Promise<void> {
  await db.outbox.filter((o) => !!o.rechazada).modify({ rechazada: false });
  await sincronizar();
}

/** Primero se sube y después se baja: así la bajada ya trae lo propio confirmado. */
async function ejecutar() {
  await subir();
  await bajar();
}

/** Sesión con la que se puede hablar con el servidor, o `null` si hay que esperar. */
function sesionUtil(): Sesion | null {
  const sesion = obtenerSesion();
  if (!sesion || sesion.vencida || !navigator.onLine) return null;
  return sesion;
}

async function subir() {
  for (;;) {
    const sesion = sesionUtil();
    if (!sesion) return;

    const tramo = await db.outbox
      .orderBy('creadoEn')
      .filter((op) => !op.rechazada)
      .limit(TRAMO)
      .toArray();
    if (tramo.length === 0) return;

    const operaciones = await Promise.all(
      tramo.map(async (op) => ({
        id: op.id,
        entidad: op.entidad,
        entidadId: op.entidadId,
        accion: op.accion,
        payload: await datosActuales(op),
        autorToken: op.autorToken,
      })),
    );

    let resp: Response;
    try {
      resp = await fetch(rutaApi('/sync'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sesion.token}`,
        },
        body: JSON.stringify({ dispositivoId: dispositivoId(), operaciones }),
      });
    } catch {
      return; // sin red: se reintenta en la siguiente vuelta
    }

    if (resp.status === 401) {
      marcarSesionVencida();
      return;
    }
    if (!resp.ok) {
      await anotarFallo(tramo[0], await mensajeDeError(resp), false);
      return;
    }

    // El servidor se detiene en la primera rechazada; lo que quedó sin
    // procesar va en el tramo siguiente, ya sin la rechazada.
    const { resultados } = (await resp.json()) as { resultados: Resultado[] };
    if (resultados.length === 0) return; // no debería pasar: evita girar en vacío
    for (const r of resultados) {
      const op = tramo.find((o) => o.id === r.id);
      if (!op) continue;
      if (r.estado === 'ok') await confirmar(op, r.numero);
      else await anotarFallo(op, r.mensaje, true);
    }
  }
}

async function bajar() {
  const sesion = sesionUtil();
  if (!sesion) return;

  const cursor = (await db.meta.get(CURSOR_DESCARGA))?.valor;
  const consulta = cursor ? `?desde=${encodeURIComponent(cursor)}` : '';

  let resp: Response;
  try {
    resp = await fetch(rutaApi(`/sync/cambios${consulta}`), {
      headers: { Authorization: `Bearer ${sesion.token}` },
      cache: 'no-store',
    });
  } catch {
    return; // sin red: se intenta en la siguiente vuelta
  }
  if (resp.status === 401) {
    marcarSesionVencida();
    return;
  }
  if (!resp.ok) return;

  await guardarCambios((await resp.json()) as Cambios);
}

/**
 * Guarda lo descargado y el cursor en una sola transacción: si algo falla,
 * la próxima vuelta pide lo mismo otra vez.
 */
async function guardarCambios(c: Cambios) {
  await db.transaction('rw', [...TABLAS, db.meta], async () => {
    const propios = await conCambiosSinEnviar();
    const listos = <T extends { id: string }>(filas: T[]) =>
      filas
        .filter((f) => !propios.has(f.id))
        .map((f) => ({ ...f, estadoSync: 'sincronizado' as const }));

    await db.clientes.bulkPut(listos(c.clientes));
    await db.cotizaciones.bulkPut(listos(c.cotizaciones));
    await db.compras.bulkPut(listos(c.compras));
    await db.lotes.bulkPut(listos(c.lotes));
    await db.fundiciones.bulkPut(listos(c.fundiciones));
    await db.ventas.bulkPut(listos(c.ventas));
    await db.meta.put({ clave: CURSOR_DESCARGA, valor: c.hasta });
  });
}

/**
 * Ids que este dispositivo modificó y todavía no envió (o le rechazaron).
 * Lo que diga el servidor sobre ellos está desactualizado: incluye los lotes
 * que una fundición o una venta en cola ya marcó como consumidos.
 */
async function conCambiosSinEnviar(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const op of await db.outbox.toArray()) {
    ids.add(op.entidadId);
    switch (op.entidad) {
      case 'compra':
        for (const id of await db.lotes.where('origenId').equals(op.entidadId).primaryKeys()) {
          ids.add(id);
        }
        break;
      case 'fundicion': {
        const f = await db.fundiciones.get(op.entidadId);
        if (!f) break;
        f.loteIds.forEach((id) => ids.add(id));
        ids.add(f.loteResultanteId);
        break;
      }
      case 'venta': {
        const v = await db.ventas.get(op.entidadId);
        v?.items.forEach((i) => i.loteId && ids.add(i.loteId));
        break;
      }
    }
  }
  return ids;
}

/**
 * Lo que se envía es el registro tal como está HOY en la base local, no la
 * copia guardada al encolar: así las operaciones encoladas antes de una
 * migración de Dexie (p. ej. ventas previas a los lotes) viajan con la forma
 * actual. Si el registro ya no existe, se usa la copia.
 */
async function datosActuales(op: Outbox): Promise<unknown> {
  switch (op.entidad) {
    case 'cliente':
      return (await db.clientes.get(op.entidadId)) ?? op.payload;
    case 'cotizacion':
      return (await db.cotizaciones.get(op.entidadId)) ?? op.payload;
    case 'venta':
      return (await db.ventas.get(op.entidadId)) ?? op.payload;
    case 'compra': {
      const compra = await db.compras.get(op.entidadId);
      if (!compra) return op.payload;
      const lote = await db.lotes.where('origenId').equals(compra.id).first();
      return { ...compra, lote };
    }
    case 'fundicion': {
      const fundicion = await db.fundiciones.get(op.entidadId);
      if (!fundicion) return op.payload;
      const loteResultante = await db.lotes.get(fundicion.loteResultanteId);
      return { ...fundicion, loteResultante };
    }
  }
}

const TABLAS = [db.outbox, db.clientes, db.cotizaciones, db.compras, db.fundiciones, db.ventas, db.lotes];

/** El servidor la aplicó: sale de la cola y el registro queda sincronizado. */
async function confirmar(op: Outbox, numero?: number) {
  const listo = { estadoSync: 'sincronizado' as const };
  await db.transaction('rw', TABLAS, async () => {
    await db.outbox.delete(op.id);
    switch (op.entidad) {
      case 'cliente':
        await db.clientes.update(op.entidadId, listo);
        break;
      case 'cotizacion':
        await db.cotizaciones.update(op.entidadId, listo);
        break;
      case 'compra':
        await db.compras.update(op.entidadId, { ...listo, numero: numero ?? null });
        await db.lotes.where('origenId').equals(op.entidadId).modify(listo);
        break;
      case 'fundicion':
        await db.fundiciones.update(op.entidadId, listo);
        await db.lotes.where('origenId').equals(op.entidadId).modify(listo);
        break;
      case 'venta':
        await db.ventas.update(op.entidadId, { ...listo, numero: numero ?? null });
        break;
    }
  });
}

/**
 * Deja constancia del fallo en la cola. Si fue un rechazo del dato, el
 * registro se marca con error para que se vea en las listas.
 */
async function anotarFallo(op: Outbox, mensaje: string, rechazada: boolean) {
  await db.transaction('rw', TABLAS, async () => {
    await db.outbox.update(op.id, {
      intentos: op.intentos + 1,
      ultimoError: mensaje,
      rechazada,
    });
    if (!rechazada) return;
    const error = { estadoSync: 'error' as const };
    switch (op.entidad) {
      case 'cliente':
        await db.clientes.update(op.entidadId, error);
        break;
      case 'cotizacion':
        await db.cotizaciones.update(op.entidadId, error);
        break;
      case 'compra':
        await db.compras.update(op.entidadId, error);
        break;
      case 'fundicion':
        await db.fundiciones.update(op.entidadId, error);
        break;
      case 'venta':
        await db.ventas.update(op.entidadId, error);
        break;
    }
  });
}
