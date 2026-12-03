"""API REST de VetCare - módulo de citas (tabla `appointments`).

Todo el SQL se escribe a mano y con parámetros (%s), sin ORM.
Los valores que llegan del usuario NUNCA se concatenan al texto del SQL:
viajan aparte y la base de datos no los ejecuta como código.
"""

from pathlib import Path
from typing import Literal

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.db import get_connection

app = FastAPI(title="VetCare API")

# CORS: permite que el frontend (otro origen) llame a esta API desde el navegador.
# "*" sirve mientras desarrollamos; al final se puede limitar al dominio del frontend.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Estados permitidos: son los mismos del CHECK de la tabla appointments.
# Si llega otro valor, FastAPI responde 422 sin tocar la base de datos.
AppointmentStatus = Literal["Programada", "Completada", "Cancelada"]


@app.get("/api")
def root():
    """Ruta de prueba: confirma que la API está encendida."""
    return {"message": "API de VetCare funcionando"}


@app.get("/api/appointments")
def list_appointments(status: AppointmentStatus | None = Query(default=None)):
    """Lista las citas con nombres legibles (no solo ids).

    Parámetro opcional ?status=Programada|Completada|Cancelada para filtrar.

    Por qué cada JOIN (todos INNER JOIN: una cita siempre tiene mascota y
    veterinario porque esas columnas son NOT NULL):
      T1 appointments    -> tabla principal del CRUD.
      T2 pets            -> la cita guarda pet_id; une para mostrar el nombre.
      T3 clients         -> la cita NO guarda al dueño; se llega por
                            pets.client_id (cita -> mascota -> dueño).
      T4 veterinarians   -> la cita guarda veterinarian_id.
      T5 specialties     -> el veterinario guarda specialty_id.
    """
    sql = """
        SELECT
            T1.id,
            T1.scheduled_at,
            T1.reason,
            T1.status,
            T1.notes,
            T2.name AS pet_name,
            CONCAT(T3.first_name, ' ', T3.last_name) AS owner_name,
            CONCAT(T4.first_name, ' ', T4.last_name) AS veterinarian_name,
            T5.name AS specialty_name
        FROM vetcare.appointments T1
        INNER JOIN vetcare.pets T2          ON T1.pet_id = T2.id
        INNER JOIN vetcare.clients T3       ON T2.client_id = T3.id
        INNER JOIN vetcare.veterinarians T4 ON T1.veterinarian_id = T4.id
        INNER JOIN vetcare.specialties T5   ON T4.specialty_id = T5.id
    """
    params = []

    # Filtro opcional: el texto del WHERE es fijo; el valor va como parámetro (%s).
    if status:
        sql += " WHERE T1.status = %s"
        params.append(status)

    # Más recientes primero; el id desempata citas a la misma hora.
    sql += " ORDER BY T1.scheduled_at DESC, T1.id DESC;"

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()


# El frontend (frontend/index.html, app.js, styles.css) se sirve desde la raíz "/".
# Así en Render hay un solo servicio y una sola URL para la página y la API.
# Va al final para que las rutas /api/... de arriba tengan prioridad.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
