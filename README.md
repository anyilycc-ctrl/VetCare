# VetCare - Módulo de citas

Proyecto final de Bases de Datos I (BDI-GB), **grupo 2**.
Aplicación web para gestionar una clínica veterinaria. Nuestro módulo es el CRUD de la tabla **`appointments`** (citas), con SQL escrito a mano y parametrizado sobre PostgreSQL en Neon, **sin ORM**.

## Integrantes

| Nombre | Rol / parte |
|--------|-------------|
| _(nombre 1)_ | _(por definir)_ |
| _(nombre 2)_ | _(por definir)_ |
| _(nombre 3)_ | _(por definir)_ |

## Tabla asignada y reto

- **Tabla:** `appointments`
- **El listado muestra (JOIN):** mascota, dueño y veterinario
- **Reto particular:** cambiar el estado de la cita (`Programada`, `Completada`, `Cancelada`)

## Tecnologías

- Base de datos: PostgreSQL 16 en [Neon](https://neon.tech)
- Backend: Python + FastAPI + psycopg 3 (con autorización del docente en lugar de Node.js + Express)
- Frontend: HTML, CSS y JavaScript (lo sirve el mismo backend en `/`)
- Despliegue del backend: Render

## Estructura del repositorio

```
backend/
  main.py        Rutas de la API y su SQL
  db.py          Conexión a la base de datos
frontend/        Página web (index.html, app.js, styles.css)
content/scripts/ Scripts SQL del docente (roles, esquema, datos, permisos)
diagramas/       Modelo ER, arquitectura y flujo de usuario
sql/             crud.sql y reportes.sql _(pendiente)_
requirements.txt Dependencias de Python
.env.example     Plantilla de la configuración (sin claves reales)
```

## Cómo ejecutar el proyecto

### 1. Base de datos en Neon

1. Crea un proyecto en Neon.
2. En el SQL Editor, sobre la base `neondb`, **cambia las contraseñas** de `content/scripts/00_database_roles.sql` y ejecútalo.
3. Cambia a la base `vetcare` y ejecuta, en este orden: `01_schema.sql`, `02_seed.sql` y `03_permissions.sql`.
4. Conéctate como `vetcare_app` y verifica: `SELECT COUNT(*) FROM pets;` debe devolver **85**.

> No vuelvas a ejecutar `00_database_roles.sql` con datos que quieras conservar: empieza con `DROP DATABASE`.

### 2. Backend en tu computador

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate      Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # Windows: copy .env.example .env
# Edita .env y pon la cadena de conexión de vetcare_app
uvicorn backend.main:app --reload
```

Se ejecuta desde la **raíz** del proyecto (no desde `backend/`). La página queda en <http://127.0.0.1:8000/> y la documentación interactiva en <http://127.0.0.1:8000/docs>.

### 3. Despliegue en Render

1. Render > New > **Web Service** > conecta este repositorio, rama `main`.
2. Language: `Python 3`.
3. Build Command: `pip install -r requirements.txt`
4. Start Command: `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
5. En Environment agrega `DATABASE_URL` con la cadena de `vetcare_app`.
6. Prueba `https://<tu-servicio>.onrender.com/` (la página), `/api/appointments` (los datos) y `/docs`.

En el plan gratis el servicio se duerme tras 15 minutos sin uso y tarda cerca de un minuto en despertar.

## Endpoints

| Método | Ruta | SQL que ejecuta | Estado |
|--------|------|-----------------|--------|
| GET | `/api` | (ninguno: confirma que la API está encendida) | Listo |
| GET | `/api/appointments` | `SELECT ... JOIN` (filtro opcional `?status=`) | Listo |
| GET | `/api/appointments/{id}` | `SELECT ... WHERE id = %s` | Pendiente |
| POST | `/api/appointments` | `INSERT ... VALUES (%s, ...)` | Pendiente |
| PUT | `/api/appointments/{id}` | `UPDATE ... WHERE id = %s` | Pendiente |
| DELETE | `/api/appointments/{id}` | `DELETE ... WHERE id = %s` | Pendiente |
| PATCH | `/api/appointments/{id}/status` | `UPDATE ... SET status = %s` | Pendiente |

Todas las consultas usan parámetros (`%s`); ningún valor del usuario se concatena al texto del SQL.

## Seguridad

- La aplicación se conecta con `vetcare_app` (mínimo privilegio: sin CREATE, ALTER, DROP ni TRUNCATE), nunca con `vetcare_admin`.
- Las credenciales viven en `.env` (local) o en las variables de entorno de Render. El archivo `.env` está en `.gitignore`.

## Capturas de pantalla

_(Agregar aquí: listado de citas, formulario, cambio de estado, reportes y un error manejado.)_
