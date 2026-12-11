"""Patrón de idempotencia para las operaciones que crean datos (POST).

GET, PATCH y DELETE ya son idempotentes: repetirlos deja la base igual.
POST no: cada envío crea una fila nueva. Por eso el cliente manda un header
`Idempotency-Key` (un UUID por intento de guardar) y la API lo registra en
`vetcare.idempotency_keys` dentro de la MISMA transacción que crea la cita:

1. INSERT de la llave con ON CONFLICT DO NOTHING.
   - Si se insertó, esta es la primera vez: se crea la cita.
   - Si ya existía, es un reenvío: se devuelve la respuesta guardada.
2. Si llegan dos envíos al mismo tiempo, PostgreSQL hace esperar al segundo
   hasta que el primero termine (la llave es PRIMARY KEY), así que nunca se
   crean dos citas.
3. Si la creación falla, el rollback también borra la llave y el cliente
   puede reintentar con la misma.

La tabla se crea con sql/04_idempotency.sql.
"""

import hashlib
import json
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb

# Las llaves viejas se borran: un reintento llega en segundos, no en días.
KEY_LIFETIME = "24 hours"


def request_fingerprint(request_payload: Any) -> str:
    """Huella SHA-256 de los datos enviados, con las claves ordenadas."""
    canonical_json = json.dumps(jsonable_encoder(request_payload), sort_keys=True)
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()


def claim_idempotency_key(
    db_cursor,
    idempotency_key: UUID,
    request_method: str,
    request_path: str,
    request_hash: str,
) -> Optional[JSONResponse]:
    """Registra la llave o devuelve la respuesta de un envío anterior.

    Devuelve None si la llave es nueva (hay que hacer la operación) o la
    respuesta guardada si la llave ya se usó con los mismos datos.
    """
    db_cursor.execute(
        """
            DELETE FROM vetcare.idempotency_keys
            WHERE created_at < NOW() - %s::interval;
        """,
        [KEY_LIFETIME],
    )

    db_cursor.execute(
        """
            INSERT INTO vetcare.idempotency_keys (
                idempotency_key,
                request_method,
                request_path,
                request_hash
            )
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (idempotency_key) DO NOTHING
            RETURNING idempotency_key;
        """,
        [idempotency_key, request_method, request_path, request_hash],
    )
    if db_cursor.fetchone():
        return None

    db_cursor.execute(
        """
            SELECT T1.request_method, T1.request_path, T1.request_hash,
                   T1.response_status, T1.response_body
            FROM vetcare.idempotency_keys T1
            WHERE T1.idempotency_key = %s;
        """,
        [idempotency_key],
    )
    previous_request = db_cursor.fetchone()

    if (
        previous_request["request_method"] != request_method
        or previous_request["request_path"] != request_path
        or previous_request["request_hash"] != request_hash
    ):
        raise HTTPException(
            status_code=422,
            detail="La llave de idempotencia ya se usó con datos distintos",
        )

    return JSONResponse(
        status_code=previous_request["response_status"],
        content=previous_request["response_body"],
        headers={"Idempotent-Replayed": "true"},
    )


def save_idempotent_response(
    db_cursor,
    idempotency_key: UUID,
    response_status: int,
    response_body: Any,
) -> None:
    """Guarda la respuesta para devolverla igual en los reenvíos."""
    db_cursor.execute(
        """
            UPDATE vetcare.idempotency_keys
            SET response_status = %s,
                response_body = %s
            WHERE idempotency_key = %s;
        """,
        [response_status, Jsonb(jsonable_encoder(response_body)), idempotency_key],
    )
