import { Prisma } from '@prisma/client';

/**
 * Conversión de los registros del servidor a la forma en que la PWA los
 * guarda en IndexedDB (ver `frontend/src/db/db.ts`).
 *
 * - Importes y pesos viajan como STRING, igual que en la PWA.
 * - Las fechas de operación (`@db.Date`) viajan como `YYYY-MM-DD`.
 * - `estadoSync` no viaja: la PWA marca como sincronizado todo lo que baja.
 */

export const incluirCompra = {
  cliente: { select: { nombre: true } },
  items: true,
} satisfies Prisma.CompraInclude;

export const incluirLote = {
  compra: { select: { cliente: { select: { nombre: true } } } },
  ventaItem: { select: { ventaId: true } },
} satisfies Prisma.LoteInclude;

export const incluirFundicion = {
  lotesFundidos: { select: { id: true } },
  loteResultante: { select: { id: true } },
} satisfies Prisma.FundicionInclude;

export const incluirVenta = { items: true } satisfies Prisma.VentaInclude;

type CompraServidor = Prisma.CompraGetPayload<{ include: typeof incluirCompra }>;
type LoteServidor = Prisma.LoteGetPayload<{ include: typeof incluirLote }>;
type FundicionServidor = Prisma.FundicionGetPayload<{ include: typeof incluirFundicion }>;
type VentaServidor = Prisma.VentaGetPayload<{ include: typeof incluirVenta }>;

const dia = (d: Date) => d.toISOString().slice(0, 10);
const texto = (d: Prisma.Decimal) => d.toString();
const textoONulo = (d: Prisma.Decimal | null) => (d === null ? null : d.toString());
const opcional = <T>(v: T | null): T | undefined => (v === null ? undefined : v);

export function clienteLocal(c: Prisma.ClienteGetPayload<object>) {
  return {
    id: c.id,
    nombre: c.nombre,
    ci: opcional(c.ci),
    telefono: opcional(c.telefono),
    direccion: opcional(c.direccion),
    notas: opcional(c.notas),
    activo: c.activo,
    actualizadoEn: c.updatedAt.toISOString(),
  };
}

export function cotizacionLocal(c: Prisma.CotizacionGetPayload<object>) {
  return {
    id: c.id,
    fecha: c.fecha.toISOString(),
    onzaCierreUsd: texto(c.onzaCierreUsd),
    tipoCambio: texto(c.tipoCambio),
    actualizadoEn: c.createdAt.toISOString(),
  };
}

export function compraLocal(c: CompraServidor) {
  return {
    id: c.id,
    numero: c.numero,
    numeroLocal: c.numeroLocal ?? '',
    fecha: dia(c.fecha),
    clienteId: c.clienteId,
    clienteNombre: c.cliente.nombre,
    onzaCierreUsd: texto(c.onzaCierreUsd),
    tipoCambio: texto(c.tipoCambio),
    totalBs: texto(c.totalBs),
    estado: c.estado,
    observacion: opcional(c.observacion),
    items: c.items.map((i) => ({
      id: i.id,
      pesoAntesFundirG: textoONulo(i.pesoAntesFundirG),
      pesoDespuesFundirG: texto(i.pesoDespuesFundirG),
      mermaG: textoONulo(i.mermaG),
      ley: texto(i.ley),
      bsPorGramo: texto(i.bsPorGramo),
      totalBs: texto(i.totalBs),
      pesoFinoG: texto(i.pesoFinoG),
      observacion: opcional(i.observacion),
    })),
    actualizadoEn: c.updatedAt.toISOString(),
  };
}

export function loteLocal(l: LoteServidor, clientes: string[]) {
  return {
    id: l.id,
    codigo: l.codigo,
    origen: l.origen,
    origenId: (l.compraId ?? l.fundicionOrigenId)!,
    fecha: dia(l.fecha),
    clientes,
    pesoBrutoG: texto(l.pesoBrutoG),
    pesoFinoG: texto(l.pesoFinoG),
    leyEstimada: texto(l.leyEstimada),
    costoBs: texto(l.costoBs),
    estado: l.estado,
    destinoId: opcional(l.fundicionDestinoId ?? l.ventaItem?.ventaId ?? null),
    actualizadoEn: l.updatedAt.toISOString(),
  };
}

