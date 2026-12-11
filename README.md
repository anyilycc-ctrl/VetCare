# VetCare - Módulo de citas

Proyecto final de Bases de Datos I (BDI-GB), **grupo 2**.

## Descripción del proyecto

**Sitio desplegado:** <https://vetcare-iio3.onrender.com> · API: [`/api/appointments`](https://vetcare-iio3.onrender.com/api/appointments) · Documentación: [`/docs`](https://vetcare-iio3.onrender.com/docs) · Estado: [`/api/health`](https://vetcare-iio3.onrender.com/api/health)

> Está en el plan gratis de Render, que apaga el servicio tras 15 minutos sin visitas. Para evitarlo, la API se llama a sí misma cada 10 minutos ([keep-alive](#mantener-el-servicio-despierto-keep-alive)). Si aun así llega a apagarse, la primera visita tarda cerca de un minuto en cargar.

VetCare es una aplicación web para gestionar una clínica veterinaria. Nuestro módulo es el CRUD de la tabla **`appointments`** (citas): una API REST en FastAPI que consulta PostgreSQL (Neon) con **SQL escrito a mano y parametrizado, sin ORM**, y una página web para listar, buscar, crear, editar, eliminar y cambiar el estado de las citas, con sus servicios asociados y una sección de cuatro reportes.

## Integrantes

| Nombre | Rol / parte |
|--------|-------------|
| Anyili Contreras | Bases de datos en neon, backend |
| Angie Barroso | Frontend |
| Alix Hernández | Backend y documentación|

## Tabla asignada y reto

- **Tabla:** `appointments`
- **El listado muestra (JOIN):** mascota, dueño y veterinario
- **Reto particular:** cambiar el estado de la cita (`Programada`, `Completada`, `Cancelada`)

## Arquitectura del sistema

![Arquitectura](diagramas/arquitectura.png)

### Stack tecnológico

- **Base de datos:** PostgreSQL 16 en [Neon](https://neon.tech)
- **Backend:** Python (3.11 en local, 3.13 en Render) + FastAPI + psycopg 3 (con autorización del docente en lugar de Node.js + Express)
- **Acceso a datos:** SQL a mano con parámetros (`%s`), **sin ORM**
- **Validación:** Pydantic (esquemas de respuesta y valores permitidos)
- **Frontend:** HTML, CSS y JavaScript (lo sirve el mismo backend en `/`)
- **Despliegue:** Render (un solo servicio para la página y la API)

### Componentes principales

1. **Aplicación FastAPI** (`app/main.py`): crea la app, configura CORS, registra los routers, maneja errores de conexión y sirve el frontend.
2. **Conexión a PostgreSQL** (`app/database.py`): abre conexiones con el usuario de mínimo privilegio `vetcare_app` y las entrega a cada ruta como dependencia (`Depends(get_db)`).
3. **Esquemas** (`app/schemas.py`): definen y validan los datos que entran (crear y editar citas) y la forma de las respuestas.
4. **Routers** (`app/routers/`): un archivo por módulo con sus rutas y su SQL: `appointments.py` (CRUD de citas), `catalog.py` (mascotas, veterinarios y servicios para el formulario) y `reports.py` (reportes).
5. **Idempotencia** (`app/idempotency.py`): registra la llave `Idempotency-Key` de cada cita nueva para que un envío repetido no cree otra cita.
6. **Keep-alive** (`app/keep_alive.py`): en Render, llama a la propia API cada 10 minutos para que el plan gratis no apague el servicio.
7. **Frontend** (`frontend/`): tarjetas de resumen (programadas, completadas, canceladas), tabla de citas con columna de fecha, paginación (10 por página), búsqueda sin importar mayúsculas ni tildes y panel de filtros (fechas, veterinario, especialidad, mascota); en "Todas" la más reciente va primero y al filtrar por estado la más próxima va primero; formulario de crear/editar en ventana emergente; detalle con servicios y total; confirmación de borrado; pestaña de reportes con gráficas, paginación y filtros de período (7, 30, 90 días o todo el tiempo), servicio y especialidad.

## Estructura del proyecto

La API sigue la organización del proyecto de referencia del docente (`app/` con `main.py`, `database.py`, `schemas.py` y `routers/`). La diferencia es que **no hay `models.py`** porque el enunciado no permite ORM: las tablas se crean con los scripts SQL y las consultas se escriben a mano en cada router.

```
VetCare/
├── app/
│   ├── __init__.py
│   ├── main.py              # Punto de entrada: app FastAPI, CORS, routers, /api, /api/health
│   ├── database.py          # Conexión a PostgreSQL (psycopg) y dependencia get_db
│   ├── schemas.py           # Esquemas Pydantic (entradas, respuestas y estados válidos)
│   ├── idempotency.py       # Patrón Idempotency-Key para no duplicar citas
│   ├── keep_alive.py        # Tarea que evita que Render apague el servicio
│   └── routers/
│       ├── __init__.py
│       ├── appointments.py  # CRUD de /api/appointments con su SQL parametrizado
│       ├── catalog.py       # /api/pets, /api/veterinarians y /api/services (solo lectura)
│       └── reports.py       # /api/reports: los cuatro reportes
├── frontend/                # Página web (index.html, app.js, styles.css)
├── sql/                     # Scripts SQL del equipo: reportes.sql y 04_idempotency.sql
├── content/
│   ├── scripts/             # Scripts SQL del docente (roles, esquema, datos, permisos)
│   └── docs/                # Enunciado del proyecto
├── diagramas/               # Modelo ER, arquitectura y flujo de usuario (.png y .svg)
├── docs/capturas/           # Capturas de pantalla usadas en este README
├── requirements.txt         # Dependencias de Python
├── render.yaml              # Configuración de despliegue en Render (Blueprint)
├── .python-version          # Versión de Python que usa Render
├── .env.example             # Plantilla de variables de entorno (sin claves reales)
└── README.md
```

## Requisitos previos

- Python 3.11 o superior
- Cuenta en Neon (PostgreSQL)
- Navegador web moderno

## Instalación y configuración

### Paso 1: Base de datos en Neon

1. Crea un proyecto en Neon.
2. En el SQL Editor, sobre la base `neondb`, **cambia las contraseñas** de `content/scripts/00_database_roles.sql` y ejecútalo.
3. Cambia a la base `vetcare` y ejecuta, en este orden: `01_schema.sql`, `02_seed.sql` y `03_permissions.sql`.
4. En la misma base `vetcare`, ejecuta `sql/04_idempotency.sql` (tabla de llaves de idempotencia; ver [Idempotencia](#idempotencia-evitar-citas-duplicadas)).
5. Conéctate como `vetcare_app` y verifica: `SELECT COUNT(*) FROM pets;` debe devolver **85**.

> No vuelvas a ejecutar `00_database_roles.sql` con datos que quieras conservar: empieza con `DROP DATABASE`.

### Paso 2: Clonar el repositorio y crear el entorno virtual

```bash
git clone https://github.com/anyilycc-ctrl/VetCare.git
cd VetCare
python -m venv .venv

# Windows
.venv\Scripts\activate

# Linux/Mac
source .venv/bin/activate
```

### Paso 3: Instalar dependencias

```bash
pip install -r requirements.txt
```

### Paso 4: Configurar variables de entorno

Copia la plantilla y completa los valores:

```bash
cp .env.example .env        # Windows: copy .env.example .env
```

| Variable | Obligatoria | Descripción | Ejemplo |
|----------|-------------|-------------|---------|
| `DATABASE_URL` | Sí | Cadena de conexión de **`vetcare_app`** a la base `vetcare` en Neon | `postgresql://vetcare_app:TU_CLAVE@TU_HOST.neon.tech/vetcare?sslmode=require` |
| `ALLOWED_ORIGINS` | No | Orígenes que pueden llamar a la API desde el navegador, separados por coma. Si se omite, se permite cualquiera (`*`) | `https://tu-servicio.onrender.com` |

Notas:
- La línea debe empezar exactamente con `DATABASE_URL=` (sin espacios ni comillas).
- Si la clave tiene símbolos como `@ : / ? #`, deben ir codificados en la URL.
- El archivo `.env` está en `.gitignore`: **nunca se sube a GitHub**.

### Paso 5: Ejecutar la aplicación

Desde la **raíz** del proyecto (no desde `app/`):

```bash
uvicorn app.main:app --reload
```

La aplicación queda disponible en:
- Página web: <http://127.0.0.1:8000/>
- Documentación interactiva (Swagger): <http://127.0.0.1:8000/docs>
- Documentación alternativa (ReDoc): <http://127.0.0.1:8000/redoc>
- Estado de la API: <http://127.0.0.1:8000/api/health>

## Despliegue en Render

El servicio está publicado en <https://vetcare-iio3.onrender.com> (servicio `vetcare`, plan Free, creado con el Blueprint desde la URL pública del repositorio). La última versión desplegada es el commit `c19e0e4` (idempotencia y keep-alive), el 2026-12-10.

![Servicio en Render](docs/capturas/07_render_live.png)

### Opción A: Blueprint (recomendada)

El archivo [`render.yaml`](render.yaml) ya trae la configuración del servicio (Python, build, start, health check y variables).

1. Render > **New > Blueprint**. Si la cuenta de GitHub no tiene permisos sobre el repositorio, usa **Public Git Repository** con `https://github.com/anyilycc-ctrl/VetCare`.
2. Render muestra el servicio `vetcare` y pide el valor de `DATABASE_URL`: pega **solo** la cadena de conexión de `vetcare_app` (lo que va después de `DATABASE_URL=` en el `.env`), en una sola línea, sin comentarios ni comillas.
3. **Apply / Deploy Blueprint** y espera a que el estado diga **Live**.
4. Prueba `https://<tu-servicio>.onrender.com/api/health`: debe responder `"database": "conectada"`. Luego `/`, `/api/appointments` y `/docs`.

La versión de Python la toma de `.python-version` (3.13).

### Opción B: Web Service manual

1. Render > New > **Web Service** > conecta este repositorio, rama `main`.
2. Language: `Python 3`.
3. Build Command: `pip install -r requirements.txt`
4. Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
5. En **Settings > Health Check Path** pon `/api` (no `/api/health`: ver [Mantener el servicio despierto](#mantener-el-servicio-despierto-keep-alive)).
6. En **Environment > Environment Variables** agrega:
   - `DATABASE_URL` = cadena de conexión de `vetcare_app` (la misma del `.env`).
   - `ALLOWED_ORIGINS` (opcional) = la URL del servicio. En nuestro despliegue: `https://vetcare-iio3.onrender.com`.
7. Guarda los cambios (Render vuelve a desplegar) y prueba `/`, `/api/health`, `/api/appointments` y `/docs`.

En el plan gratis el servicio se duerme tras 15 minutos sin uso y tarda cerca de un minuto en despertar; el [keep-alive](#mantener-el-servicio-despierto-keep-alive) lo evita.

### Actualizar el sitio después de un cambio

Como el servicio se creó desde la URL pública (sin la app de Render en GitHub), un `git push` **no** se despliega solo:

1. Haz push a `main`.
2. En Render, abre el servicio `vetcare` > **Manual Deploy > Deploy latest commit**.
3. Cuando el estado diga **Live**, revisa `/api/health`.

### Mantener el servicio despierto (keep-alive)

En el plan Free, Render apaga el servicio tras 15 minutos sin peticiones y despertarlo tarda cerca de un minuto. Para evitarlo, `app/keep_alive.py` arranca con la API una tarea que llama a la propia API por su URL pública (`GET /api`) cada 10 minutos. Como la llamada entra por Render igual que la de un usuario, cuenta como actividad.

- Solo se activa en Render: usa `RENDER_EXTERNAL_URL`, que Render define solo. En local no hace nada.
- Llama a `/api`, que no consulta la base: Neon puede seguir durmiéndose y no gasta horas de cómputo.
- Por lo mismo, el **Health Check Path** de Render es `/api` y no `/api/health`. Render revisa esa ruta cada pocos segundos (en los logs se ve como `GET` desde `10.x.x.x`); si fuera `/api/health`, cada revisión haría un `SELECT 1` y, con el servicio siempre encendido, Neon nunca se suspendería. Esas revisiones internas no cuentan como actividad para Render, por eso hace falta el keep-alive.
- `KEEP_ALIVE_MINUTES` (opcional) cambia el intervalo; `0` la apaga.
- En los logs de Render aparece `🔁 Keep-alive: ... respondió 200` cada 10 minutos.
- Límite del plan Free: 750 horas al mes por cuenta. Un servicio siempre encendido usa unas 744, así que no conviene tener otro servicio gratis activo en la misma cuenta.
- Si el servicio llega a dormirse (por ejemplo tras un reinicio de Render sin visitas), la tarea no puede despertarlo: hace falta una visita para que arranque de nuevo.

## Endpoints de la API

| Método | Ruta | SQL que ejecuta | Estado |
|--------|------|-----------------|--------|
| GET | `/api` | (ninguno: confirma que la API está encendida) | Listo |
| GET | `/api/health` | `SELECT 1` (verifica la conexión con la base) | Listo |
| GET | `/api/appointments` | `SELECT ... JOIN` (opcionales: `?status=` y `?search=`) | Listo |
| GET | `/api/appointments/{id}` | `SELECT ... JOIN ... WHERE T1.id = %s` | Listo |
| POST | `/api/appointments` | `INSERT ... VALUES (%s, ...) RETURNING id` | Listo |
| PATCH | `/api/appointments/{id}` | `UPDATE ... SET ... WHERE T1.id = %s` (edita la cita o solo su estado) | Listo |
| DELETE | `/api/appointments/{id}` | `DELETE` de sus servicios y luego `DELETE ... WHERE id = %s RETURNING id` | Listo |
| GET | `/api/pets` | `SELECT ... JOIN clients` (mascotas activas) | Listo |
| GET | `/api/veterinarians` | `SELECT ... JOIN specialties` (veterinarios activos) | Listo |
| GET | `/api/services` | `SELECT ...` (servicios activos con su precio) | Listo |
| GET | `/api/reports` | Los cuatro reportes (`?revenue_period_days=` y `?veterinarian_period_days=` por defecto 30; 0 incluye todas las fechas; `?min_appointments=` por defecto 10) | Listo |

### GET /api

```json
{ "message": "API de VetCare funcionando", "version": "1.0.0", "docs": "/docs" }
```

### GET /api/health

```json
{ "status": "ok", "database": "conectada" }
```

Si la base no responde, `database` cambia a `"sin conexión"`.

### GET /api/appointments

Lista las citas, de la más reciente a la más antigua, con nombres legibles en lugar de ids.

**Query parameters opcionales:**
- `status` = `Programada` | `Completada` | `Cancelada`.
- `search` = texto de hasta 100 caracteres. Busca en mascota, dueño, veterinario y motivo, sin importar mayúsculas ni tildes (`ramirez` encuentra `Ramírez`). Se puede combinar con `status`.

**Response (200):**
```json
[
  {
    "id": 148,
    "pet_id": 81,
    "veterinarian_id": 9,
    "scheduled_at": "2026-10-09T10:00:00",
    "reason": "Control general",
    "status": "Cancelada",
    "notes": "El propietario canceló la cita.",
    "pet_name": "Bolita",
    "owner_name": "Valentina Salazar Ramírez",
    "veterinarian_name": "Luis Ospina Ruiz",
    "specialty_name": "Animales exóticos",
    "services": []
  }
]
```

**SQL que ejecuta** (en `app/routers/appointments.py`; se omite la subconsulta que arma la lista `services` con `json_agg`):

```sql
SELECT
    T1.id, T1.pet_id, T1.veterinarian_id, T1.scheduled_at, T1.reason, T1.status, T1.notes,
    T2.name AS pet_name,
    CONCAT(T3.first_name, ' ', T3.last_name) AS owner_name,
    CONCAT(T4.first_name, ' ', T4.last_name) AS veterinarian_name,
    T5.name AS specialty_name
FROM vetcare.appointments T1
INNER JOIN vetcare.pets T2          ON T1.pet_id = T2.id            -- nombre de la mascota
INNER JOIN vetcare.clients T3       ON T2.client_id = T3.id         -- dueño (cita -> mascota -> dueño)
INNER JOIN vetcare.veterinarians T4 ON T1.veterinarian_id = T4.id   -- veterinario
INNER JOIN vetcare.specialties T5   ON T4.specialty_id = T5.id      -- especialidad del veterinario
WHERE T1.status = %s            -- solo si llega ?status=
ORDER BY T1.scheduled_at DESC, T1.id DESC;
```

Se usa `INNER JOIN` porque `pet_id` y `veterinarian_id` son `NOT NULL`: toda cita tiene mascota y veterinario.

**Búsqueda (`?search=`).** El filtro lo hace PostgreSQL. La caja de búsqueda de la página, en cambio, filtra en el navegador la lista que ya cargó (función `normalizeText` de `frontend/app.js`); `?search=` queda disponible en la API y en `sql/reportes.sql`. Si llega `search`, se agrega esta condición (con `AND` si también llega `status`):

```sql
WHERE TRANSLATE(LOWER(CONCAT_WS(' ', T2.name, T3.first_name, T3.last_name,
                                     T4.first_name, T4.last_name, T1.reason)),
                'áéíóúüñ', 'aeiouun') LIKE %s ESCAPE '\'
```

- `CONCAT_WS` junta mascota, dueño, veterinario y motivo en un solo texto; `LOWER` y `TRANSLATE` lo pasan a minúsculas y le quitan las tildes.
- El texto del usuario se prepara igual en Python (minúsculas, sin tildes) y va como **parámetro** (`%s`) entre comodines: `%ramirez%`. Nunca se concatena al SQL.
- Si el usuario escribe `%` o `_`, se escapan para que se busquen como texto y no como comodines.
- La página espera 300 ms después de la última tecla antes de consultar, para no llamar a la base en cada letra.

### GET /api/appointments/{id}

Devuelve una sola cita con el mismo formato del listado. Si no existe, responde 404.

### POST /api/appointments

Crea la cita y sus servicios en la misma transacción. Responde **201** con la cita creada.

```json
{
  "pet_id": 81,
  "veterinarian_id": 9,
  "scheduled_at": "2027-03-15T10:00:00",
  "reason": "Control general",
  "notes": null,
  "services": [{ "service_id": 1, "quantity": 1 }]
}
```

- `scheduled_at` debe ser una fecha futura, en hora de Colombia.
- `reason` es obligatorio: máximo 200 caracteres y no puede ser solo espacios.
- Toda cita nueva queda como `Programada`.
- `notes` y `services` son opcionales. El precio de cada servicio se copia del catálogo en ese momento.
- No puede haber dos citas en la misma fecha y hora: si el horario ya está ocupado responde **409** `Ya existe una cita en esa fecha y hora.` (función `ensure_appointment_slot_available` en `app/routers/appointments.py`).
- Header opcional `Idempotency-Key` (un UUID): si el mismo POST llega varias veces con la misma llave, la cita se crea una sola vez. Ver [Idempotencia](#idempotencia-evitar-citas-duplicadas).

### Idempotencia: evitar citas duplicadas

**Problema:** en el Avance 2 la conexión estaba lenta, se presionó "Guardar Cita" varias veces y se crearon 14 citas iguales. `GET`, `PATCH` y `DELETE` ya son idempotentes (repetirlos deja la base igual), pero `POST` no: cada envío crea una fila.

**Solución** (patrón *Idempotency-Key*):

1. Al guardar una cita nueva, la página genera una llave (`crypto.randomUUID()`) y la manda en el header `Idempotency-Key`. Si se reintenta con los mismos datos, manda **la misma llave**; si se cambian los datos, una nueva.
2. La API registra la llave en `vetcare.idempotency_keys` con `INSERT ... ON CONFLICT DO NOTHING`, **en la misma transacción** que crea la cita:
   - llave nueva → crea la cita y guarda la respuesta junto a la llave;
   - llave repetida → no crea nada y devuelve la respuesta guardada, con el header `Idempotent-Replayed: true`;
   - misma llave con datos distintos → **422**.
3. Si llegan dos envíos a la vez, PostgreSQL hace esperar al segundo hasta que el primero termine (la llave es `PRIMARY KEY`). Si la creación falla, el rollback también borra la llave y se puede reintentar.
4. Además, el botón se desactiva ("Guardando...") mientras espera la respuesta.
5. Las llaves de más de 24 horas se borran solas.

Código: `app/idempotency.py`; tabla: `sql/04_idempotency.sql`.

Prueba hecha el 2026-12-10 contra Neon: 5 envíos simultáneos con la misma llave crearon **1** cita (los otros 4 recibieron la respuesta repetida); 5 clics seguidos en el botón enviaron **1** POST; y un reintento después de perder la respuesta usó la misma llave y no duplicó la cita.

### PATCH /api/appointments/{id}

Modifica solo los campos enviados. También resuelve el **reto particular**, cambiar el estado:

```json
{ "status": "Completada" }
```

Si se envía `services`, la lista reemplaza a la actual (`[]` los quita todos); los servicios que ya estaban conservan su precio guardado.

Si se cambia `scheduled_at`, se revisa que ninguna otra cita ocupe esa fecha y hora (la propia cita no cuenta); si está ocupada responde **409**.

### DELETE /api/appointments/{id}

Elimina primero los servicios asociados (`appointment_services`) y luego la cita, en la misma transacción. Responde **204** sin contenido, 404 si no existe o **409** si la cita está completada (las completadas se conservan como historial). En la tabla, las citas completadas no muestran el botón de eliminar ni permiten elegir "Cancelada".

### Errores manejados

| Código | Cuándo ocurre | Respuesta |
|--------|---------------|-----------|
| 400 | La mascota, el veterinario o el servicio no existe (llave foránea) | `La mascota, el veterinario o el servicio indicado no existe` |
| 400 | El servicio no existe o está inactivo | `El servicio {id} no existe o no está activo` |
| 400 | PATCH sin campos, o con un campo obligatorio en `null` | Mensaje que indica el problema |
| 404 | No existe una cita con ese id | `Cita no encontrada` |
| 409 | Ya hay otra cita en la misma fecha y hora (POST, o PATCH que cambia `scheduled_at`) | `Ya existe una cita en esa fecha y hora.` |
| 409 | Se intenta pasar a `Cancelada` una cita completada | `No se puede cancelar una cita completada.` |
| 409 | Se intenta eliminar una cita completada | `No se puede eliminar una cita completada.` |
| 422 | Estado no permitido, motivo vacío o de más de 200 caracteres, fecha pasada al crear, servicio repetido, cantidad menor que 1, campo obligatorio ausente o `Idempotency-Key` que no es un UUID | FastAPI rechaza la petición antes de ejecutar cualquier consulta |
| 422 | Se reusa una `Idempotency-Key` con datos distintos | `La llave de idempotencia ya se usó con datos distintos` |
| 422 | `search` de más de 100 caracteres | FastAPI rechaza la petición antes de consultar la base |
| 503 | La base de datos no responde o las credenciales son incorrectas | `No se pudo conectar con la base de datos. Intenta de nuevo en unos segundos.` (el detalle técnico solo queda en el log del servidor) |

## Reportes

Cada reporte responde una pregunta de negocio. El SQL está en `app/routers/reports.py` y, documentado y listo para ejecutar en el SQL Editor de Neon, en [`sql/reportes.sql`](sql/reportes.sql) (también trae la consulta de búsqueda).

| # | Pregunta de negocio | Reporte | Técnica SQL |
|---|---------------------|---------|-------------|
| 1 | ¿Qué servicios generan mayor facturación real en el período? | Ingresos por servicio (solo citas completadas) | `SUM(quantity * unit_price)` + `GROUP BY` |
| 2 | ¿Qué mascotas activas nunca han tenido una cita, para contactar a sus dueños? | Mascotas sin citas | `LEFT JOIN` + `IS NULL` |
| 3 | ¿Cuántas citas tiene cada veterinario, incluso los que no tienen ninguna? | Citas por veterinario | `LEFT JOIN` + `COUNT` + `GROUP BY` |
| 4 | ¿Qué veterinarios superan N citas programadas o completadas? | Alta demanda | `GROUP BY` + `HAVING COUNT(...) > %s` |

Puntos clave para explicar cada consulta:

- **Ingresos por servicio (agregación):** suma `appointment_services.quantity * appointment_services.unit_price` agrupando por `services.name`. Solo incluye citas con estado `Completada`; el precio de `appointment_services` conserva el valor histórico aunque luego cambie el precio del catálogo. `?revenue_period_days=` acepta 7, 30, 90 o 0 (todas las fechas).
- **Mascotas sin citas (LEFT JOIN):** `LEFT JOIN` conserva todas las mascotas; las que no tienen citas llegan con las columnas de `appointments` en `NULL`, y `WHERE T3.id IS NULL` deja solo esas.
- **Citas por veterinario (agregación):** `COUNT(T3.id)` y no `COUNT(*)`: con `LEFT JOIN`, un veterinario sin citas tiene una fila con `NULL`; `COUNT(T3.id)` le da 0 y `COUNT(*)` le daría 1. Muestra citas totales y completadas dentro del período seleccionado (30 días por defecto; 0 incluye todas las fechas).
- **Alta demanda (HAVING):** `WHERE` filtra filas antes de agrupar (quita las canceladas); `HAVING` filtra grupos después de contar. El mínimo llega como parámetro (`?min_appointments=`, por defecto 10).

## Modelo de datos

![Modelo entidad-relación](diagramas/modelo_er.png)

### Tabla: appointments

| Campo | Tipo | Descripción |
|-------|------|-------------|
| id | INT (PK, identity) | Identificador de la cita |
| pet_id | INT (FK → pets) | Mascota atendida |
| veterinarian_id | INT (FK → veterinarians) | Veterinario asignado |
| scheduled_at | TIMESTAMP | Fecha y hora de la cita |
| reason | VARCHAR(200) | Motivo de la consulta |
| status | VARCHAR(15) | `Programada` (por defecto), `Completada` o `Cancelada` (CHECK) |
| notes | TEXT | Notas clínicas (opcional) |
| created_at | TIMESTAMP | Fecha de registro (por defecto `NOW()`) |

Los servicios de cada cita se guardan en la tabla intermedia `appointment_services` (`appointment_id`, `service_id`, `quantity`, `unit_price`).

Datos de prueba cargados por `02_seed.sql`: **180 citas** (13 programadas, 149 completadas y 18 canceladas). Las capturas muestran más porque incluyen citas creadas al probar el CRUD.

## Flujo de datos

![Flujo de usuario](diagramas/flujo_usuario.png)

### Consulta del listado

1. El usuario abre la página (`/`); `frontend/app.js` llama a `GET /api/appointments`. Al escribir en la búsqueda no vuelve a llamar a la API: filtra la lista ya cargada.
2. FastAPI valida `status` (si viene) contra los estados permitidos y que `search` no pase de 100 caracteres.
3. `get_db` abre una conexión con `vetcare_app`.
4. El router ejecuta el `SELECT ... JOIN` con el valor como parámetro (`%s`).
5. Cada fila llega como diccionario y FastAPI la valida con `AppointmentResponse` y la devuelve como JSON.
6. Al terminar la petición la conexión se cierra.
7. La página pinta la tabla (10 citas por página) y las tarjetas de resumen por estado. Los filtros de estado, fechas, veterinario, especialidad y mascota se aplican en el navegador sobre esa lista.

### Crear, editar o eliminar una cita

1. El formulario se llena con `/api/pets`, `/api/veterinarians` y `/api/services`.
2. La página valida los campos obligatorios, desactiva el botón y envía `POST` (con `Idempotency-Key`), `PATCH` o `DELETE`.
3. FastAPI valida los datos con Pydantic; al crear o cambiar la fecha, el router revisa que el horario esté libre (409 si no) y ejecuta el SQL parametrizado. En un `POST` repetido con la misma llave, devuelve la respuesta guardada sin crear otra cita.
4. Si todo sale bien se confirma la transacción (commit); si algo falla, se revierte completa (rollback).
5. La página muestra el mensaje de éxito o de error y recarga el listado.

## Capturas de pantalla

Capturas del 2026-12-11 (noche) tomadas del sitio en Render con la interfaz final (salvo donde se indica). El logo de la barra superior no aparece porque `frontend/assets/vetcare-logo.png` todavía no está en el repositorio.

### Listado de citas (página web)
Tarjetas de resumen con el total de la clínica (19 programadas, 147 completadas, 19 canceladas), pestañas de estado, búsqueda, filtros y paginación de 10 en 10. En "Todas" la cita más reciente va primero. Una cita completada no muestra el botón de eliminar.

![Listado de citas](docs/capturas/01_listado_citas.png)

### Filtro por estado: Programadas
Al elegir un estado, la cita más próxima va primero. Las tarjetas de arriba no cambian: siempre cuentan todas las citas.

![Programadas](docs/capturas/18_filtro_programadas.png)

### Búsqueda sin tildes (`gomez`)
`gomez` encuentra a `Gómez` en mascota, dueño, veterinario o motivo. 60 resultados.

![Búsqueda](docs/capturas/14_busqueda.png)

### Panel de filtros
Fechas, veterinario, especialidad y mascota. Aquí, solo Medicina general (89 citas).

![Filtros](docs/capturas/15_filtros_avanzados.png)

### Formulario de cita (crear y editar)
Mascota, veterinario, fecha (solo futura), motivo, servicios con cantidad y notas. El total se recalcula al marcar un servicio o cambiar la cantidad: aquí 1 × $ 55.000 + 2 × $ 95.000 = $ 245.000.

![Formulario de cita](docs/capturas/08_formulario_cita.png)

### Detalle de una cita con sus servicios

Cita #193 con sus cuatro servicios, el precio guardado de cada uno y el total.

![Detalle de cita](docs/capturas/09_detalle_cita.png)

### Error de validación con mensaje legible
Captura del 2026-12-08, con la interfaz anterior. Si llega un motivo de más de 200 caracteres (aquí se quitó el límite del navegador para simular que alguien se lo salta), la API responde 422 y la página lo traduce a un texto claro en lugar de `[object Object]`.

![Error legible](docs/capturas/12_error_motivo_legible.png)

### Eliminar una cita que tiene servicios
Captura del 2026-12-08, con la interfaz anterior. La cita de prueba #195 tenía un servicio asociado. La API borra primero sus filas de `appointment_services` y luego la cita, en la misma transacción.

![Cita eliminada](docs/capturas/13_borrar_cita_con_servicios.png)

### Reporte: ingresos por servicio (`SUM` + `GROUP BY`)
Últimos 30 días, solo citas completadas: $ 900.000 en 5 servicios. Gráfica de barras hecha con HTML y CSS, sin librerías.

![Ingresos por servicio](docs/capturas/16_reporte_ingresos.png)

### Reporte: mascotas sin citas (`LEFT JOIN` + `IS NULL`)
17 de 80 mascotas activas sin citas. La dona se dibuja con SVG (`createDonutChart`).

![Mascotas sin citas](docs/capturas/17_reporte_mascotas_sin_citas.png)

### Reporte: citas por veterinario (`COUNT` + `GROUP BY`)
Últimos 30 días, con citas totales, completadas y si el veterinario está activo.

![Citas por veterinario](docs/capturas/10_reporte_por_veterinario.png)

### Reporte: alta demanda (`HAVING`)
6 veterinarios con más de 10 citas; la línea punteada marca el umbral.

![Alta demanda](docs/capturas/11_reporte_alta_demanda.png)

### Documentación interactiva (Swagger, `/docs`)
Endpoints agrupados por módulo (citas, catálogos, reportes y general) y los esquemas de datos.

![Swagger](docs/capturas/02_swagger_docs.png)

### Documentación alternativa (ReDoc, `/redoc`)
Captura del Avance 1: muestra la explicación de cada JOIN, el parámetro `status` y un ejemplo de respuesta.

![ReDoc](docs/capturas/03_redoc.png)

### Filtro por estado (`/api/appointments?status=Cancelada`)
Respuesta JSON con solo las 18 citas canceladas.

![JSON filtrado](docs/capturas/04_json_filtro_cancelada.png)

### Error manejado: estado inválido (`?status=Otro`)
La API responde 422 e indica los valores permitidos.

![Error 422](docs/capturas/05_error_422_estado_invalido.png)

### Estado de la API (`/api/health`)

![Health check](docs/capturas/06_health.png)

### Servicio desplegado en Render
Captura del 2026-12-08: estado **Live** con el commit `36972e8` (versión del Avance 2), plan Free, repositorio `anyilycc-ctrl/VetCare` rama `main` y la URL pública. Abajo se ve el historial de despliegues: el del Avance 2 se hizo con **Manual Deploy** y tardó 58.5 s.

![Render Live](docs/capturas/07_render_live.png)

## Seguridad

- **Mínimo privilegio:** la aplicación se conecta con `vetcare_app` (solo SELECT, INSERT, UPDATE y DELETE; sin CREATE, ALTER, DROP ni TRUNCATE), nunca con `vetcare_admin`.
- **SQL parametrizado:** todos los valores del usuario se pasan con `%s`; ningún valor del usuario se concatena al texto del SQL, lo que evita la inyección SQL.
- **Validación de entrada:** los estados, ids, cantidades y la fecha de las citas nuevas se validan con Pydantic antes de ejecutar cualquier consulta.
- **Credenciales fuera del código:** viven en `.env` (local) o en las variables de entorno de Render. `.env` está en `.gitignore` y `.env.example` solo tiene valores de ejemplo.
- **Conexión cifrada:** `sslmode=require` en la cadena de Neon.
- **Errores sin filtrar detalles:** si falla la conexión, el cliente recibe un mensaje genérico (503) y el detalle técnico queda solo en el log.
- **CORS restringido:** con `ALLOWED_ORIGINS`, en Render solo `https://vetcare-iio3.onrender.com` puede llamar a la API desde un navegador; otros sitios son bloqueados. En local, si no se define, se permite cualquier origen para facilitar el desarrollo.

## Solución de problemas

### `RuntimeError: No se encontró la variable DATABASE_URL`
- Verifica que el archivo `.env` existe en la **raíz** del proyecto (no dentro de `app/`).
- Verifica que la línea empieza exactamente con `DATABASE_URL=`.

### `DATABASE_URL no tiene el formato esperado`
- El valor no empieza con `postgresql://`: se pegó también un comentario (`#...`) o el texto `DATABASE_URL=`. Deja solo la cadena de conexión.
- Los espacios, comillas y saltos de línea al inicio o al final se limpian solos (`app/database.py`), pero el texto que sobre en medio no.

### `missing "=" after "#"` o `invalid channel_binding value` (Render)
- Mismo origen: el valor de `DATABASE_URL` en Render tiene comentarios o líneas extra. En **Environment > Edit** déjalo en una sola línea que termine en `require` y guarda con **Save, rebuild, and deploy**.

### `password authentication failed for user 'vetcare_app'`
- La contraseña de `.env` (o de Render) no coincide con la de Neon. Copia de nuevo la cadena desde Neon > **Connect**, eligiendo el rol `vetcare_app` y la base `vetcare`.
- Después de editar `.env`, reinicia `uvicorn`: el archivo solo se lee al arrancar.

### `/api/health` responde `"database": "sin conexión"` o `/api/appointments` responde 503
- Mismo origen que el punto anterior, o el proyecto de Neon está suspendido: ábrelo en la consola de Neon para despertarlo.

### `ModuleNotFoundError: No module named 'app'`
- Ejecuta `uvicorn` desde la raíz del proyecto, no desde la carpeta `app/`.

## Pendientes

- [x] `sql/reportes.sql` con las cuatro consultas de reportes (y la de búsqueda).
- [x] Diagramas de arquitectura y de flujo con el stack real (FastAPI, Render, tabla `appointments`).
- [x] Búsqueda en SQL (`GET /api/appointments?search=`).
- [x] Capturas con el diseño actual, incluidos los reportes documentados.
- [x] Capturas nuevas con la interfaz final (listado, filtros, formulario, detalle y los cuatro reportes).
- [ ] Subir el logo `frontend/assets/vetcare-logo.png`: `index.html` lo pide y hoy responde 404.
- [ ] Decidir si una cita **cancelada** debe seguir ocupando su horario: hoy la validación de 409 no mira el estado.
- [x] Unificar el período de los reportes: ambos cuentan N días incluyendo hoy.
- [ ] Permitir editar desde el formulario las citas de mascotas inactivas (hoy el formulario solo lista mascotas activas).
- [ ] Revisar con el equipo las citas de prueba con fechas raras (#186 programada en 2021, #188, #193 y #199).

## Historial del proyecto

| Fecha | Avance |
|-------|--------|
| 2026-11-27 | Creación del repositorio |
| 2026-11-29 | Ficha del proyecto, scripts SQL del docente y diagramas (ER, arquitectura, flujo de usuario) |
| 2026-11-30 | Primer endpoint FastAPI de citas |
| 2026-12-01 | Listado con JOIN (mascota, dueño, veterinario) en `/api/appointments`; README, `.env.example` y `.gitignore`; contraseñas retiradas del script de roles |
| 2026-12-02 | Interfaz inicial de citas conectada a `GET /api/appointments` (PR #1) |
| 2026-12-02 | Frontend servido desde FastAPI y URL relativa de la API para Render |
| 2026-12-04 | **Avance 1** presentado: base de datos en Neon y primer listado |
| 2026-12-04 | Correcciones del docente: API reorganizada como el proyecto de referencia (`app/`, `routers/`, `schemas.py`), `/api/health`, manejo de errores 503, variables de entorno documentadas y capturas en este README |
| 2026-12-04 | `render.yaml` y versiones fijas en `requirements.txt`; servicio desplegado desde cero en Render (<https://vetcare-iio3.onrender.com>); limpieza y validación de `DATABASE_URL` |
| 2026-12-05 | CRUD completo de citas (GET por id, POST, PATCH y DELETE), servicios por cita y catálogos para el formulario (PR #2) |
| 2026-12-07 | Endpoint y página de reportes; formulario de cita en ventana emergente |
| 2026-12-08 | README actualizado: endpoints, preguntas de negocio, capturas y pendientes |
| 2026-12-08 | Correcciones: borrado de citas con servicios, validación del motivo, hora de Colombia y mensajes de error legibles |
| 2026-12-08 | Versión del Avance 2 desplegada en Render |
| 2026-12-09 | **Avance 2** presentado y aprobado. Observaciones del docente: aplicar el patrón de idempotencia y pulir detalles del frontend |
| 2026-12-10 | Patrón de idempotencia en `POST /api/appointments` (tabla `idempotency_keys`, botón que se desactiva al guardar) y keep-alive para Render; se borraron 13 citas duplicadas de la presentación |
| 2026-12-10 | Health check de Render cambiado a `/api` para que Neon pueda suspenderse |
| 2026-12-10 | Rediseño del frontend: citas agrupadas por día, paginación, panel de filtros y reportes con gráficas |
| 2026-12-10 | Arreglo tras el rediseño: la página no cargaba las citas; se restauraron la llave de idempotencia y los mensajes de error en español |
| 2026-12-10 | Frontend: tarjetas de resumen por estado, columna de fecha en la tabla, ordenamiento de citas según el filtro y corrección del formato de fechas |
| 2026-12-11 | Búsqueda en SQL (`?search=`), `sql/reportes.sql`, diagramas actualizados al stack real, capturas nuevas y versión en el enlace de `styles.css` |
| 2026-12-11 | Reportes: "Ingresos por servicio" (solo citas completadas, precio histórico) reemplaza a "Agenda detallada"; filtros de período en ingresos y en citas por veterinario (`?revenue_period_days=`, `?veterinarian_period_days=`), que ahora muestra también las completadas; se quitó la exportación a CSV |
| 2026-12-11 | Validación de horario: no se puede crear ni mover una cita a una fecha y hora ya ocupada (409); nombres de variables más descriptivos en el backend |
| 2026-12-11 | Las citas completadas no se pueden cancelar ni eliminar (409); mismo período de N días en los dos reportes; capturas nuevas con la interfaz final |
