"""Rutas del módulo de citas y su relación con servicios.

Cada cita se guarda en `appointments`; mascota, dueño, veterinario y
especialidad se leen de sus tablas relacionadas. Los servicios se guardan
en la tabla intermedia `appointment_services`.

El SQL se escribe a mano, usa alias T1, T2, etc., y parametriza los valores
del usuario con %s para que no se interpreten como parte de la consulta.
"""

import unicodedata
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query
from psycopg.errors import ForeignKeyViolation

from app.database import get_db
from app.idempotency import (
    claim_idempotency_key,
    request_fingerprint,
    save_idempotent_response,
)
from app.schemas import (
    AppointmentCreate,
    AppointmentResponse,
    AppointmentServiceInput,
    AppointmentStatus,
    AppointmentUpdate,
)

router = APIRouter(prefix="/api/appointments", tags=["Citas (appointments)"])

BASE_APPOINTMENT_SELECT_QUERY = """
    SELECT
        T1.id,
        T1.pet_id,
        T1.veterinarian_id,
        T1.scheduled_at,
        T1.reason,
        T1.status,
        T1.notes,
        T2.name AS pet_name,
        CONCAT(T3.first_name, ' ', T3.last_name) AS owner_name,
        CONCAT(T4.first_name, ' ', T4.last_name) AS veterinarian_name,
        T5.name AS specialty_name,
        COALESCE(
            (
                -- La subconsulta devuelve los servicios de esta cita como una lista JSON.
                SELECT json_agg(
                    json_build_object(
                        'service_id', T7.id,
                        'name', T7.name,
                        'quantity', T6.quantity,
                        'unit_price', T6.unit_price::text
                    ) ORDER BY T7.name
                )
                FROM vetcare.appointment_services T6
                INNER JOIN vetcare.services T7 ON T6.service_id = T7.id
                WHERE T6.appointment_id = T1.id
            ),
            '[]'::json
        ) AS services
    FROM vetcare.appointments T1
    INNER JOIN vetcare.pets T2          ON T1.pet_id = T2.id
    INNER JOIN vetcare.clients T3       ON T2.client_id = T3.id
    INNER JOIN vetcare.veterinarians T4 ON T1.veterinarian_id = T4.id
    INNER JOIN vetcare.specialties T5   ON T4.specialty_id = T5.id
"""


# Letras con tilde y su versión sin tilde, para que "ramirez" encuentre "Ramírez".
# Es texto fijo del código (no del usuario), por eso puede ir dentro del SQL.
ACCENTS_SQL = "'áéíóúüñ', 'aeiouun'"


def ensure_appointment_slot_available(
    db_cursor,
    appointment_datetime,
    excluded_appointment_id=None,
):
    """Rechaza otra cita registrada en la misma fecha y hora."""
    slot_availability_query = """
        SELECT EXISTS (
            SELECT 1
            FROM vetcare.appointments
            WHERE scheduled_at = %s
    """
    query_params = [appointment_datetime]
    if excluded_appointment_id is not None:
        # La condición SQL es fija; el ID excluido sigue enviándose como parámetro.
        slot_availability_query += " AND id <> %s"
        query_params.append(excluded_appointment_id)
    slot_availability_query += ") AS occupied;"

    db_cursor.execute(slot_availability_query, query_params)
    if db_cursor.fetchone()["occupied"]:
        raise HTTPException(
            status_code=409,
            detail="Ya existe una cita en esa fecha y hora.",
        )


def normalize_search_text(search_text: Optional[str]) -> str:
    """Quita espacios sobrantes, pasa a minúsculas y quita las tildes."""
    if not search_text:
        return ""
    without_accents = "".join(
        character
        for character in unicodedata.normalize("NFD", search_text.strip().lower())
        if unicodedata.category(character) != "Mn"
    )
    return " ".join(without_accents.split())


