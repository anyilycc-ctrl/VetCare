"""Rutas del módulo de citas (tabla `appointments`).

Todo el SQL se escribe a mano y con parámetros (%s), sin ORM.
Los valores que llegan del usuario NUNCA se concatenan al texto del SQL:
viajan aparte y la base de datos no los ejecuta como código.
"""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from psycopg.errors import ForeignKeyViolation

from app.database import get_db
from app.schemas import (
    AppointmentCreate,
    AppointmentResponse,
    AppointmentStatus,
    AppointmentUpdate,
)

router = APIRouter(prefix="/api/appointments", tags=["Citas (appointments)"])

BASE_APPOINTMENT_SELECT_QUERY = """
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


@router.get("", response_model=List[AppointmentResponse])
def list_appointments(
    status_filter: Optional[AppointmentStatus] = Query(
        default=None,
        alias="status",
        description="Filtra por estado: Programada, Completada o Cancelada"
    ),
    db_connection=Depends(get_db),
):
    """Lista las citas con nombres legibles usando alias T1..T5."""
    sql_query = BASE_APPOINTMENT_SELECT_QUERY
    query_params = []

    if status_filter:
        sql_query += " WHERE T1.status = %s"
        query_params.append(status_filter)

    sql_query += " ORDER BY T1.scheduled_at DESC, T1.id DESC;"

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(sql_query, query_params)
        appointments_list = db_cursor.fetchall()
        return appointments_list


@router.get("/{appointment_id}", response_model=AppointmentResponse)
def get_appointment(
    appointment_id: int = Path(..., gt=0, description="ID de la cita"),
    db_connection=Depends(get_db),
):
    """Obtiene una cita por su ID con nombres legibles."""
    sql_query = f"{BASE_APPOINTMENT_SELECT_QUERY} WHERE T1.id = %s;"
    query_params = [appointment_id]

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(sql_query, query_params)
        appointment_record = db_cursor.fetchone()

        if not appointment_record:
            raise HTTPException(status_code=404, detail="Cita no encontrada")

        return appointment_record


@router.post("", response_model=AppointmentResponse, status_code=201)
def create_appointment(
    appointment_payload: AppointmentCreate,
    db_connection=Depends(get_db),
):
    """Crea una cita en vetcare.appointments y devuelve el registro completo."""
    insert_sql_query = """
        INSERT INTO vetcare.appointments (
            pet_id,
            veterinarian_id,
            scheduled_at,
            reason,
            status,
            notes
        )
        VALUES (%s, %s, %s, %s, %s, %s)
        RETURNING id;
    """
    insert_params = [
        appointment_payload.pet_id,
        appointment_payload.veterinarian_id,
        appointment_payload.scheduled_at,
        appointment_payload.reason,
        appointment_payload.status,
        appointment_payload.notes,
    ]
    created_appointment_query = f"{BASE_APPOINTMENT_SELECT_QUERY} WHERE T1.id = %s;"

    try:
        with db_connection.cursor() as db_cursor:
            db_cursor.execute(insert_sql_query, insert_params)
            inserted_row = db_cursor.fetchone()
            created_appointment_id = inserted_row["id"]

            db_cursor.execute(created_appointment_query, [created_appointment_id])
            created_appointment = db_cursor.fetchone()
            return created_appointment
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=400,
            detail="La mascota (pet_id) o el veterinario (veterinarian_id) no existe",
        )


@router.patch("/{appointment_id}", response_model=AppointmentResponse)
def update_appointment(
    appointment_update_payload: AppointmentUpdate,
    appointment_id: int = Path(..., gt=0, description="ID de la cita"),
    db_connection=Depends(get_db),
):
    """Actualiza campos de una cita con SQL explícito y parametrizado."""
    update_sql_query = """
        UPDATE vetcare.appointments T1
        SET
            pet_id = COALESCE(%s, T1.pet_id),
            veterinarian_id = COALESCE(%s, T1.veterinarian_id),
            scheduled_at = COALESCE(%s, T1.scheduled_at),
            reason = COALESCE(%s, T1.reason),
            status = COALESCE(%s, T1.status),
            notes = COALESCE(%s, T1.notes)
        WHERE T1.id = %s
        RETURNING T1.id;
    """
    update_params = [
        appointment_update_payload.pet_id,
        appointment_update_payload.veterinarian_id,
        appointment_update_payload.scheduled_at,
        appointment_update_payload.reason,
        appointment_update_payload.status,
        appointment_update_payload.notes,
        appointment_id,
    ]
    updated_appointment_query = f"{BASE_APPOINTMENT_SELECT_QUERY} WHERE T1.id = %s;"

    try:
        with db_connection.cursor() as db_cursor:
            db_cursor.execute(update_sql_query, update_params)
            updated_row = db_cursor.fetchone()

            if not updated_row:
                raise HTTPException(status_code=404, detail="Cita no encontrada")

            db_cursor.execute(updated_appointment_query, [appointment_id])
            updated_appointment = db_cursor.fetchone()
            return updated_appointment
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=400,
            detail="La mascota (pet_id) o el veterinario (veterinarian_id) no existe",
        )


@router.delete("/{appointment_id}", status_code=204)
def delete_appointment(
    appointment_id: int = Path(..., gt=0, description="ID de la cita"),
    db_connection=Depends(get_db),
):
    """Elimina una cita por su ID."""
    delete_sql_query = "DELETE FROM vetcare.appointments WHERE id = %s RETURNING id;"
    delete_params = [appointment_id]

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(delete_sql_query, delete_params)
        deleted_row = db_cursor.fetchone()

        if not deleted_row:
            raise HTTPException(status_code=404, detail="Cita no encontrada")