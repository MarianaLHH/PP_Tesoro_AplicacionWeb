import { Prisma } from '@prisma/client';
import { clienteLocal, clientesDeLotes, compraLocal, loteLocal, NodoLote, ventaLocal } from './descarga';

const D = (v: string) => new Prisma.Decimal(v);
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AHORA = new Date('2026-11-30T17:50:26.000Z');

describe('clientesDeLotes', () => {
  const nodo = (id: number, cliente: string | null, origen?: number, destino?: number): NodoLote => ({
    id: ID(id),
    cliente,
    fundicionOrigenId: origen ? ID(origen) : null,
    fundicionDestinoId: destino ? ID(destino) : null,
  });

  it('un lote de compra tiene el cliente de la compra', () => {
    expect(clientesDeLotes([nodo(1, 'Ana')]).get(ID(1))).toEqual(['Ana']);
  });

  it('un lote fundido reúne a los clientes de los lotes de origen, sin repetir', () => {
    const r = clientesDeLotes([
      nodo(1, 'Ana', undefined, 100),
      nodo(2, 'Luis', undefined, 100),
      nodo(3, 'Ana', undefined, 100),
      nodo(4, null, 100),
    ]);
    expect(r.get(ID(4))).toEqual(['Ana', 'Luis']);
  });

  it('sigue fundiciones encadenadas', () => {
    const r = clientesDeLotes([
      nodo(1, 'Ana', undefined, 100),
      nodo(2, null, 100, 200), // producido por la 100 y fundido en la 200
      nodo(3, 'Juan', undefined, 200),
      nodo(4, null, 200),
    ]);
    expect(r.get(ID(4))?.sort()).toEqual(['Ana', 'Juan']);
  });
});

describe('conversión a la forma de la PWA', () => {
  it('cliente: los nulos pasan a ausentes y la fecha a ISO', () => {
    const c = clienteLocal({
      id: ID(1),
      nombre: 'Fabio',
      ci: null,
      telefono: '700',
      direccion: null,
      notas: null,
      activo: true,
      createdAt: AHORA,
      updatedAt: AHORA,
    });
    expect(c).toEqual({
      id: ID(1),
      nombre: 'Fabio',
      ci: undefined,
      telefono: '700',
      direccion: undefined,
      notas: undefined,
      activo: true,
      actualizadoEn: '2026-11-30T17:50:26.000Z',
    });
  });

  it('compra: fecha como día, importes como texto y el nombre del cliente', () => {
    const c = compraLocal({
      id: ID(1),
      numero: 7,
      numeroLocal: 'COM-?2611301350',
      fecha: new Date('2026-11-30T00:00:00.000Z'),
      clienteId: ID(2),
      onzaCierreUsd: D('4867'),
      tipoCambio: D('11.5'),
      totalBs: D('41890.12'),
      estado: 'CONFIRMADA',
      observacion: null,
      cajaSesionId: null,
      usuarioId: ID(9),
      dispositivoId: null,
      createdAt: AHORA,
      updatedAt: AHORA,
      cliente: { nombre: 'Ana' },
      items: [
        {
          id: ID(3),
          compraId: ID(1),
          pesoAntesFundirG: null,
          pesoDespuesFundirG: D('49.2'),
          mermaG: null,
          ley: D('0.87'),
          bsPorGramo: D('851.42'),
          totalBs: D('41890.12'),
          pesoFinoG: D('42.804'),
          observacion: null,
        },
      ],
    });
    expect(c.fecha).toBe('2026-11-30');
    expect(c.clienteNombre).toBe('Ana');
    expect(c.numero).toBe(7);
    expect(c.items[0]).toMatchObject({ pesoDespuesFundirG: '49.2', ley: '0.87', pesoAntesFundirG: null });
  });

  it('lote: origen y destino genéricos, como los usa la PWA', () => {
    const base = {
      codigo: 'L-ABC123',
      fecha: new Date('2026-11-30T00:00:00.000Z'),
      pesoBrutoG: D('49.2'),
      pesoFinoG: D('42.804'),
      leyEstimada: D('0.87'),
      costoBs: D('41890.12'),
      createdAt: AHORA,
      updatedAt: AHORA,
      compra: null,
    };
    const vendido = loteLocal(
      {
        ...base,
        id: ID(1),
        origen: 'COMPRA',
        compraId: ID(2),
        fundicionOrigenId: null,
        fundicionDestinoId: null,
        estado: 'VENDIDO',
        ventaItem: { ventaId: ID(3) },
      },
      ['Ana'],
    );
    expect(vendido).toMatchObject({ origenId: ID(2), destinoId: ID(3), clientes: ['Ana'] });

    const fundido = loteLocal(
      {
        ...base,
        id: ID(4),
        origen: 'FUNDICION',
        compraId: null,
        fundicionOrigenId: ID(5),
        fundicionDestinoId: ID(6),
        estado: 'FUNDIDO',
        ventaItem: null,
      },
      [],
    );
    expect(fundido).toMatchObject({ origenId: ID(5), destinoId: ID(6) });
  });

  it('venta: ítems sin lote y sin costo se conservan como nulos', () => {
    const v = ventaLocal({
      id: ID(1),
      numero: null,
      numeroLocal: null,
      fecha: new Date('2026-11-30T00:00:00.000Z'),
      destino: 'Exportadora',
      exportadorId: null,
      onzaCierreUsd: D('4867'),
      tipoCambio: D('11.5'),
      totalUsd: D('100'),
      totalBs: D('1150'),
      costoBs: null,
      gananciaBs: null,
      estado: 'CONFIRMADA',
      observacion: null,
      cajaSesionId: null,
      usuarioId: ID(9),
      dispositivoId: null,
      createdAt: AHORA,
      updatedAt: AHORA,
      items: [
        {
          id: ID(2),
          ventaId: ID(1),
          loteId: null,
          loteCodigo: '—',
          pesoG: D('10'),
          ley: D('0.9'),
          pesoFinoG: D('9'),
          pesoFinoEstimadoG: D('9'),
          bsPorGramo: null,
          precioGramoUsd: D('11.11'),
          totalBs: D('1150'),
          totalUsd: D('100'),
          costoBs: null,
        },
      ],
    });
    expect(v.numeroLocal).toBe('');
    expect(v.items[0]).toMatchObject({ loteId: null, costoBs: null, bsPorGramo: undefined });
  });
});