def escape_like(search_text: str) -> str:
    """Escapa % y _ para que el usuario los busque como texto y no como comodines."""
    return search_text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def sync_appointment_services(
    db_cursor,
    appointment_id: int,
    services: List[AppointmentServiceInput],
):
    """Sincroniza la lista de servicios de una cita con la tabla intermedia.

    Quita asociaciones que ya no están seleccionadas, agrega las nuevas con
    el precio actual del catálogo y solo cambia la cantidad de las existentes
    para conservar el precio que ya se había guardado.
    """
    service_ids = [service.service_id for service in services]

    if service_ids:
        # Los marcadores se generan según la cantidad de IDs; los IDs siguen parametrizados.
        placeholders = ", ".join(["%s"] * len(service_ids))
        db_cursor.execute(
            f"""
                DELETE FROM vetcare.appointment_services
                WHERE appointment_id = %s
                  AND service_id NOT IN ({placeholders});
            """,
            [appointment_id, *service_ids],
        )
    else:
        db_cursor.execute(
            "DELETE FROM vetcare.appointment_services WHERE appointment_id = %s;",
            [appointment_id],
        )

    for service in services:
        db_cursor.execute(
            """
                INSERT INTO vetcare.appointment_services (
                    appointment_id,
                    service_id,
                    quantity,
                    unit_price
                )
                SELECT %s, T1.id, %s, T1.price
                FROM vetcare.services T1
                WHERE T1.id = %s
                  AND (
                      T1.is_active = TRUE
                      OR EXISTS (
                          SELECT 1
                          FROM vetcare.appointment_services T2
                          WHERE T2.appointment_id = %s
                            AND T2.service_id = T1.id
                      )
                  )
                ON CONFLICT (appointment_id, service_id)
                DO UPDATE SET quantity = EXCLUDED.quantity
                RETURNING service_id;
            """,
            [appointment_id, service.quantity, service.service_id, appointment_id],
        )
        if not db_cursor.fetchone():
            raise HTTPException(
                status_code=400,
                detail=f"El servicio {service.service_id} no existe o no está activo",
            )


@router.get("", response_model=List[AppointmentResponse])
def list_appointments(
    status_filter: Optional[AppointmentStatus] = Query(
        default=None,
        alias="status",
        description="Filtra por estado: Programada, Completada o Cancelada"
    ),
    search: Optional[str] = Query(
        default=None,
        max_length=100,
        description="Busca por mascota, dueño, veterinario o motivo (sin importar mayúsculas ni tildes)",
    ),
    db_connection=Depends(get_db),
):
    """Lista citas; `status` filtra por estado y `search` busca por texto."""
    sql_query = BASE_APPOINTMENT_SELECT_QUERY
    conditions = []
    query_params = []

    # Solo se agregan fragmentos SQL fijos; los valores del usuario van en query_params.
    if status_filter:
        conditions.append("T1.status = %s")
        query_params.append(status_filter)

    search_text = normalize_search_text(search)
    if search_text:
        # Se juntan los textos de la cita en uno solo, en minúsculas y sin tildes,
        # y se busca el patrón con LIKE. El texto del usuario va como parámetro.
        conditions.append(
            f"TRANSLATE(LOWER(CONCAT_WS(' ', T2.name, T3.first_name, T3.last_name,"
            f" T4.first_name, T4.last_name, T1.reason)), {ACCENTS_SQL}) LIKE %s ESCAPE '\\'"
        )
        query_params.append(f"%{escape_like(search_text)}%")

    if conditions:
        sql_query += " WHERE " + " AND ".join(conditions)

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
    """Busca una cita por ID y responde 404 cuando no existe."""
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
    idempotency_key: Optional[UUID] = Header(
        default=None,
        alias="Idempotency-Key",
        description=(
            "UUID único por intento de guardar. Si el mismo POST llega varias "
            "veces con esta llave, la cita se crea una sola vez y los reenvíos "
            "reciben la misma respuesta (header Idempotent-Replayed: true)."
        ),
    ),
    db_connection=Depends(get_db),
):
    """Crea la cita y sus servicios dentro de la misma transacción.

    Al final vuelve a consultar los datos relacionados para responder con el
    mismo formato que usa el listado. Con `Idempotency-Key`, la llave se
    registra en esa misma transacción (ver app/idempotency.py).
    """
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
            if idempotency_key:
                previous_response = claim_idempotency_key(
                    db_cursor,
                    idempotency_key,
                    "POST",
                    router.prefix,
                    request_fingerprint(appointment_payload),
                )
                if previous_response:
                    return previous_response

            ensure_appointment_slot_available(
                db_cursor,
                appointment_payload.scheduled_at,
            )
            db_cursor.execute(insert_sql_query, insert_params)
            inserted_row = db_cursor.fetchone()
            created_appointment_id = inserted_row["id"]

            sync_appointment_services(
                db_cursor,
                created_appointment_id,
                appointment_payload.services,
            )

            db_cursor.execute(created_appointment_query, [created_appointment_id])
            created_appointment = db_cursor.fetchone()

            if idempotency_key:
                save_idempotent_response(
                    db_cursor,
                    idempotency_key,
                    201,
                    AppointmentResponse.model_validate(created_appointment),
                )

            return created_appointment
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=400,
            detail="La mascota, el veterinario o el servicio indicado no existe",
        )


