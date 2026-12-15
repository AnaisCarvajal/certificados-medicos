# Justificación de inasistencias con certificado médico (EIC · UCN)

# https://justificaciones-eic.onrender.com/

Formulario (Angular) + API (Nest) que recibe certificados médicos. La verificación automática (lectura + OCR) es un
**filtro**: confirma que estén los datos, pero no puede saber si el documento es auténtico. Por eso:

- **No pasa el filtro** → se responde **RECHAZADA** diciéndole al estudiante qué falta (nombre, profesional, fechas,
  RUT distinto, archivo ya usado por otro RUT…). **No se guarda nada**: corrige y vuelve a enviar.
- **Pasa el filtro** → se guarda **EN_REVISION** junto con el PDF. Una persona lo revisa en [`/admin`](#panel-de-administración-admin)
  viendo el certificado, y lo deja:
  - **APROBADA** → se avisa a la coordinación de **cada asignatura** (ver [Cuándo se avisa](#cuándo-se-avisa-a-coordinación)).
  - **RECHAZADA** → con un **motivo obligatorio**, que queda guardado.

  Al decidir, **se borra el PDF**; quedan los datos, el hash, la decisión, la fecha y el motivo (trazabilidad).

**Plazo de 48 horas:** una licencia se **rechaza al enviarla** si ya pasaron 2 días desde su **último día**
(`PLAZO_ENVIO_DIAS`). Es el caso más favorable para el estudiante, porque el sistema no sabe qué día tenía clases:
si la inasistencia fue antes (p. ej. el primer día de licencia), eso lo revisa una persona.

`REVISION_MANUAL` decide qué pasa con los casos **dudosos** (foto borrosa, OCR poco confiable, RUT distinto, archivo
ya usado por otro RUT): `false` (hoy) los rechaza diciendo por qué; `true` también los deja en revisión, con alertas para quien revisa.

```
medical_certificate/
├── shared/     ← CONTRATO compartido: schemas Zod, tipos, mensajes, catálogo de motivos
├── backend/    ← API Nest (puerto 3000)
└── frontend/   ← Formulario Angular (puerto 4200)
```

## Un solo contrato para frontend y backend

`shared/src` contiene los schemas [Zod](https://zod.dev) y los tipos que usan **los dos lados**:

| Archivo | Qué define |
| --- | --- |
| `justificacion.schema.ts` | Campos del formulario (varias asignaturas `codigos`, correo `@alumnos.ucn.cl`, declaración y consentimiento), validaciones, mensajes de error y textos que se aceptan (`TEXTOS_ACEPTACION`). El backend hace `JustificacionSchema.parse(body)`; el frontend valida cada campo con `JustificacionSchema.shape.<campo>`. |
| `asignatura.schema.ts` | Catálogo académico: carreras (`codigo` + `nombre`), coordinadores/as (`nombre` + `correo`) y asignaturas (`codigo` de Banner como `DCCL-07003`, `nombre`, carreras con su semestre, coordinador/a opcional). Se identifica la **asignatura**, no la sección: una asignatura tiene varios NRC (paralelos, cátedra, ayudantía…) pero un solo código y un solo coordinador/a. Texto del desplegable en MAYÚSCULAS. |
| `resultado.schema.ts` | Respuesta al estudiante, registro guardado en la BD (una justificación con varias asignaturas, cada una con su propio aviso), body de la revisión manual. |
| `fechas.ts` | Fechas ISO, traslape de rangos y etapa de una licencia (futura, en curso, terminada). |
| `rut.ts` | Validar, normalizar (`12345678-5`, como se guarda) y formatear (`12.345.678-5`, como se muestra). |
| `documento.ts` | Solo PDF, máx. 10 MB; qué imágenes se convierten a PDF. |
| `catalogos/motivos.ts` | Motivos aceptados (hoy solo certificado médico). |

Si cambias una regla en `shared/`, cambia en ambos lados a la vez. El frontend lo importa como `@shared` y el backend desde `src/contrato.ts`.

## Docker y link público

```bash
docker compose up --build   # formulario en http://localhost:8080 · correos de prueba en http://localhost:8025
```

En local cada pieza va en su contenedor (`backend`, `frontend`, `bd`, `correo`): puedes dejar en Docker la BD y el backend
y correr el frontend con `npm start` para ver los cambios al instante. Ver [DESPLIEGUE.md](DESPLIEGUE.md#desarrollo-con-cambios-al-instante-sin-reconstruir).

Para cargar 50 justificaciones de prueba en la BD de Docker (PowerShell, en la carpeta `backend`):

```powershell
$env:DB_DRIVER="postgres"
$env:DATABASE_URL="postgres://justificaciones:justificaciones@localhost:5432/justificaciones"
npm.cmd run sembrar:demo
```

Detalles en [DESPLIEGUE.md](DESPLIEGUE.md#datos-de-demostración-cargar-datos-de-prueba-en-la-bd-de-docker).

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
- **Asignaturas de su carrera:** el formulario muestra solo las asignaturas de la carrera elegida, y el backend rechaza (`400`) una asignatura de otra carrera.
- **Sin duplicados:** el mismo RUT no puede justificar la misma asignatura en días que se cruzan con otra justificación (salvo que la anterior haya sido rechazada). Responde `409`.

### Cuándo se avisa a coordinación

Un solo aviso por asignatura, con el rango completo de la licencia. Un correo por coordinador/a.

| Licencia al aprobarse | Cuándo se avisa |
| --- | --- |
| Futura | A las 08:00 del primer día de licencia |
| En curso (hoy está dentro del rango) | De inmediato |
| Ya terminada | A las 08:00 siguientes, marcado como **aviso retroactivo** |

"Al aprobarse" es cuando la persona revisora la aprueba en `/admin`: nada se avisa mientras está EN_REVISION. Si falla el correo de un coordinador, solo sus asignaturas quedan pendientes para el siguiente envío.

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
   - fechas que **coincidan exactamente** con la licencia ingresada (día exacto, "reposo por N días" o rango "desde/hasta"; no basta con que la cubran),
   - que parezca un documento médico.
   El RUT del estudiante no es obligatorio (muchos certificados no lo traen). Pero si el certificado trae algún RUT
   válido y **ninguno es el del estudiante**, es un caso dudoso (ese RUT puede ser el del profesional): ver `REVISION_MANUAL`.
   El RUT ajeno no se guarda.
4. **Documento repetido:** se guarda el hash SHA-256 del archivo. Si el mismo archivo ya lo presentó **otro RUT** (en revisión o aprobado), es un caso dudoso.
   Solo detecta archivos idénticos: una foto nueva o un PDF guardado de nuevo tienen otro hash (ahí protege la regla del nombre).
5. Si no pasa, responde RECHAZADA sin guardar; si pasa, lo guarda EN_REVISION para la revisión manual (umbrales configurables en `.env`).

**Datos sensibles:** nunca se guarda el texto del certificado ni el diagnóstico. El PDF solo se conserva mientras la justificación está EN_REVISION y se borra cuando la persona revisora decide. Se guarda el hash SHA-256 del archivo para detectar el mismo certificado presentado por otro RUT.

### ¿Y Hugging Face?

El lector está detrás de una interfaz (`backend/src/verificacion/lector-documento.ts`). Para probar un modelo de Hugging Face (p. ej. un OCR como TrOCR/GOT-OCR o un modelo visión-lenguaje que extraiga campos), se crea otra clase que extienda `LectorDocumento` y se cambia en `verificacion.module.ts`; el resto no cambia. Se partió con tesseract.js porque funciona en local, en español y sin servidor de modelos.

## Panel de administración (`/admin`)

En la misma URL del formulario, agregando `/admin` (por ejemplo `http://localhost:8080/admin` o `https://tu-app.onrender.com/admin`).
Una barra superior separa las dos secciones, cada una con su propia URL (se puede recargar, volver atrás o guardar el enlace):
`/admin/justificaciones` (con el número de las que esperan revisión) y `/admin/asignaturas`.
Se entra con **usuario y contraseña**. Hay **una sola cuenta** (`admin`), guardada en la BD (tabla `administradores`),
con la contraseña solo como hash scrypt.

- **Primera vez:** con la tabla vacía, la cuenta se crea con `ADMIN_USUARIO` y `ADMIN_CLAVE_HASH` (en local, en
  `backend/.env`, que no se sube a git; el hash se genera con `cd backend; npm.cmd run admin:clave`). Después esas
  variables ya no se usan.
- **Cambiar la contraseña:** en el panel, **Cambiar contraseña** (pide la actual). Cierra las sesiones abiertas en otros
  equipos: sirve cuando cambia la persona a cargo (el jefe entra, la cambia y se la entrega a la siguiente).
- **Si nadie recuerda la contraseña:** borrar la cuenta en la BD (`DELETE FROM administradores;`) y reiniciar el backend:
  se vuelve a crear con `ADMIN_CLAVE_HASH` (genera uno nuevo con `npm.cmd run admin:clave -- --guardar`).
- La sesión dura 8 horas (`ADMIN_SESION_HORAS`) y se firma con `SESION_SECRETO`. Tras 5 intentos fallidos, se bloquea 15 minutos.

- Lista con contadores por estado (que sirven de filtro; abre en **En revisión**) y búsqueda por nombre, RUT o folio.
- Pestaña **Asignaturas:** por carrera, con su semestre. **Sincronizar con Banner** trae la malla de cada carrera
  (ver [Asignaturas desde Banner](#asignaturas-desde-banner)). Ahí se asigna el coordinador/a de cada una (filtro
  **Sin coordinador/a**); también se pueden editar, agregar a mano o eliminar. Es lo que ve el estudiante en el formulario.
- Pestaña **Coordinadores:** cada persona con su correo, escrita una sola vez. Si se corrige un correo, cambia en todas sus
  asignaturas y los avisos **pendientes** ya van al nuevo. No se puede eliminar a alguien que todavía coordina asignaturas.
- **Carreras:** vienen de la BD (`GET /api/carreras`), sin pantalla para editarlas. Para agregar una, insertarla en la tabla
  `carreras` con su `codigo_banner` (el `codigo` no se cambia una vez usado; el `nombre` sí).
- **Revisar:** en una justificación EN_REVISION se abre el PDF en otra pestaña, se ven las alertas de la verificación automática y los botones
  **Aprobar** / **Rechazar** (pide el motivo). Al decidir se borra el PDF.
- Detalle de cada justificación: carrera, asignaturas, si ya se avisó a coordinación, la decisión y el motivo del rechazo.
- Borrar una justificación, o **todas** escribiendo `BORRAR TODO` (para dejar la base limpia antes de una demo).
- Enviar ahora los avisos pendientes.

**Datos mínimos:** el backend entrega un resumen armado por lista blanca (`resumirJustificacion` en `shared/src/admin.schema.ts`):
no incluye correos, nombre del profesional (tampoco dentro de motivos ni alertas), lectura del certificado ni hash.
El PDF se pide aparte, solo al revisar.
El token se guarda solo en la pestaña (`sessionStorage`) y lo agrega a las peticiones `/api/admin/...` un interceptor de Angular.

## Asignaturas desde Banner

Las asignaturas del formulario salen de la **malla de cada carrera en Banner**, a través del proxy **Argos** de la
universidad (el mismo de FAEDUC; el cliente está en `backend/src/banner/argos.cliente.ts`).

| Carrera | Código en la app | Código en Banner |
| --- | --- | --- |
| Enfermería | `ENF` | `8516` |
| Kinesiología | `KIN` | `8906` |
| Nutrición y Dietética | `NUT` | `8526` |

Los códigos de Banner están en la columna `codigo_banner` de la tabla `carreras` (se cargan desde `backend/data/carreras.json`).

- **Cómo:** en `/admin/asignaturas`, **Sincronizar con Banner**, o por consola `cd backend; npm run banner:sincronizar`.
  Necesita `ARGOS_PROXY_URL` y `ARGOS_PROXY_TOKEN` en el backend (en local, en `backend/.env`, que no se sube a git).
- **Qué trae:** las asignaturas **obligatorias** de las **2 mallas más recientes** de cada carrera (hoy 2026 y 2018, que
  cubren a los estudiantes actuales), con su **semestre**. Una asignatura común a varias carreras (p. ej. Bioestadística)
  queda una sola vez, en todas ellas. Ajustable con `BANNER_CATALOGOS` y `BANNER_INCLUIR_ELECTIVAS=true` (electivas y
  formación general, ~160 más por carrera).
- **Qué conserva:** el **coordinador/a** asignado y el nombre si se editó en el panel. La malla de Banner no trae
  coordinadores: las asignaturas nuevas quedan **sin coordinador/a** hasta asignarlo (sus avisos esperan hasta entonces).
- **Qué quita:** Banner manda para esas carreras: lo que ya no está en su malla se quita de la carrera (y se borra si no
  queda en ninguna). Si Banner falla para una carrera, esa carrera queda como estaba.

## Para la persona que revisa (API)

Requieren el header `x-admin-token` con el token que entrega el inicio de sesión (`POST /api/admin/sesion` con
`{ "usuario": "admin", "clave": "…" }`), o con `ADMIN_TOKEN` si se configuró (solo para automatizaciones):

| Método | Ruta | Uso |
| --- | --- | --- |
| GET | `/api/admin/justificaciones?estado=EN_REVISION` | Pendientes de revisión |
| GET | `/api/admin/justificaciones/:id` | Detalle (criterios cumplidos, notas internas) |
| GET | `/api/admin/justificaciones/:id/documento` | Ver el PDF |
| PATCH | `/api/admin/justificaciones/:id/revision` | `{ "decision": "APROBADA" \| "RECHAZADA", "comentario": "…" }` (motivo obligatorio al rechazar; solo una vez → si no, `409`) |
| GET | `/api/admin/panel/justificaciones` | Resumen sin datos sensibles (lo usa `/admin`) |
| PATCH | `/api/admin/panel/justificaciones/:id/revision` | Igual que la anterior, pero responde el resumen (lo usa `/admin`) |
| DELETE | `/api/admin/panel/justificaciones/:id` | Borrar una justificación |
| POST | `/api/admin/panel/borrar-todo` | `{ "confirmacion": "BORRAR TODO" }` borra todas |
| GET / POST | `/api/admin/asignaturas` | Asignaturas con sus carreras y coordinador/a / crear `{ codigo, nombre, carreras: ["ENF"], coordinadorId \| null }` (`409` si el código existe; `400` si una carrera o el coordinador/a no existen) |
| PUT / DELETE | `/api/admin/asignaturas/:codigo` | Editar (sin `codigo`) / eliminar una asignatura |
| GET / POST | `/api/admin/coordinadores` | Coordinadores/as con cuántas asignaturas tienen / crear `{ nombre, correo }` (`409` si el correo ya existe) |
| PUT / DELETE | `/api/admin/coordinadores/:id` | Editar (el correo cambia en todas sus asignaturas) / eliminar (`409` si todavía coordina asignaturas) |
| GET | `/api/admin/banner` | `{ configurado }`: ¿el backend tiene acceso a Banner? |
| POST | `/api/admin/banner/sincronizar` | Trae la malla de cada carrera (≈30 s) → `{ carreras, nuevas, actualizadas, eliminadas, sinCoordinador }` |
| POST | `/api/admin/notificaciones/enviar` | Enviar ahora los avisos pendientes de licencias que ya empezaron (sin esperar las 08:00) → `{ correos, asignaturas, sinCoordinador }` |

## Cambiar piezas sin tocar el resto

| Pieza | Hoy (local) | Cómo cambiarla |
| --- | --- | --- |
| BD | `backend/data/db.json` (formato v2) o PostgreSQL (`DB_DRIVER=postgres` + `DATABASE_URL`) | Otra clase que extienda `JustificacionesRepositorio` (ver [DESPLIEGUE.md](DESPLIEGUE.md#cambiar-la-base-de-datos)). Si tienes un `db.json` v1, bórralo o renómbralo: son datos de prueba. |
| Carreras, coordinadores y asignaturas | En la misma BD: tablas `carreras`, `coordinadores`, `asignaturas` y `asignatura_carreras` (PostgreSQL, con claves foráneas) o `backend/data/asignaturas.db.json`. Asignaturas desde Banner; coordinadores en `/admin`; carreras en la BD. La primera vez se llenan con `backend/data/carreras.json` y `asignaturas.json` (ejemplos) | Otra fuente: otra clase como `BannerService` (`backend/src/banner/`) que llene el catálogo |
| Correos | `.txt` en `backend/data/outbox/` | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`… o `BREVO_API_KEY` (API HTTP, para servidores sin SMTP) |
| Horario de avisos | 08:00 America/Santiago | `NOTIFICACIONES_CRON`, `NOTIFICACIONES_TZ` |
| PDFs en revisión | `backend/storage/certificados/` (o tabla `documentos` con PostgreSQL) | `DOCUMENTOS_DRIVER`, o una nueva clase que extienda `AlmacenDocumentos` (S3, Blob…) |
| URL de la API (frontend) | `/api` | `frontend/src/environments/environment.ts` + `CORS_ORIGIN` en el backend |
| Motor de lectura | unpdf + tesseract.js | Nueva clase que extienda `LectorDocumento` |
