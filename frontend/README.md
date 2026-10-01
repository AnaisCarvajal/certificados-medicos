# Justificación de Inasistencias (frontend)

Formulario de justificación de inasistencias con certificado médico de la EIC, hecho con Angular y Reactive Forms.
Visión general y contrato compartido: ver el [README principal](../README.md).

## Requisitos

- Node.js 22.22.3 o superior (o 24.15.0 o superior)

## Uso

```bash
npm install   # también instala ../shared (postinstall)
npm start
```

Abre http://localhost:4200. En desarrollo, `proxy.conf.json` redirige `/api` al backend en `http://localhost:3000`.

## Comandos

- `npm start`: servidor de desarrollo
- `npm run build`: build de producción en `dist/`
- `npm test`: tests unitarios

## Estructura

```
src/
├── environments/environment.ts      ← URL de la API (cámbiala al desplegar)
└── app/
    ├── core/
    │   ├── api-url.ts                ← token API_URL
    │   └── schema-validators.ts      ← convierte schemas Zod del contrato en validadores de Angular
    ├── shared/field-error/
    └── features/justificacion/
        ├── justificacion.form.ts     ← formulario: cada campo usa el schema de ../shared
        ├── justificaciones.service.ts← GET asignaturas, POST justificación (respuestas validadas con el contrato)
        ├── imagen-a-pdf.ts           ← convierte fotos a PDF en el navegador (pdf-lib, carga diferida)
        └── justificacion-page/
```

- Campos, validaciones, mensajes, carreras y tipos de actividad **no se editan aquí**: están en `../shared/src` y los comparte el backend.
- Las asignaturas vienen de `GET /api/asignaturas` y se muestran como `NOMBRE - NRC - COORDINADOR`.