@router.patch("/{appointment_id}", response_model=AppointmentResponse)
def update_appointment(
    appointment_update_payload: AppointmentUpdate,
    appointment_id: int = Path(..., gt=0, description="ID de la cita"),
    db_connection=Depends(get_db),
):
    """Actualiza solo los campos enviados en PATCH.

    `notes: null` limpia las notas. Si se envía `services`, la lista reemplaza
    las asociaciones actuales; una lista vacía las elimina todas.
    Una cita completada no puede cambiarse a Cancelada.
    """
    provided_fields = appointment_update_payload.model_fields_set

    if not provided_fields:
        raise HTTPException(
            status_code=400,
            detail="Debes enviar al menos un campo para actualizar",
        )

    set_clauses = []
    update_params = []

    # Los nombres de columna vienen de este mapa fijo; los valores del usuario
    # siempre se envían aparte como parámetros (%s).
    field_to_column_map = {
        "pet_id": "pet_id",
        "veterinarian_id": "veterinarian_id",
        "scheduled_at": "scheduled_at",
        "reason": "reason",
        "status": "status",
        "notes": "notes",
    }

    for field_name, column_name in field_to_column_map.items():
        if field_name in provided_fields:
            field_value = getattr(appointment_update_payload, field_name)
            if field_name != "notes" and field_value is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"El campo '{field_name}' no puede ser nulo",
                )
            set_clauses.append(f"{column_name} = %s")
            update_params.append(field_value)

    updated_appointment_query = f"{BASE_APPOINTMENT_SELECT_QUERY} WHERE T1.id = %s;"
    appointment_status_query = """
        SELECT status
        FROM vetcare.appointments
        WHERE id = %s
        FOR UPDATE;
    """

    try:
        with db_connection.cursor() as db_cursor:
            db_cursor.execute(appointment_status_query, [appointment_id])
            existing_appointment = db_cursor.fetchone()
            if not existing_appointment:
                raise HTTPException(status_code=404, detail="Cita no encontrada")

            if (
                existing_appointment["status"] == "Completada"
                and "status" in provided_fields
                and appointment_update_payload.status == "Cancelada"
            ):
                raise HTTPException(
                    status_code=409,
                    detail="No se puede cancelar una cita completada.",
                )

            if set_clauses:
                if "scheduled_at" in provided_fields:
                    ensure_appointment_slot_available(
                        db_cursor,
                        appointment_update_payload.scheduled_at,
                        excluded_appointment_id=appointment_id,
                    )

                set_clause_sql = ",\n            ".join(set_clauses)
                update_sql_query = f"""
                    UPDATE vetcare.appointments T1
                    SET
                        {set_clause_sql}
                    WHERE T1.id = %s
                    RETURNING T1.id;
                """
                update_params.append(appointment_id)
                db_cursor.execute(update_sql_query, update_params)
                updated_row = db_cursor.fetchone()
            else:
                updated_row = existing_appointment

            if "services" in provided_fields:
                if appointment_update_payload.services is None:
                    raise HTTPException(
                        status_code=400,
                        detail="El campo 'services' no puede ser nulo; envía [] para quitar los servicios",
                    )
                sync_appointment_services(
                    db_cursor,
                    appointment_id,
                    appointment_update_payload.services,
                )

            db_cursor.execute(updated_appointment_query, [appointment_id])
            updated_appointment = db_cursor.fetchone()
            return updated_appointment
    except ForeignKeyViolation:
        raise HTTPException(
            status_code=400,
            detail="La mascota, el veterinario o el servicio indicado no existe",
        )


@router.delete("/{appointment_id}", status_code=204)
def delete_appointment(
    appointment_id: int = Path(..., gt=0, description="ID de la cita"),
    db_connection=Depends(get_db),
):
    """Elimina una cita no completada y sus servicios asociados.

    Primero se borran las filas de `appointment_services`, porque su llave
    foránea impide borrar una cita que todavía tiene servicios. Los dos DELETE
    van en la misma transacción: se aplican ambos o ninguno. Las citas
    completadas se protegen y responden 409 en lugar de eliminarse.
    """
    appointment_status_query = """
        SELECT status
        FROM vetcare.appointments
        WHERE id = %s
        FOR UPDATE;
    """
    delete_services_sql_query = (
        "DELETE FROM vetcare.appointment_services WHERE appointment_id = %s;"
    )
    delete_sql_query = "DELETE FROM vetcare.appointments WHERE id = %s RETURNING id;"
    delete_params = [appointment_id]

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(appointment_status_query, delete_params)
        existing_appointment = db_cursor.fetchone()
        if not existing_appointment:
            raise HTTPException(status_code=404, detail="Cita no encontrada")
        if existing_appointment["status"] == "Completada":
            raise HTTPException(
                status_code=409,
                detail="No se puede eliminar una cita completada.",
            )

        db_cursor.execute(delete_services_sql_query, delete_params)
        db_cursor.execute(delete_sql_query, delete_params)
        deleted_row = db_cursor.fetchone()
        if not deleted_row:
            raise HTTPException(status_code=404, detail="Cita no encontrada")