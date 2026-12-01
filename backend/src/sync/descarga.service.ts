import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  clienteLocal,
  clientesDeLotes,
  compraLocal,
  cotizacionLocal,
  fundicionLocal,
  incluirCompra,
  incluirFundicion,
  incluirLote,
  incluirVenta,
  loteLocal,
  NodoLote,
  ventaLocal,
} from './descarga';

/**
 * Margen hacia atrás al pedir cambios. Una transacción que empezó antes del
 * corte puede confirmarse después con una fecha anterior: sin este margen,
 * ese registro no bajaría nunca. Repetir registros no hace daño, porque la
 * PWA los guarda por id.
 */
const MARGEN_MS = 5 * 60_000;

interface LoteConCompra {
  id: string;
  origen: string;
  fundicionOrigenId: string | null;
  fundicionDestinoId: string | null;
  compra: { cliente: { nombre: string } } | null;
}

/**
 * Lo que la PWA necesita para mostrar en cualquier dispositivo lo que se
 * registró en otro. Los datos son del negocio, no de cada usuario: todos
 * los usuarios ven todo (el inventario de lotes es uno solo).
 */
@Injectable()
export class DescargaService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Registros creados o modificados después de `desde`. Sin `desde`, todo
   * (primer ingreso en un dispositivo). `hasta` es el cursor que la PWA debe
   * enviar la próxima vez: es la hora del servidor, así no importa si el
   * reloj del dispositivo está mal.
   */
  async cambios(desde: Date | null) {
    const hasta = new Date();
    const corte = desde ? new Date(desde.getTime() - MARGEN_MS) : null;
    const modificados = corte ? { updatedAt: { gt: corte } } : {};
    // Cotizaciones y fundiciones no se modifican después de creadas.
    const creados = corte ? { createdAt: { gt: corte } } : {};

    const [clientes, cotizaciones, compras, lotes, fundiciones, ventas] = await this.prisma.$transaction([
      this.prisma.cliente.findMany({ where: modificados }),
      this.prisma.cotizacion.findMany({ where: creados }),
      this.prisma.compra.findMany({ where: modificados, include: incluirCompra }),
      this.prisma.lote.findMany({ where: modificados, include: incluirLote }),
      this.prisma.fundicion.findMany({ where: creados, include: incluirFundicion }),
      this.prisma.venta.findMany({ where: modificados, include: incluirVenta }),
    ]);

    const clientesPorLote = clientesDeLotes(await this.nodosParaTrazar(lotes));

    return {
      hasta: hasta.toISOString(),
      clientes: clientes.map(clienteLocal),
      cotizaciones: cotizaciones.map(cotizacionLocal),
      compras: compras.map(compraLocal),
      lotes: lotes.map((l) => loteLocal(l, clientesPorLote.get(l.id) ?? [])),
      fundiciones: fundiciones.map(fundicionLocal),
      ventas: ventas.map(ventaLocal),
    };
  }

  /**
   * Para saber los clientes de un lote de fundición hay que recorrer los
   * lotes que se fundieron, que pueden no estar entre los cambios. Solo en
   * ese caso se lee el inventario completo (una fila corta por lote).
   */
  private async nodosParaTrazar(lotes: LoteConCompra[]): Promise<NodoLote[]> {
    const todos = lotes.some((l) => l.origen === 'FUNDICION')
      ? await this.prisma.lote.findMany({
          select: {
            id: true,
            origen: true,
            fundicionOrigenId: true,
            fundicionDestinoId: true,
            compra: { select: { cliente: { select: { nombre: true } } } },
          },
        })
      : lotes;
    return todos.map((l) => ({
      id: l.id,
      cliente: l.compra?.cliente.nombre ?? null,
      fundicionOrigenId: l.fundicionOrigenId,
      fundicionDestinoId: l.fundicionDestinoId,
    }));
  }
}
