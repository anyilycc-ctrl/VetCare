-- =====================================================================
--  VetCare - Módulo de citas
--  Script 04: Tabla de llaves de idempotencia
--  Motor: PostgreSQL 16+ (Neon)
--
--  DÓNDE EJECUTARLO: en el SQL Editor de Neon, base "vetcare",
--  DESPUÉS de los scripts 00 a 03 (content/scripts/).
--  Se ejecuta como vetcare_admin: vetcare_app no puede crear tablas.
--
--  Para qué sirve:
--    Si el usuario presiona "Guardar Cita" varias veces (por ejemplo porque
--    la conexión está lenta), el navegador manda el mismo POST varias veces.
--    Cada envío lleva la misma llave (header Idempotency-Key). La API guarda
--    la llave en esta tabla EN LA MISMA TRANSACCIÓN que la cita:
--      - la primera vez se crea la cita y se guarda la respuesta;
--      - las siguientes veces la llave ya existe y se devuelve la respuesta
--        guardada, sin crear otra cita.
-- =====================================================================

SET ROLE vetcare_admin;

CREATE TABLE IF NOT EXISTS vetcare.idempotency_keys (
    idempotency_key  UUID          PRIMARY KEY,
    request_method   VARCHAR(10)   NOT NULL,
    request_path     VARCHAR(200)  NOT NULL,
    -- Huella (SHA-256) de los datos enviados: si llega la misma llave con
    -- datos distintos, la API responde 422 en vez de repetir la respuesta.
    request_hash     CHAR(64)      NOT NULL,
    response_status  INT,
    response_body    JSONB,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Permite borrar rápido las llaves viejas (la API borra las de más de 24 h).
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created_at
    ON vetcare.idempotency_keys (created_at);

-- El backend se conecta con vetcare_app: solo puede leer y modificar datos.
GRANT SELECT, INSERT, UPDATE, DELETE
    ON vetcare.idempotency_keys
    TO vetcare_app;

RESET ROLE;

-- Comprobación: debe mostrar la tabla con sus 7 columnas.
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'vetcare' AND table_name = 'idempotency_keys'
ORDER BY ordinal_position;
