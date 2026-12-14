# Justificaciones · backend (Nest)

API que recibe el formulario, verifica el certificado médico, guarda el resultado y avisa a coordinación.
Visión general y contrato compartido: ver el [README principal](../README.md).

## Uso

```bash
npm install            # también instala ../shared (postinstall)
cp .env.example .env   # opcional
npm run start:dev      # http://localhost:3000/api
```

- `npm run build` / `npm run start:prod` (salida en `dist/backend/src/main.js`)
- `npm test` — tests unitarios (verificador, contrato y notificaciones; las de notificaciones requieren Node 24.9+)
- `npm run test:e2e` — flujo completo por HTTP (requiere Node 24.9+ por cómo Jest carga Nest 12)

## Rutas

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/asignaturas` | Lista para el desplegable (sin correos) |
| POST | `/api/justificaciones` | multipart: campos de `JustificacionSchema` + `documento` (PDF) → `{ id, estado, observaciones, creadaEn }` |
| * | `/api/admin/...` | Revisión y notificaciones (header `x-admin-token`) |
| GET | `/api/salud` | `{ estado: 'ok' }` si la app y la BD responden (health check de Docker y Render) |

Errores de validación: `400 { message, errores: { campo: mensaje } }` con los mismos mensajes del contrato.
Justificación repetida (mismo RUT y misma asignatura en días que se cruzan): `409`.

El campo `codigos` se envía repetido (una vez por asignatura) y las casillas como `"true"`; `MultipartPipe` los convierte antes de validar con Zod.

## Estructura

```
src/
├── contrato.ts                 ← re-exporta ../../shared/src
├── config/                     ← variables de entorno (.env.example)
├── asignaturas/                ← catálogo: carreras, coordinadores y asignaturas (PostgreSQL / JSON / memoria)
├── banner/                     ← cliente del proxy Argos y sincronización de mallas desde Banner
├── justificaciones/            ← controlador, servicio, repositorios (JSON y PostgreSQL), almacén de PDFs
├── verificacion/
│   ├── lector-documento.ts     ← unpdf (texto) + tesseract.js (OCR)
│   ├── verificador.ts          ← criterios y decisión (funciones puras, con tests)
│   └── texto.ts                ← normalización y comparación tolerante a OCR
└── notificaciones/             ← cron 08:00 + aviso inmediato si la licencia está en curso (carpeta local o SMTP)
data/
├── asignaturas.json            ← lista inicial de asignaturas y coordinadores: se copia a la BD la primera vez
├── carreras.json               ← lista inicial de carreras: se copia a la BD la primera vez
├── db.json                     ← BD momentánea (se crea sola, no se versiona)
└── outbox/                     ← correos de prueba en local
```

Ajustar la sensibilidad de la revisión automática: `OCR_CONFIANZA_MINIMA`, `OCR_CONFIANZA_RECHAZO` en `.env`, o los criterios en `verificador.ts`.
