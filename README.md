# Justificación de inasistencias con certificado médico (EIC · UCN)

Formulario (Angular) + API (Nest) que recibe certificados médicos, **los revisa automáticamente** y:

- **APROBADA** → se guarda en la BD (sin diagnóstico) y se avisa a la coordinación de la asignatura a las **08:00**.
- **EN_REVISION** → la lectura no fue concluyente (foto borrosa, escaneo malo, documento repetido): una persona lo revisa.
- **RECHAZADA** → al estudiante se le dice qué le falta al certificado (nombre, profesional o fechas).

```
medical_certificate/
├── shared/     ← CONTRATO compartido: schemas Zod, tipos, mensajes, catálogos (carreras, tipos de actividad)
├── backend/    ← API Nest (puerto 3000)
└── frontend/   ← Formulario Angular (puerto 4200)
```

## Un solo contrato para frontend y backend

`shared/src` contiene los schemas [Zod](https://zod.dev) y los tipos que usan **los dos lados**:

| Archivo | Qué define |
| --- | --- |
| `justificacion.schema.ts` | Campos del formulario, validaciones y mensajes de error. El backend hace `JustificacionSchema.parse(body)`; el frontend valida cada campo con `JustificacionSchema.shape.<campo>`. |
| `asignatura.schema.ts` | Forma de las asignaturas (`nrc` de 5 dígitos, `nombre`, `coordinador`) y el texto del desplegable en MAYÚSCULAS. |
| `resultado.schema.ts` | Respuesta al estudiante, registro guardado en la BD, body de la revisión manual. |
| `rut.ts` | Validar, normalizar (`12345678-5`, como se guarda) y formatear (`12.345.678-5`, como se muestra). |
| `documento.ts` | Solo PDF, máx. 10 MB; qué imágenes se convierten a PDF. |
| `catalogos/carreras.ts` | **Lista de carreras (provisoria: edítala aquí).** |
| `catalogos/tipos-actividad.ts` | Tipos de actividad y motivos (hoy solo certificado médico). |

Si cambias una regla en `shared/`, cambia en ambos lados a la vez. El frontend lo importa como `@shared` y el backend desde `src/contrato.ts`.

## Poner en marcha (local)

Requisitos: Node.js 22.22.3+ o 24.15+.

```bash
# 1) Backend
cd backend
npm install            # instala también shared/ (postinstall)
cp .env.example .env   # opcional: todo tiene valores por defecto
npm run start:dev      # http://localhost:3000/api

# 2) Frontend (otra terminal)
cd frontend
npm install
npm start              # http://localhost:4200 (proxy /api → :3000)
```

## Cómo se revisa el certificado

1. El navegador **solo envía PDF**. Si el estudiante sube una foto (JPG, PNG, WEBP; HEIC en Safari), se convierte a PDF en el navegador (`pdf-lib`).
2. El backend comprueba que sea un PDF real (firma `%PDF-`) y lee su contenido:
   - PDF digital → texto directo con **unpdf / PDF.js**.
   - Foto o escaneo → **OCR en español con tesseract.js** (local, gratuito, sin GPU; el modelo de idioma viene en `node_modules`).
3. Busca en el texto (tolerando tildes, mayúsculas y errores de OCR):
   - nombre del estudiante (al menos nombre + un apellido),
   - nombre del profesional que se ingresó,
   - fechas que cubran la inasistencia (fecha exacta, "reposo por N días" o rango "desde/hasta"),
   - que parezca un documento médico.
   El RUT del estudiante se registra si aparece, pero no es obligatorio (muchos certificados no lo traen).
4. Decide el estado (umbrales configurables en `.env`) y responde al estudiante.

**Datos sensibles:** nunca se guarda el texto del certificado ni el diagnóstico. El PDF solo se conserva mientras la justificación está EN_REVISION y se borra cuando la persona revisora decide. Se guarda el hash SHA-256 del archivo para detectar el mismo certificado presentado por otro RUT.

### ¿Y Hugging Face?

El lector está detrás de una interfaz (`backend/src/verificacion/lector-documento.ts`). Para probar un modelo de Hugging Face (p. ej. un OCR como TrOCR/GOT-OCR o un modelo visión-lenguaje que extraiga campos), se crea otra clase que extienda `LectorDocumento` y se cambia en `verificacion.module.ts`; el resto no cambia. Se partió con tesseract.js porque funciona en local, en español y sin servidor de modelos.

## Para la persona que revisa (API)

Requieren el header `x-admin-token: <ADMIN_TOKEN>`:

| Método | Ruta | Uso |
| --- | --- | --- |
| GET | `/api/admin/justificaciones?estado=EN_REVISION` | Pendientes de revisión |
| GET | `/api/admin/justificaciones/:id` | Detalle (criterios cumplidos, notas internas) |
| GET | `/api/admin/justificaciones/:id/documento` | Ver el PDF |
| PATCH | `/api/admin/justificaciones/:id/revision` | `{ "decision": "APROBADA" \| "RECHAZADA", "comentario": "…" }` |
| POST | `/api/admin/notificaciones/enviar` | Enviar ahora los avisos pendientes (sin esperar las 08:00) |

## Cambiar piezas sin tocar el resto

| Pieza | Hoy (local) | Cómo cambiarla |
| --- | --- | --- |
| BD | `backend/data/db.json` | Nueva clase que extienda `JustificacionesRepositorio` (Postgres, Mongo…) |
| Asignaturas | `backend/data/asignaturas.json` | `ASIGNATURAS_FUENTE=api` + `ASIGNATURAS_API_URL` (debe devolver `[{ nrc, nombre, coordinador, coordinadorEmail }]`) |
| Correos | `.txt` en `backend/data/outbox/` | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`… |
| Horario de avisos | 08:00 America/Santiago | `NOTIFICACIONES_CRON`, `NOTIFICACIONES_TZ` |
| PDFs en revisión | `backend/storage/certificados/` | Nueva clase que extienda `AlmacenDocumentos` (S3, Blob…) |
| URL de la API (frontend) | `/api` | `frontend/src/environments/environment.ts` + `CORS_ORIGIN` en el backend |
| Motor de lectura | unpdf + tesseract.js | Nueva clase que extienda `LectorDocumento` |
