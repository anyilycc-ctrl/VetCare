"""Punto de entrada de la API de VetCare.

Aquí solo se crea la aplicación, se configura CORS, se registran los
routers (uno por módulo) y se sirve el frontend. El SQL de cada módulo
vive en su router (app/routers/).
"""

import os
from contextlib import asynccontextmanager
from pathlib import Path

import psycopg
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.database import check_db
from app.keep_alive import start_keep_alive
from app.routers import appointments, catalog, reports
from app.schemas import ApiInfo, HealthResponse

API_VERSION = "1.0.0"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Al arrancar, verifica la conexión con la base de datos."""
    try:
        check_db()
        print("✅ Conexión a la base de datos verificada")
    except Exception as error:  # la API arranca igual; /api/health mostrará el fallo
        print(f"⚠️ No se pudo conectar a la base de datos: {error}")
    keep_alive_task = start_keep_alive()
    print("✅ VetCare API iniciada")
    yield
    if keep_alive_task:
        keep_alive_task.cancel()


# Crear la aplicación FastAPI
app = FastAPI(
    title="VetCare API",
    description=(
        "API REST de la clínica veterinaria VetCare (Bases de Datos I, grupo 2). "
        "Módulo de citas (`appointments`) con SQL escrito a mano y parametrizado "
        "sobre PostgreSQL en Neon, sin ORM."
    ),
    version=API_VERSION,
    lifespan=lifespan,
)

# CORS: permite que el frontend (otro origen) llame a esta API desde el navegador.
# Los orígenes permitidos se leen de la variable de entorno ALLOWED_ORIGINS
# (separados por coma). Si no existe, se usa "*" (cualquier origen).
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "*").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Registrar los routers (uno por módulo)
app.include_router(appointments.router)
app.include_router(catalog.router)
app.include_router(reports.router)


@app.exception_handler(psycopg.OperationalError)
def database_unavailable(request: Request, error: psycopg.OperationalError):
    """Si la base de datos no responde, devuelve 503 con un mensaje claro
    en lugar de un 500 genérico (el detalle técnico queda solo en el log)."""
    print(f"⚠️ Error de conexión a la base de datos: {error}")
    return JSONResponse(
        status_code=503,
        content={"detail": "No se pudo conectar con la base de datos. Intenta de nuevo en unos segundos."},
    )


@app.get("/api", response_model=ApiInfo, tags=["General"])
def root():
    """Confirma que la API está encendida e indica dónde está la documentación."""
    return {
        "message": "API de VetCare funcionando",
        "version": API_VERSION,
        "docs": "/docs",
    }


@app.get("/api/health", response_model=HealthResponse, tags=["General"])
def health_check():
    """Estado de la API y de la conexión con la base de datos."""
    try:
        database = "conectada" if check_db() else "sin respuesta"
    except Exception:
        database = "sin conexión"
    return {"status": "ok", "database": database}


# El frontend (frontend/index.html, app.js, styles.css) se sirve desde la raíz "/".
# Así en Render hay un solo servicio y una sola URL para la página y la API.
# Va al final para que las rutas /api/... de arriba tengan prioridad.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
