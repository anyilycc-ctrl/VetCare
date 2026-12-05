"""Consultas de catálogo usadas para llenar los selectores de citas.

Estas rutas solo leen registros activos; no crean ni editan mascotas,
veterinarios o servicios.
"""

from typing import List

from fastapi import APIRouter, Depends

from app.database import get_db
from app.schemas import PetOption, ServiceOption, VeterinarianOption

router = APIRouter(prefix="/api", tags=["Catálogos"])


@router.get("/pets", response_model=List[PetOption])
def list_active_pets(db_connection=Depends(get_db)):
    """Devuelve ID, nombre de mascota y responsable para el formulario."""
    sql_query = """
        SELECT
            T1.id,
            T1.name,
            CONCAT(T2.first_name, ' ', T2.last_name) AS owner_name
        FROM vetcare.pets T1
        INNER JOIN vetcare.clients T2 ON T1.client_id = T2.id
        WHERE T1.is_active = TRUE
        ORDER BY T1.name, T1.id;
    """

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(sql_query)
        return db_cursor.fetchall()


@router.get("/veterinarians", response_model=List[VeterinarianOption])
def list_active_veterinarians(db_connection=Depends(get_db)):
    """Devuelve ID, nombre completo y especialidad del veterinario."""
    sql_query = """
        SELECT
            T1.id,
            CONCAT(T1.first_name, ' ', T1.last_name) AS name,
            T2.name AS specialty_name
        FROM vetcare.veterinarians T1
        INNER JOIN vetcare.specialties T2 ON T1.specialty_id = T2.id
        WHERE T1.is_active = TRUE
        ORDER BY T1.first_name, T1.last_name, T1.id;
    """

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(sql_query)
        return db_cursor.fetchall()


@router.get("/services", response_model=List[ServiceOption])
def list_active_services(db_connection=Depends(get_db)):
    """Devuelve servicios activos y su precio actual para asociarlos a citas."""
    sql_query = """
        SELECT
            T1.id,
            T1.name,
            T1.price
        FROM vetcare.services T1
        WHERE T1.is_active = TRUE
        ORDER BY T1.name, T1.id;
    """

    with db_connection.cursor() as db_cursor:
        db_cursor.execute(sql_query)
        return db_cursor.fetchall()
