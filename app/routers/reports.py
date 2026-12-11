"""Reportes de la clínica: cuatro consultas SQL de solo lectura.

Sigue el mismo estilo del resto del backend: SQL escrito a mano, alias
T1, T2, etc., y valores del usuario parametrizados con %s.
"""

from fastapi import APIRouter, Depends, Query

from app.database import get_db

router = APIRouter(prefix="/api/reports", tags=["Reportes"])

# 1. Ingresos por servicio: suma del precio histórico por cantidad.
SERVICE_REVENUE_QUERY = """
    SELECT
        T3.name AS service_name,
        SUM(T1.quantity * T1.unit_price) AS revenue,
        SUM(T1.quantity) AS units,
        COUNT(DISTINCT T2.id) AS appointment_count
    FROM vetcare.appointment_services T1
    INNER JOIN vetcare.appointments T2 ON T1.appointment_id = T2.id
    INNER JOIN vetcare.services T3 ON T1.service_id = T3.id
    WHERE T2.status = 'Completada'
      AND (
          %s = 0
          OR (
              T2.scheduled_at >= CURRENT_DATE - ((%s - 1) * INTERVAL '1 day')
              AND T2.scheduled_at < CURRENT_DATE + INTERVAL '1 day'
          )
      )
    GROUP BY T3.id, T3.name
    ORDER BY revenue DESC, T3.name;
"""

# 2. Mascotas activas sin citas: LEFT JOIN y se dejan las que no cruzan.
PETS_WITHOUT_APPOINTMENTS_QUERY = """
    SELECT
        T1.name AS pet_name,
        CONCAT(T2.first_name, ' ', T2.last_name) AS owner_name,
        T2.phone
    FROM vetcare.pets T1
    INNER JOIN vetcare.clients T2      ON T1.client_id = T2.id
    LEFT JOIN vetcare.appointments T3  ON T3.pet_id = T1.id
    WHERE T1.is_active = TRUE
      AND T3.id IS NULL
    ORDER BY T1.name, T1.id;
"""

# 3. Citas por veterinario: actividad en el período seleccionado.
# Se cuenta hoy como el primer día para que el rango incluya exactamente N días.
BY_VETERINARIAN_QUERY = """
    SELECT
        CONCAT(T1.first_name, ' ', T1.last_name) AS veterinarian_name,
        T2.name AS specialty_name,
        COUNT(T3.id) AS total,
        COUNT(T3.id) FILTER (WHERE T3.status = 'Completada') AS completed,
        T1.is_active
    FROM vetcare.veterinarians T1
    INNER JOIN vetcare.specialties T2  ON T1.specialty_id = T2.id
    LEFT JOIN vetcare.appointments T3
        ON T3.veterinarian_id = T1.id
       AND (
            %s = 0
            OR (
                T3.scheduled_at >= CURRENT_DATE - ((%s - 1) * INTERVAL '1 day')
                AND T3.scheduled_at < CURRENT_DATE + INTERVAL '1 day'
            )
       )
    GROUP BY T1.id, T1.first_name, T1.last_name, T1.is_active, T2.name
    ORDER BY total DESC, veterinarian_name;
"""

# 4. Alta demanda: HAVING sobre las citas programadas o completadas.
HIGH_DEMAND_QUERY = """
    SELECT
        CONCAT(T1.first_name, ' ', T1.last_name) AS veterinarian_name,
        T2.name AS specialty_name,
        COUNT(T3.id) AS total
    FROM vetcare.veterinarians T1
    INNER JOIN vetcare.specialties T2   ON T1.specialty_id = T2.id
    INNER JOIN vetcare.appointments T3  ON T3.veterinarian_id = T1.id
    WHERE T3.status IN ('Programada', 'Completada')
    GROUP BY T1.id, T1.first_name, T1.last_name, T2.name
    HAVING COUNT(T3.id) > %s
    ORDER BY total DESC, veterinarian_name;
"""


@router.get("")
def get_reports(
    min_appointments: int = Query(default=10, ge=0, description="Mínimo para alta demanda"),
    revenue_period_days: int = Query(
        default=30,
        ge=0,
        le=3650,
        description="Período del reporte de ingresos en días; 0 incluye todas las fechas",
    ),
    veterinarian_period_days: int = Query(
        default=30,
        ge=0,
        le=3650,
        description="Período del reporte por veterinario en días; 0 incluye todas las fechas",
    ),
    db_connection=Depends(get_db),
):
    """Devuelve los cuatro reportes en una sola respuesta."""
    with db_connection.cursor() as db_cursor:
        db_cursor.execute(
            SERVICE_REVENUE_QUERY,
            [revenue_period_days, revenue_period_days],
        )
        service_revenue = db_cursor.fetchall()
        db_cursor.execute(PETS_WITHOUT_APPOINTMENTS_QUERY)
        pets_without_appointments = db_cursor.fetchall()
        db_cursor.execute(
            BY_VETERINARIAN_QUERY,
            [veterinarian_period_days, veterinarian_period_days],
        )
        by_veterinarian = db_cursor.fetchall()
        db_cursor.execute(HIGH_DEMAND_QUERY, [min_appointments])
        high_demand = db_cursor.fetchall()

    return {
        "service_revenue": service_revenue,
        "pets_without_appointments": pets_without_appointments,
        "by_veterinarian": by_veterinarian,
        "high_demand": high_demand,
    }
