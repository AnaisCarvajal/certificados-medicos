import { Controller, Get } from '@nestjs/common';
import { type Asignatura } from '../contrato';
import { AsignaturasService } from './asignaturas.service';

@Controller('asignaturas')
export class AsignaturasController {
  constructor(private readonly asignaturas: AsignaturasService) {}

  /** GET /api/asignaturas → Asignatura[] (cumple `ListaAsignaturasSchema`). */
  @Get()
  listar(): Promise<Asignatura[]> {
    return this.asignaturas.listarPublicas();
  }
}