export function fundicionLocal(f: FundicionServidor) {
  return {
    id: f.id,
    fecha: dia(f.fecha),
    loteIds: f.lotesFundidos.map((l) => l.id),
    loteResultanteId: f.loteResultante?.id ?? '',
    pesoBrutoOrigenG: texto(f.pesoBrutoOrigenG),
    pesoResultanteG: texto(f.pesoResultanteG),
    mermaG: texto(f.mermaG),
    pesoFinoG: texto(f.pesoFinoG),
    leyEstimada: texto(f.leyEstimada),
    costoBs: texto(f.costoBs),
    observacion: opcional(f.observacion),
    actualizadoEn: f.createdAt.toISOString(),
  };
}

export function ventaLocal(v: VentaServidor) {
  return {
    id: v.id,
    numero: v.numero,
    numeroLocal: v.numeroLocal ?? '',
    fecha: dia(v.fecha),
    destino: v.destino,
    onzaCierreUsd: texto(v.onzaCierreUsd),
    tipoCambio: texto(v.tipoCambio),
    items: v.items.map((i) => ({
      loteId: i.loteId,
      loteCodigo: i.loteCodigo,
      pesoG: texto(i.pesoG),
      ley: texto(i.ley),
      pesoFinoG: texto(i.pesoFinoG),
      pesoFinoEstimadoG: texto(i.pesoFinoEstimadoG),
      bsPorGramo: opcional(textoONulo(i.bsPorGramo)),
      precioGramoUsd: texto(i.precioGramoUsd),
      totalUsd: texto(i.totalUsd),
      totalBs: texto(i.totalBs),
      costoBs: textoONulo(i.costoBs),
    })),
    totalUsd: texto(v.totalUsd),
    totalBs: texto(v.totalBs),
    costoBs: textoONulo(v.costoBs),
    gananciaBs: textoONulo(v.gananciaBs),
    estado: v.estado,
    observacion: opcional(v.observacion),
    actualizadoEn: v.updatedAt.toISOString(),
  };
}

/** Lo mínimo de un lote para seguir el material hasta sus clientes. */
export interface NodoLote {
  id: string;
  /** Cliente de la compra que lo originó; `null` si viene de una fundición. */
  cliente: string | null;
  fundicionOrigenId: string | null;
  fundicionDestinoId: string | null;
}

/**
 * Clientes de los que proviene el material de cada lote. Un lote de compra
 * tiene el cliente de esa compra; uno de fundición, la unión de los clientes
 * de los lotes que se fundieron para producirlo (que pueden venir a su vez de
 * otras fundiciones). La PWA guarda esta lista en el lote para trazabilidad.
 */
export function clientesDeLotes(nodos: NodoLote[]): Map<string, string[]> {
  const fundidosEn = new Map<string, NodoLote[]>();
  for (const n of nodos) {
    if (!n.fundicionDestinoId) continue;
    const lista = fundidosEn.get(n.fundicionDestinoId) ?? [];
    lista.push(n);
    fundidosEn.set(n.fundicionDestinoId, lista);
  }

  const memo = new Map<string, string[]>();
  const resolver = (n: NodoLote, visitados: Set<string>): string[] => {
    const guardado = memo.get(n.id);
    if (guardado) return guardado;
    if (n.cliente !== null) return [n.cliente];
    if (!n.fundicionOrigenId || visitados.has(n.id)) return [];
    visitados.add(n.id);
    const origen = fundidosEn.get(n.fundicionOrigenId) ?? [];
    const clientes = [...new Set(origen.flatMap((o) => resolver(o, visitados)))];
    memo.set(n.id, clientes);
    return clientes;
  };

  return new Map(nodos.map((n) => [n.id, resolver(n, new Set())]));
}
