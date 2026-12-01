import { BadRequestException, Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { UsuarioActual, UsuarioSesion } from '../auth/sesion';
import { DescargaService } from './descarga.service';
import { SyncDto } from './sync.dto';
import { SyncService } from './sync.service';

@Controller('sync')
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly descarga: DescargaService,
  ) {}

  /**
   * Subida: recibe un tramo de la cola de salida. Responde un resultado por
   * operación aplicada, en orden; si una se rechaza, las siguientes no se
   * procesan y quedan fuera de la respuesta.
   */
  @Post()
  @HttpCode(200)
  async sincronizar(@Body() dto: SyncDto, @UsuarioActual() usuario: UsuarioSesion) {
    const resultados = await this.sync.procesar(dto.operaciones, usuario, dto.dispositivoId);
    return { resultados };
  }

  /**
   * Bajada: lo creado o modificado en el servidor desde `desde` (el `hasta`
   * de la respuesta anterior). Sin `desde`, devuelve todo.
   */
  @Get('cambios')
  cambios(@Query('desde') desde?: string) {
    if (!desde) return this.descarga.cambios(null);
    const fecha = new Date(desde);
    if (Number.isNaN(fecha.getTime())) {
      throw new BadRequestException('El parámetro "desde" no es una fecha válida.');
    }
    return this.descarga.cambios(fecha);
  }
}
