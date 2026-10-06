import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AdminGuard } from '../comun/admin.guard';
import { MultipartPipe } from '../comun/multipart.pipe';
import { ZodValidationPipe } from '../comun/zod-validation.pipe';
import {
  DOCUMENTO,
  EstadoSchema,
  type Estado,
  type JustificacionDatos,
  JustificacionSchema,
  MAX_BYTES_DOCUMENTO,
  type RegistroJustificacion,
  type ResultadoJustificacion,
  type Revision,
  RevisionSchema,
} from '../contrato';
import {
  type ArchivoSubido,
  JustificacionesService,
} from './justificaciones.service';

/** Ruta pública: la usa el formulario. */
@Controller('justificaciones')
export class JustificacionesController {
  constructor(private readonly justificaciones: JustificacionesService) {}

  /**
   * POST /api/justificaciones (multipart: campos de `JustificacionSchema` + archivo `documento` en PDF).
   * `nrcs` se envía repetido (una vez por asignatura) y las casillas como "true".
   */
  @Post()
  @HttpCode(201)
  @UseInterceptors(
    // +1 byte para que el servicio responda con el mensaje del contrato en vez del error genérico de multer.
    FileInterceptor(DOCUMENTO.campo, {
      limits: { fileSize: MAX_BYTES_DOCUMENTO + 1, files: 1 },
    }),
  )
  crear(
    @Body(
      new MultipartPipe({
        listas: ['nrcs'],
        booleanos: ['declaracionVeraz', 'consentimientoDatos'],
      }),
      new ZodValidationPipe(JustificacionSchema),
    )
    datos: JustificacionDatos,
    @UploadedFile() archivo: ArchivoSubido | undefined,
  ): Promise<ResultadoJustificacion> {
    return this.justificaciones.crear(datos, archivo);
  }
}

/** Rutas para la persona que revisa. Requieren el header `x-admin-token`. */
@Controller('admin/justificaciones')
@UseGuards(AdminGuard)
export class AdminJustificacionesController {
  constructor(private readonly justificaciones: JustificacionesService) {}

  /** GET /api/admin/justificaciones?estado=EN_REVISION */
  @Get()
  listar(
    @Query('estado', new ZodValidationPipe(EstadoSchema.optional()))
    estado: Estado | undefined,
  ): Promise<RegistroJustificacion[]> {
    return this.justificaciones.listar(estado);
  }

  @Get(':id')
  obtener(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<RegistroJustificacion> {
    return this.justificaciones.obtener(id);
  }

  /** PDF original (solo existe mientras está EN_REVISION). */
  @Get(':id/documento')
  async documento(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    const pdf = await this.justificaciones.obtenerDocumento(id);
    return new StreamableFile(pdf, {
      type: DOCUMENTO.mime,
      disposition: `inline; filename="${id}.pdf"`,
    });
  }

  /** PATCH /api/admin/justificaciones/:id/revision  { decision: "APROBADA" | "RECHAZADA", comentario? } */
  @Patch(':id/revision')
  revisar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(RevisionSchema)) revision: Revision,
  ): Promise<RegistroJustificacion> {
    return this.justificaciones.revisar(id, revision);
  }
}
