# Un Dockerfile con tres imágenes posibles (etapas "target"):
#
#   backend   → solo la API Nest                      (docker compose: servicio "backend")
#   frontend  → solo el Angular compilado, con Nginx  (docker compose: servicio "frontend")
#   (final)   → las dos juntas en la misma URL: la API sirve el Angular. Es la que construye Render
#               (render.yaml no indica target, así que usa la ÚLTIMA etapa de este archivo).
#
#   docker compose up --build             (local: backend, frontend, PostgreSQL y buzón de correos por separado)
#   docker build -t justificaciones .     (la imagen completa, igual que en Render)

# ── 1) Dependencias (se cachean mientras no cambien los package-lock.json) ──────────
FROM node:24-bookworm-slim AS dependencias-backend
WORKDIR /app
COPY shared/package.json shared/package-lock.json shared/
COPY backend/package.json backend/package-lock.json backend/
RUN npm ci --prefix shared --no-audit --no-fund \
 && npm ci --prefix backend --no-audit --no-fund

FROM node:24-bookworm-slim AS dependencias-frontend
WORKDIR /app
COPY shared/package.json shared/package-lock.json shared/
COPY frontend/package.json frontend/package-lock.json frontend/
RUN npm ci --prefix shared --no-audit --no-fund \
 && npm ci --prefix frontend --no-audit --no-fund

# ── 2) Compilar cada parte por separado (un cambio en una no recompila la otra) ─────
FROM dependencias-backend AS compilacion-backend
COPY shared shared
COPY backend backend
RUN cd backend && npm run build \
 && npm prune --omit=dev --no-audit --no-fund --ignore-scripts

FROM dependencias-frontend AS compilacion-frontend
COPY shared shared
COPY frontend frontend
RUN cd frontend && npx ng build

# ── 3a) Imagen solo backend ────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS backend
ENV NODE_ENV=production \
    PORT=3000 \
    NOTIFICACIONES_TZ=America/Santiago
WORKDIR /app/backend
COPY --from=compilacion-backend --chown=node:node /app/backend/package.json ./
COPY --from=compilacion-backend --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=compilacion-backend --chown=node:node /app/backend/dist ./dist
# Listas iniciales: se copian a la BD la primera vez que se crean las tablas del catálogo.
COPY --from=compilacion-backend --chown=node:node /app/backend/data/asignaturas.json ./data/asignaturas.json
COPY --from=compilacion-backend --chown=node:node /app/backend/data/carreras.json ./data/carreras.json
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/backend/src/main"]

# ── 3b) Imagen solo frontend: Nginx sirve el Angular y reenvía /api al backend ─────
FROM nginx:1.29-alpine AS frontend
# A dónde reenviar /api. En docker compose es el servicio "backend"; para usar un backend corriendo
# con npm en tu computador: BACKEND_URL=http://host.docker.internal:3000
ENV BACKEND_URL=http://backend:3000
# La imagen de Nginx reemplaza ${BACKEND_URL} en las plantillas de /etc/nginx/templates al arrancar.
COPY frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=compilacion-frontend /app/frontend/dist/justificaciones-web/browser /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

# ── 3c) Imagen completa (la de Render): backend + Angular en la misma URL ──────────
#      Debe ser la ÚLTIMA etapa: es la que se construye cuando no se indica target.
FROM backend
ENV FRONTEND_DIR=/app/frontend
COPY --from=compilacion-frontend --chown=node:node /app/frontend/dist/justificaciones-web/browser /app/frontend
