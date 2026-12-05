"""Esquemas Pydantic de VetCare.

Definen la forma de los datos que entran y salen de la API. FastAPI los usa
para validar, para filtrar la respuesta y para generar la documentación
de /docs. No son tablas (no hay ORM): las tablas viven en
content/scripts/01_schema.sql.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel

# Estados permitidos: son los mismos del CHECK de la tabla appointments.
# Si llega otro valor, FastAPI responde 422 sin ejecutar ninguna consulta.
AppointmentStatus = Literal["Programada", "Completada", "Cancelada"]


class AppointmentResponse(BaseModel):
    """Una cita del listado, con nombres legibles obtenidos por JOIN."""

    id: int
    scheduled_at: datetime
    reason: str
    status: AppointmentStatus
    notes: Optional[str] = None
    pet_name: str
    owner_name: str
    veterinarian_name: str
    specialty_name: str


class ApiInfo(BaseModel):
    """Respuesta de GET /api."""

    message: str
    version: str
    docs: str


class HealthResponse(BaseModel):
    """Respuesta de GET /api/health."""

    status: str
    database: str


class AppointmentCreate(BaseModel):
    pet_id: int
    veterinarian_id: int
    scheduled_at: datetime
    reason: str
    status: AppointmentStatus = "Programada"
    notes: Optional[str] = None


class AppointmentUpdate(BaseModel):
    pet_id: Optional[int] = None
    veterinarian_id: Optional[int] = None
    scheduled_at: Optional[datetime] = None
    reason: Optional[str] = None
    status: Optional[AppointmentStatus] = None
    notes: Optional[str] = None