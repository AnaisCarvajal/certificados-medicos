import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { AdminGuard } from '../comun/admin.guard';
import { ZodValidationPipe } from '../comun/zod-validation.pipe';
import {
  type Asignatura,
  type AsignaturaCatalogo,
  AsignaturaCatalogoSchema,
  type AsignaturaEdicion,
  AsignaturaEdicionSchema,
} from '../contrato';
import { AsignaturasService } from './asignaturas.service';

@Controller('asignaturas')
export class AsignaturasController {
  constructor(private readonly asignaturas: AsignaturasService) {}

  /** GET /api/asignaturas → Asignatura[] (cumple `ListaAsignaturasSchema`, sin correos). */
  @Get()
  listar(): Promise<Asignatura[]> {
    return this.asignaturas.listarPublicas();
  }
}

/** Catálogo de asignaturas para el panel (/admin). Requiere `x-admin-token`. */
@Controller('admin/asignaturas')
@UseGuards(AdminGuard)
export class AdminAsignaturasController {
  constructor(private readonly asignaturas: AsignaturasService) {}

  /** GET /api/admin/asignaturas → con el correo del coordinador/a. */
  @Get()
  listar(): Promise<AsignaturaCatalogo[]> {
    return this.asignaturas.listarCatalogo();
  }

  /** POST /api/admin/asignaturas  { nrc, nombre, carrera, coordinador, coordinadorEmail } (409 si el NRC existe) */
  @Post()
  crear(
    @Body(new ZodValidationPipe(AsignaturaCatalogoSchema))
    asignatura: AsignaturaCatalogo,
  ): Promise<AsignaturaCatalogo> {
    return this.asignaturas.crear(asignatura);
  }

  /** PUT /api/admin/asignaturas/:nrc  { nombre, carrera, coordinador, coordinadorEmail } */
  @Put(':nrc')
  actualizar(
    @Param('nrc') nrc: string,
    @Body(new ZodValidationPipe(AsignaturaEdicionSchema))
    cambios: AsignaturaEdicion,
  ): Promise<AsignaturaCatalogo> {
    return this.asignaturas.actualizar(nrc, cambios);
  }

  /** DELETE /api/admin/asignaturas/:nrc */
  @Delete(':nrc')
  @HttpCode(204)
  eliminar(@Param('nrc') nrc: string): Promise<void> {
    return this.asignaturas.eliminar(nrc);
  }
}
