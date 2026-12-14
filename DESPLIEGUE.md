# Despliegue: Docker en local y link público (Render)

En **Render** todo corre en **una sola imagen Docker**: el formulario Angular ya compilado + la API Nest, en la misma URL.
En **tu computador**, `docker compose` separa cada pieza en su contenedor (backend, frontend, BD y buzón de correos).
Las dos salen del mismo `Dockerfile` (etapas `backend`, `frontend` y la final, completa).
La base de datos es **PostgreSQL** (provisoria) y es **enchufable**: ver [Cambiar la base de datos](#cambiar-la-base-de-datos).

```
Navegador ──> https://tu-app.onrender.com
                 ├── /            formulario (Angular)
                 └── /api/...     API (Nest) ──> PostgreSQL
```

## 1. Probar en tu computador con Docker

Requisito: Docker Desktop abierto.

```powershell
cd C:\Users\anais\OneDrive\Documentos\Github\certificados-medicos
docker compose up --build
```

La primera vez tarda unos minutos (descarga e instala todo). Cuando veas `Nest application successfully started`:

| Contenedor | Qué | Dónde |
| --- | --- | --- |
| `frontend` | Formulario (Nginx; reenvía `/api` al backend) | http://localhost:8080 · panel: http://localhost:8080/admin |
| `backend` | API (Nest) | http://localhost:3000/api/salud |
| `correo` | Correos que enviaría a coordinación (buzón de prueba Mailpit) | http://localhost:8025 |
| `bd` | Base de datos (DBeaver, pgAdmin) | `localhost:5432`, usuario, clave y base: `justificaciones` |

- Detener: `Ctrl + C` en esa ventana, o `docker compose down`. Uno solo: `docker compose stop frontend`.
- Reconstruir solo lo que cambiaste: `docker compose up -d --build frontend` (o `backend`).
- Borrar también los datos de la BD: `docker compose down -v`.
- Panel `/admin`: usuario `admin` y la contraseña cuyo hash está en `backend/.env` (`npm run admin:clave -- --guardar`).

### Desarrollo con cambios al instante (sin reconstruir)

Deja en Docker lo que no estás tocando y corre con npm lo que sí. `npm start` / `npm run start:dev` recargan solos al guardar.

**Solo cambias el frontend** (lo más común):

```powershell
docker compose up -d bd correo backend
cd frontend; npm start                  # http://localhost:4200 (y /admin con usuario y contraseña)
```

`npm start` reenvía `/api` a `localhost:3000`, que es el contenedor `backend`.

**Cambias backend y frontend:**

```powershell
docker compose up -d bd correo           # (si el contenedor backend corre: docker compose stop backend)
cd backend; Copy-Item .env.docker.example .env; npm run start:dev   # usa la BD y el buzón del compose
cd frontend; npm start                   # otra terminal → http://localhost:4200
```

Si ya tienes un `backend/.env` con otros valores, revisa antes de sobrescribirlo.

### Asignaturas desde Banner

El backend necesita el acceso al proxy Argos de la universidad. En local, en `backend/.env` (no se sube a git):

```dotenv
ARGOS_PROXY_URL="https://puclaro.ucn.cl/argos-proxy/reports/run"
ARGOS_PROXY_TOKEN="(pídelo a quien administra el proxy)"
```

El contenedor `backend` del compose lee ese archivo solo para esto. Después, en `/admin/asignaturas` →
**Sincronizar con Banner**, o desde la carpeta `backend` (PowerShell, contra la BD de Docker):

```powershell
$env:DB_DRIVER="postgres"
$env:DATABASE_URL="postgres://justificaciones:justificaciones@localhost:5432/justificaciones"
npm.cmd run banner:sincronizar
```

En producción hay que agregar las mismas dos variables en el servicio (en Render: Environment) y comprobar que el
servidor llegue a `puclaro.ucn.cl`.

### Datos de demostración (cargar datos de prueba en la BD de Docker)

Para ver el panel con muchas justificaciones (paginación, filtros, búsqueda), carga 50 justificaciones de prueba
en el PostgreSQL del `docker compose`. Con la BD corriendo (`docker compose up -d bd`), en una terminal
**PowerShell** ubicada en la carpeta `backend`:

```powershell
$env:DB_DRIVER="postgres"
$env:DATABASE_URL="postgres://justificaciones:justificaciones@localhost:5432/justificaciones"
npm.cmd run sembrar:demo
```

Luego recarga `/admin/justificaciones`. Deberías ver: `Se cargaron 50 justificaciones de demo en PostgreSQL en localhost: …`

- Las dos líneas `$env:` le dicen al script que use la BD de Docker (no tu `backend/.env`). Valen solo para esa
  terminal: al cerrarla se olvidan y no cambian ningún archivo.
- `npm.cmd` en vez de `npm`: PowerShell bloquea `npm.ps1` si los scripts están deshabilitados en Windows
  ("la ejecución de scripts está deshabilitada en este sistema"). Para usar `npm` a secas, una vez:
  `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- Otra cantidad: `npm.cmd run sembrar:demo -- 120`. Cada ejecución **suma** registros a los que ya hay.
- En Git Bash, todo en una línea:
  `DB_DRIVER=postgres DATABASE_URL=postgres://justificaciones:justificaciones@localhost:5432/justificaciones npm run sembrar:demo`
- Sin esas variables, el script usa la BD de tu `backend/.env` (sin `DB_DRIVER`, el archivo `data/db.json`).

Mezcla estados: en revisión (con un PDF ficticio para "Ver certificado"), aprobadas y rechazadas con motivo.
Se quitan desde `/admin` → "Borrar todas las justificaciones". El script **no escribe en una BD que no sea local**
(por ejemplo la de Render) salvo que agregues `--forzar`.

## 2. Subir los cambios a GitHub

Render despliega desde tu repositorio, así que primero sube tus cambios:

```powershell
git add .
git commit -m "PostgreSQL, Docker y despliegue en Render"
git push
```

## 3. Crear el link público en Render

1. Entra a https://render.com y crea una cuenta con **"Sign in with GitHub"**.
2. Arriba a la derecha: **New → Blueprint**.
3. Conecta tu repositorio `certificados-medicos`. Render lee el archivo `render.yaml` y te muestra lo que va a crear:
   la app `justificaciones-eic` y la base `justificaciones-bd`.
4. Te pedirá dos valores (`BREVO_API_KEY` y `MAIL_FROM`). **Puedes dejarlos vacíos** por ahora (ver paso 4).
5. **Apply**. La primera construcción tarda entre 5 y 10 minutos.
6. Cuando termine, en la app verás la URL pública, por ejemplo `https://justificaciones-eic.onrender.com`. Ese es el link para el cliente.

Cada vez que hagas `git push` a `main`, Render vuelve a construir y publicar solo.

**Acceso al panel:** genera el hash de la contraseña inicial en tu computador (`cd backend; npm.cmd run admin:clave`)
y pégalo en Render → **Environment** → `ADMIN_CLAVE_HASH`. El usuario es `admin`. Al primer arranque la cuenta queda
en la BD; después la contraseña se cambia desde el panel (**Cambiar contraseña**).

## 4. Correos reales (opcional, recomendado para la demo)

El plan gratis de Render **bloquea el SMTP**, por eso la app puede enviar por la API de **Brevo** (gratis, sin dominio propio):

1. Crea una cuenta en https://www.brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: agrega tu correo y confírmalo desde tu bandeja.
3. **SMTP & API → API Keys → Generate a new API key**. Copia la clave.
4. En Render → tu app → **Environment**:
   - `BREVO_API_KEY` = la clave
   - `MAIL_FROM` = `Justificaciones EIC <tu-correo-verificado@...>`
5. **Save changes** (la app se reinicia sola).

Para que el cliente **vea** los avisos, entra a `/admin` → pestaña **Asignaturas** y cambia el correo del
coordinador/a de las asignaturas que usarán en la demo por tu correo o el del cliente (se guarda en la BD de Render,
sin redesplegar). O mejor, en la pestaña **Coordinadores**: cambias el correo una vez y aplica a todas sus asignaturas.
`backend/data/asignaturas.json` y `carreras.json` son solo la lista inicial: se copian a la BD la primera vez que se crean las tablas.
Si la BD ya tenía asignaturas del formato anterior (coordinador/a dentro de cada asignatura), al arrancar se migran solas
conservando lo editado: un coordinador/a por cada correo distinto.

## 5. Antes de la reunión

- **Abre el link 1 minuto antes.** En el plan gratis, la app se "duerme" tras 15 minutos sin visitas y tarda cerca de un minuto en despertar.
- **Usa datos ficticios.** No subas certificados reales de estudiantes hasta que la institución apruebe el uso de datos (Ley 21.719).
- Para mostrar el aviso de las 08:00 sin esperar, envíalo a mano desde PowerShell:

  ```powershell
  Invoke-RestMethod -Method Post `
    -Uri "https://justificaciones-eic.onrender.com/api/admin/notificaciones/enviar" `
    -Headers @{ "x-admin-token" = "TU_ADMIN_TOKEN" }   # ADMIN_TOKEN: agrégalo en Environment para esto
  ```

  Las licencias que están **en curso** se avisan solas apenas se aprueban.

## Límites del plan gratis (para la demo está bien; para producción, no)

| Límite | Efecto | Solución en producción |
| --- | --- | --- |
| La app se duerme sin visitas | El aviso de las 08:00 no corre si está dormida | Plan pagado o servidor de la universidad |
| La BD gratis expira a los 30 días | Se pierden los datos de la demo | Plan pagado o BD de la universidad |
| CPU muy baja (0,1) | Las **fotos** (OCR) tardan bastante más; los PDF digitales van rápido | Más CPU |
| Sin SMTP | Correos solo por API (Brevo) | SMTP institucional (Office 365) con `SMTP_HOST` |

## Cambiar la base de datos

El código solo conoce dos piezas abstractas: `JustificacionesRepositorio` (justificaciones) y `AlmacenDocumentos`
(PDFs en revisión). Cuál se usa se decide en `backend/src/justificaciones/justificaciones.module.ts` según `DB_DRIVER`.

- **Otro PostgreSQL** (de la universidad, Neon, Supabase…): solo cambia `DATABASE_URL` (y `DATABASE_SSL=true` si es externo). Las tablas se crean solas.
- **Otro motor** (MySQL, SQL Server, Oracle): crea una clase como `backend/src/justificaciones/postgres.repositorio.ts`
  con el SQL de ese motor, agrega su caso en `justificaciones.module.ts` y su valor en `DB_DRIVER`. Nada más cambia:
  ni el servicio, ni las notificaciones, ni el frontend.

Las tablas usan tipos simples (`text`, `bytea`) y el registro completo va como JSON en la columna `datos`, validado con el
schema del contrato al leerlo, para que portar el SQL sea fácil.

Prueba de la clase PostgreSQL contra una BD real:

```powershell
docker compose up -d bd
cd backend
$env:TEST_DATABASE_URL="postgres://justificaciones:justificaciones@localhost:5432/justificaciones"
npm test -- postgres
```
