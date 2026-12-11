"""Esquemas Pydantic de VetCare.

Definen la forma de los datos que entran y salen de la API. FastAPI los usa
para validar, para filtrar la respuesta y para generar la documentación
de /docs. No son tablas (no hay ORM): las tablas viven en
content/scripts/01_schema.sql.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints, field_validator

# Estados permitidos: son los mismos del CHECK de la tabla appointments.
# Si llega otro valor, FastAPI responde 422 sin ejecutar ninguna consulta.
AppointmentStatus = Literal["Programada", "Completada", "Cancelada"]

# Motivo de la cita: sin espacios sobrantes, no vacío y máximo 200 caracteres
# (el límite de la columna reason, VARCHAR(200)).
AppointmentReason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
]

# Las citas se guardan en hora de Colombia (UTC-5, sin horario de verano).
# El servidor de Render puede estar en otra zona, así que no se usa su hora local.
CLINIC_TIMEZONE = timezone(timedelta(hours=-5))


class AppointmentServiceInput(BaseModel):
    """Servicio que se quiere asociar a una cita al crearla o editarla."""

    service_id: int = Field(..., gt=0, description="ID de un servicio activo")
    quantity: int = Field(default=1, gt=0, description="Cantidad del servicio")


class AppointmentServiceResponse(BaseModel):
    """Servicio asociado, con el precio unitario guardado para esa cita."""

    service_id: int
    name: str
    quantity: int
    unit_price: Decimal


class AppointmentResponse(BaseModel):
    """Datos de una cita, incluyendo nombres y servicios obtenidos con JOIN."""

    id: int
    pet_id: int
    veterinarian_id: int
    scheduled_at: datetime
    reason: str
    status: AppointmentStatus
    notes: Optional[str] = None
    pet_name: str
    owner_name: str
    veterinarian_name: str
    specialty_name: str
    services: List[AppointmentServiceResponse] = Field(default_factory=list)


class ApiInfo(BaseModel):
    """Respuesta de GET /api."""

    message: str
    version: str
    docs: str


class HealthResponse(BaseModel):
    """Respuesta de GET /api/health."""

    status: str
    database: str


class PetOption(BaseModel):
    """Mascota activa y responsable, para el selector del formulario."""

    id: int
    name: str
    owner_name: str


class VeterinarianOption(BaseModel):
    """Veterinario activo y especialidad, para el selector del formulario."""

    id: int
    name: str
    specialty_name: str


class ServiceOption(BaseModel):
    """Servicio activo del catálogo y su precio actual."""

    id: int
    name: str
    price: Decimal


class AppointmentCreate(BaseModel):
    """Datos obligatorios y opcionales para crear una cita.

    Los servicios son opcionales; si se omiten, la cita se crea sin servicios.
    """

    pet_id: int = Field(..., gt=0, description="ID de la mascota")
    veterinarian_id: int = Field(..., gt=0, description="ID del veterinario")
    scheduled_at: datetime = Field(..., description="Fecha y hora futura de la cita")
    reason: AppointmentReason = Field(..., description="Motivo de la consulta")
    status: Literal["Programada"] = Field(
        default="Programada",
        description="Una cita nueva siempre se crea como Programada",
    )
    notes: Optional[str] = Field(default=None, description="Notas clínicas opcionales")
    services: List[AppointmentServiceInput] = Field(
        default_factory=list,
        description="Servicios y cantidades que se cobrarán en esta cita",
    )

    @field_validator("services")
    @classmethod
    def services_must_be_unique(
        cls, services: List[AppointmentServiceInput]
    ) -> List[AppointmentServiceInput]:
        """Evita repetir un mismo servicio en la lista de una cita."""
        service_ids = [service.service_id for service in services]
        if len(services) != len(set(service_ids)):
            raise ValueError("No puedes agregar el mismo servicio más de una vez")
        return services

    @field_validator("scheduled_at")
    @classmethod
    def scheduled_at_must_be_in_the_future(cls, scheduled_at: datetime) -> datetime:
        """Rechaza citas pasadas; una fecha sin zona se toma como hora de Colombia."""
        validated_scheduled_at = (
            scheduled_at
            if scheduled_at.tzinfo
            else scheduled_at.replace(tzinfo=CLINIC_TIMEZONE)
        )

        if validated_scheduled_at <= datetime.now(CLINIC_TIMEZONE):
            raise ValueError("La fecha y hora de la cita debe ser futura")

        return scheduled_at


class AppointmentUpdate(BaseModel):
    """Campos opcionales para PATCH; solo se modifican los que se envían.

    Si `services` se omite, quedan iguales. Si llega como lista vacía, se
    eliminan todos los servicios asociados.
    """

    pet_id: Optional[int] = Field(default=None, gt=0)
    veterinarian_id: Optional[int] = Field(default=None, gt=0)
    scheduled_at: Optional[datetime] = None
    reason: Optional[AppointmentReason] = None
    status: Optional[AppointmentStatus] = None
    notes: Optional[str] = None
    services: Optional[List[AppointmentServiceInput]] = None

    @field_validator("services")
    @classmethod
    def services_must_be_unique(
        cls, services: Optional[List[AppointmentServiceInput]]
    ) -> Optional[List[AppointmentServiceInput]]:
        """Evita servicios duplicados cuando el PATCH incluye esa lista."""
        if services is None:
            return services

        service_ids = [service.service_id for service in services]
        if len(services) != len(set(service_ids)):
            raise ValueError("No puedes agregar el mismo servicio más de una vez")
        return services
