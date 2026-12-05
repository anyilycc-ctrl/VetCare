"""Rutas del módulo de citas (tabla `appointments`).

Todo el SQL se escribe a mano y con parámetros (%s), sin ORM.
Los valores que llegan del usuario NUNCA se concatenan al texto del SQL:
viajan aparte y la base de datos no los ejecuta como código.
"""

from typing import List, Optional

from fastapi import APIRouter, Depends, Query

from app.database import get_db
from app.schemas import AppointmentResponse, AppointmentStatus

router = APIRouter(prefix="/api/appointments", tags=["Citas (appointments)"])


@router.get("", response_model=List[AppointmentResponse])
def list_appointments(
    status: Optional[AppointmentStatus] = Query(
        default=None, description="Filtra por estado: Programada, Completada o Cancelada"
    ),
    conn=Depends(get_db),
):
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

    with conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()
