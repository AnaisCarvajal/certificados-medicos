# Una sola imagen con todo: el Angular compilado + la API Nest, en la misma URL.
#   docker build -t justificaciones .
#   docker compose up --build        (con PostgreSQL y un buzón de correos de prueba)

# ── 1) Dependencias (se cachean mientras no cambien los package-lock.json) ──────────
FROM node:24-bookworm-slim AS dependencias
WORKDIR /app
COPY shared/package.json shared/package-lock.json shared/
COPY backend/package.json backend/package-lock.json backend/
COPY frontend/package.json frontend/package-lock.json frontend/
RUN npm ci --prefix shared --no-audit --no-fund \
 && npm ci --prefix backend --no-audit --no-fund \
 && npm ci --prefix frontend --no-audit --no-fund

# ── 2) Compilar frontend y backend ─────────────────────────────────────────────────
FROM dependencias AS compilacion
COPY shared shared
COPY backend backend
COPY frontend frontend
RUN cd frontend && npx ng build \
 && cd ../backend && npm run build \
 && npm prune --omit=dev --no-audit --no-fund --ignore-scripts

# ── 3) Imagen final: solo lo necesario para ejecutar ───────────────────────────────
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    FRONTEND_DIR=/app/frontend \
    NOTIFICACIONES_TZ=America/Santiago
WORKDIR /app/backend
COPY --from=compilacion --chown=node:node /app/backend/package.json ./
COPY --from=compilacion --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=compilacion --chown=node:node /app/backend/dist ./dist
COPY --from=compilacion --chown=node:node /app/backend/data/asignaturas.json ./data/asignaturas.json
COPY --from=compilacion --chown=node:node /app/frontend/dist/justificaciones-web/browser /app/frontend
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/backend/src/main"]
