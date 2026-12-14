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
  type AsignaturaAdmin,
  type AsignaturaEdicion,
  AsignaturaEdicionSchema,
  type AsignaturaEntrada,
  AsignaturaEntradaSchema,
  type Carrera,
  type CoordinadorAdmin,
  type CoordinadorEntrada,
  CoordinadorEntradaSchema,
} from '../contrato';
import { AsignaturasService } from './asignaturas.service';

@Controller()
export class AsignaturasController {
  constructor(private readonly catalogo: AsignaturasService) {}

  /** GET /api/carreras → Carrera[] (el formulario y el panel). */
  @Get('carreras')
  carreras(): Promise<Carrera[]> {
    return this.catalogo.listarCarreras();
  }

  /** GET /api/asignaturas → Asignatura[] (cumple `ListaAsignaturasSchema`, sin correos). */
  @Get('asignaturas')
  listar(): Promise<Asignatura[]> {
    return this.catalogo.listarPublicas();
  }
}

/** Asignaturas para el panel (/admin). Requiere `x-admin-token`. */
@Controller('admin/asignaturas')
@UseGuards(AdminGuard)
export class AdminAsignaturasController {
  constructor(private readonly catalogo: AsignaturasService) {}

  /** GET /api/admin/asignaturas → con su coordinador/a (id, nombre y correo). */
  @Get()
  listar(): Promise<AsignaturaAdmin[]> {
    return this.catalogo.listarAsignaturasAdmin();
  }

  /** POST /api/admin/asignaturas  { codigo, nombre, carrera, coordinadorId } (409 si el código existe) */
  @Post()
  crear(
    @Body(new ZodValidationPipe(AsignaturaEntradaSchema)) entrada: AsignaturaEntrada,
  ): Promise<AsignaturaAdmin> {
    return this.catalogo.crearAsignatura(entrada);
  }

  /** PUT /api/admin/asignaturas/:codigo  { nombre, carrera, coordinadorId } */
  @Put(':codigo')
  actualizar(
    @Param('codigo') codigo: string,
    @Body(new ZodValidationPipe(AsignaturaEdicionSchema)) cambios: AsignaturaEdicion,
  ): Promise<AsignaturaAdmin> {
    return this.catalogo.actualizarAsignatura(codigo, cambios);
  }

  /** DELETE /api/admin/asignaturas/:codigo */
  @Delete(':codigo')
  @HttpCode(204)
  eliminar(@Param('codigo') codigo: string): Promise<void> {
    return this.catalogo.eliminarAsignatura(codigo);
  }
}

/** Coordinadores/as para el panel (/admin). Requiere `x-admin-token`. */
@Controller('admin/coordinadores')
@UseGuards(AdminGuard)
export class AdminCoordinadoresController {
  constructor(private readonly catalogo: AsignaturasService) {}

  /** GET /api/admin/coordinadores → con cuántas asignaturas tiene cada uno/a. */
  @Get()
  listar(): Promise<CoordinadorAdmin[]> {
    return this.catalogo.listarCoordinadores();
  }

  /** POST /api/admin/coordinadores  { nombre, correo } (409 si el correo ya existe) */
  @Post()
  crear(
    @Body(new ZodValidationPipe(CoordinadorEntradaSchema)) entrada: CoordinadorEntrada,
  ): Promise<CoordinadorAdmin> {
    return this.catalogo.crearCoordinador(entrada);
  }

  /** PUT /api/admin/coordinadores/:id  { nombre, correo } — cambia el correo para todas sus asignaturas. */
  @Put(':id')
  actualizar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(CoordinadorEntradaSchema)) entrada: CoordinadorEntrada,
  ): Promise<CoordinadorAdmin> {
    return this.catalogo.actualizarCoordinador(id, entrada);
  }

  /** DELETE /api/admin/coordinadores/:id (409 si todavía coordina asignaturas) */
  @Delete(':id')
  @HttpCode(204)
  eliminar(@Param('id') id: string): Promise<void> {
    return this.catalogo.eliminarCoordinador(id);
  }
}
