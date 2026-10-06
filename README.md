# Justificación de inasistencias con certificado médico (EIC · UCN)

# https://justificaciones-eic.onrender.com/

Formulario (Angular) + API (Nest) que recibe certificados médicos, **los revisa automáticamente** y:

- **APROBADA** → se guarda en la BD (sin diagnóstico) y se avisa a la coordinación de **cada asignatura** (ver [Cuándo se avisa](#cuándo-se-avisa-a-coordinación)).
- **EN_REVISION** → solo si `REVISION_MANUAL=true`: una persona lo revisa. Pasa cuando la lectura no fue concluyente (foto borrosa, escaneo malo), cuando el mismo archivo ya lo presentó otro RUT, o cuando el certificado trae un RUT distinto al ingresado.
  **Hoy está desactivado (`REVISION_MANUAL=false`)**: esos casos se **rechazan** y al estudiante se le dice por qué (por ejemplo "El certificado indica un RUT distinto al que ingresaste"), para que corrija y vuelva a enviar.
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
| `justificacion.schema.ts` | Campos del formulario (varias asignaturas `nrcs`, correo `@alumnos.ucn.cl`, declaración y consentimiento), validaciones, mensajes de error y textos que se aceptan (`TEXTOS_ACEPTACION`). El backend hace `JustificacionSchema.parse(body)`; el frontend valida cada campo con `JustificacionSchema.shape.<campo>`. |
| `asignatura.schema.ts` | Forma de las asignaturas (`nrc` de 5 dígitos, `nombre`, `coordinador`) y el texto del desplegable en MAYÚSCULAS. |
| `resultado.schema.ts` | Respuesta al estudiante, registro guardado en la BD (una justificación con varias asignaturas, cada una con su propio aviso), body de la revisión manual. |
| `fechas.ts` | Fechas ISO, traslape de rangos y etapa de una licencia (futura, en curso, terminada). |
| `rut.ts` | Validar, normalizar (`12345678-5`, como se guarda) y formatear (`12.345.678-5`, como se muestra). |
| `documento.ts` | Solo PDF, máx. 10 MB; qué imágenes se convierten a PDF. |
| `catalogos/carreras.ts` | **Lista de carreras (provisoria: edítala aquí).** `codigo` (ENF) se guarda; `nombre` (Enfermería) se muestra. |
| `catalogos/motivos.ts` | Motivos aceptados (hoy solo certificado médico). |

Si cambias una regla en `shared/`, cambia en ambos lados a la vez. El frontend lo importa como `@shared` y el backend desde `src/contrato.ts`.

## Docker y link público

```bash
docker compose up --build   # formulario en http://localhost:8080 · correos de prueba en http://localhost:8025
```

Para publicar en internet (Render, con PostgreSQL) y mostrarlo al cliente: **[DESPLIEGUE.md](DESPLIEGUE.md)**.

## Poner en marcha (local, sin Docker)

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

## Reglas de la justificación

- **Varias asignaturas por envío.** Un envío = un folio, un certificado y una revisión, con todas las asignaturas que tienen actividades durante la licencia. El estudiante declara que eso es verdad (no hay horarios en el sistema para comprobarlo).
- **Días completos.** No hay "tipo de actividad": la licencia cubre la jornada completa de cada día. Así nadie puede justificar la prueba de la mañana y asistir a la de la tarde.
- **Correo institucional obligatorio** (`@alumnos.ucn.cl`). Se valida el formato y el dominio, no que el correo sea del estudiante.
- **Sin duplicados:** el mismo RUT no puede justificar la misma asignatura en días que se cruzan con otra justificación (salvo que la anterior haya sido rechazada). Responde `409`.

### Cuándo se avisa a coordinación

Un solo aviso por asignatura, con el rango completo de la licencia. Un correo por coordinador/a.

| Licencia al aprobarse | Cuándo se avisa |
| --- | --- |
| Futura | A las 08:00 del primer día de licencia |
| En curso (hoy está dentro del rango) | De inmediato |
| Ya terminada | A las 08:00 siguientes, marcado como **aviso retroactivo** |

Lo mismo aplica cuando la persona revisora aprueba una justificación que estaba EN_REVISION. Si falla el correo de un coordinador, solo sus asignaturas quedan pendientes para el siguiente envío.

### Datos personales (Ley 21.719)

Los datos de salud son datos sensibles. Por eso:

- El estudiante marca una **declaración** y un **consentimiento** explícito; se guarda la versión del texto aceptado y la fecha (`aceptaciones`).
- A coordinación solo se le envía lo necesario: nombre, RUT, carrera, asignatura y fechas. **Nunca** diagnóstico, profesional ni certificado.
- Pendiente de definir con la institución: cuánto tiempo se guardan los registros y quién es responsable de los datos. Conviene que lo revise el área jurídica antes de usarlo con estudiantes reales.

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
   El RUT del estudiante no es obligatorio (muchos certificados no lo traen). Pero si el certificado trae algún RUT
   válido y **ninguno es el del estudiante**, no se aprueba solo: va a revisión (ese RUT puede ser el del profesional, por eso no se rechaza).
   El RUT ajeno no se guarda.
4. **Documento repetido:** se guarda el hash SHA-256 del archivo. Si el mismo archivo ya lo presentó **otro RUT**, va a revisión.
   Solo detecta archivos idénticos: una foto nueva o un PDF guardado de nuevo tienen otro hash (ahí protege la regla del nombre).
5. Decide el estado (umbrales configurables en `.env`) y responde al estudiante.

**Datos sensibles:** nunca se guarda el texto del certificado ni el diagnóstico. El PDF solo se conserva mientras la justificación está EN_REVISION y se borra cuando la persona revisora decide. Se guarda el hash SHA-256 del archivo para detectar el mismo certificado presentado por otro RUT.

### ¿Y Hugging Face?

El lector está detrás de una interfaz (`backend/src/verificacion/lector-documento.ts`). Para probar un modelo de Hugging Face (p. ej. un OCR como TrOCR/GOT-OCR o un modelo visión-lenguaje que extraiga campos), se crea otra clase que extienda `LectorDocumento` y se cambia en `verificacion.module.ts`; el resto no cambia. Se partió con tesseract.js porque funciona en local, en español y sin servidor de modelos.

## Panel de administración (`/admin`)

En la misma URL del formulario, agregando `/admin` (por ejemplo `http://localhost:8080/admin` o `https://tu-app.onrender.com/admin`).
Se entra con el `ADMIN_TOKEN` (en Docker local: `demo-local`; en Render: justificaciones-eic → Environment).

- Lista con contadores por estado (que sirven de filtro) y búsqueda por nombre, RUT o folio.
- Detalle de cada justificación: carrera, asignaturas, si ya se avisó a coordinación y lo que se le informó al estudiante.
- Borrar una justificación, o **todas** escribiendo `BORRAR TODO` (para dejar la base limpia antes de una demo).
- Enviar ahora los avisos pendientes.

**Sin datos sensibles:** el backend entrega un resumen armado por lista blanca (`resumirJustificacion` en `shared/src/admin.schema.ts`):
no incluye correos, nombre del profesional (tampoco dentro de los motivos de rechazo), lectura del certificado, hash ni PDF.
El token se guarda solo en la pestaña (`sessionStorage`) y lo agrega a las peticiones `/api/admin/...` un interceptor de Angular.

## Para la persona que revisa (API)

Requieren el header `x-admin-token: <ADMIN_TOKEN>`:

| Método | Ruta | Uso |
| --- | --- | --- |
| GET | `/api/admin/justificaciones?estado=EN_REVISION` | Pendientes de revisión |
| GET | `/api/admin/justificaciones/:id` | Detalle (criterios cumplidos, notas internas) |
| GET | `/api/admin/justificaciones/:id/documento` | Ver el PDF |
| PATCH | `/api/admin/justificaciones/:id/revision` | `{ "decision": "APROBADA" \| "RECHAZADA", "comentario": "…" }` |
| GET | `/api/admin/panel/justificaciones` | Resumen sin datos sensibles (lo usa `/admin`) |
| DELETE | `/api/admin/panel/justificaciones/:id` | Borrar una justificación |
| POST | `/api/admin/panel/borrar-todo` | `{ "confirmacion": "BORRAR TODO" }` borra todas |
| POST | `/api/admin/notificaciones/enviar` | Enviar ahora los avisos pendientes de licencias que ya empezaron (sin esperar las 08:00) → `{ correos, asignaturas }` |

## Cambiar piezas sin tocar el resto

| Pieza | Hoy (local) | Cómo cambiarla |
| --- | --- | --- |
| BD | `backend/data/db.json` (formato v2) o PostgreSQL (`DB_DRIVER=postgres` + `DATABASE_URL`) | Otra clase que extienda `JustificacionesRepositorio` (ver [DESPLIEGUE.md](DESPLIEGUE.md#cambiar-la-base-de-datos)). Si tienes un `db.json` v1, bórralo o renómbralo: son datos de prueba. |
| Asignaturas | `backend/data/asignaturas.json` | `ASIGNATURAS_FUENTE=api` + `ASIGNATURAS_API_URL` (debe devolver `[{ nrc, nombre, coordinador, coordinadorEmail }]`) |
| Correos | `.txt` en `backend/data/outbox/` | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`… o `BREVO_API_KEY` (API HTTP, para servidores sin SMTP) |
| Horario de avisos | 08:00 America/Santiago | `NOTIFICACIONES_CRON`, `NOTIFICACIONES_TZ` |
| PDFs en revisión | `backend/storage/certificados/` (o tabla `documentos` con PostgreSQL) | `DOCUMENTOS_DRIVER`, o una nueva clase que extienda `AlmacenDocumentos` (S3, Blob…) |
| URL de la API (frontend) | `/api` | `frontend/src/environments/environment.ts` + `CORS_ORIGIN` en el backend |
| Motor de lectura | unpdf + tesseract.js | Nueva clase que extienda `LectorDocumento` |
