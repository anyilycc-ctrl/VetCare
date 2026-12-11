-- =====================================================================
-- VetCare · Módulo de citas (grupo 2) · Reportes
-- =====================================================================
-- Las cuatro consultas de la página de reportes, tal como las ejecuta la
-- API en app/routers/reports.py (GET /api/reports).
--
-- Cómo probarlas: en el SQL Editor de Neon, base `vetcare`, conectado como
-- `vetcare_app` (solo necesita SELECT). En la API, los valores que manda el
-- usuario van como parámetro (%s); aquí se escriben con un valor de ejemplo
-- para poder ejecutarlas tal cual.
--
-- Alias: T1, T2, ... en el orden en que aparece cada tabla.
-- =====================================================================

SET search_path TO vetcare;


-- ---------------------------------------------------------------------
-- 1. Ingresos por servicio y período · SUM + GROUP BY
-- ---------------------------------------------------------------------
-- Pregunta de negocio: ¿qué servicios generan mayor facturación real?
-- Solo se consideran citas completadas. Se usa el precio histórico guardado
-- en appointment_services, no el precio actual de services.
-- Cambia 30 por 7 o 90; usa 0 para incluir todas las fechas.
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
      30 = 0
      OR (
          T2.scheduled_at >= CURRENT_DATE - ((30 - 1) * INTERVAL '1 day')
          AND T2.scheduled_at < CURRENT_DATE + INTERVAL '1 day'
      )
  )
GROUP BY T3.id, T3.name
ORDER BY revenue DESC, T3.name;


-- ---------------------------------------------------------------------
-- 2. Mascotas sin citas · LEFT JOIN + IS NULL
-- ---------------------------------------------------------------------
-- Pregunta de negocio: ¿qué mascotas activas nunca han tenido una cita,
-- para contactar a sus dueños?
--
-- LEFT JOIN conserva TODAS las mascotas, tengan o no citas. Cuando una
-- mascota no tiene ninguna, las columnas de appointments llegan en NULL;
-- el filtro T3.id IS NULL deja solo esas.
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


-- ---------------------------------------------------------------------
-- 3. Citas por veterinario · LEFT JOIN + COUNT + GROUP BY
-- ---------------------------------------------------------------------
-- Pregunta de negocio: ¿cuántas citas tiene cada veterinario, incluso los
-- que no tienen ninguna?
--
-- GROUP BY arma un grupo por veterinario y COUNT cuenta sus citas.
-- Se usa COUNT(T3.id) y no COUNT(*): con LEFT JOIN, un veterinario sin
-- citas aparece en una fila con T3.id en NULL; COUNT(T3.id) no cuenta los
-- NULL y le da 0, mientras que COUNT(*) le daría 1. El rango usa los últimos
-- 30 días contando hoy como el primer día; sustituye 30 por 0 para incluir
-- todas las fechas.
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
        30 = 0
        OR (
            T3.scheduled_at >= CURRENT_DATE - ((30 - 1) * INTERVAL '1 day')
            AND T3.scheduled_at < CURRENT_DATE + INTERVAL '1 day'
        )
   )
GROUP BY T1.id, T1.first_name, T1.last_name, T1.is_active, T2.name
ORDER BY total DESC, veterinarian_name;


-- ---------------------------------------------------------------------
-- 4. Veterinarios de alta demanda · GROUP BY + HAVING
-- ---------------------------------------------------------------------
-- Pregunta de negocio: ¿qué veterinarios superan N citas programadas o
-- completadas?
--
-- WHERE filtra FILAS antes de agrupar (descarta las citas canceladas).
-- HAVING filtra GRUPOS después de agrupar (deja solo los veterinarios
-- cuyo conteo supera el mínimo). No se puede usar WHERE COUNT(...) porque
-- el conteo todavía no existe cuando se evalúa el WHERE.
--
-- En la API el mínimo es un parámetro: GET /api/reports?min_appointments=10
-- (HAVING COUNT(T3.id) > %s). Aquí va el valor por defecto, 10.
SELECT
    CONCAT(T1.first_name, ' ', T1.last_name) AS veterinarian_name,
    T2.name AS specialty_name,
    COUNT(T3.id) AS total
FROM vetcare.veterinarians T1
INNER JOIN vetcare.specialties T2   ON T1.specialty_id = T2.id
INNER JOIN vetcare.appointments T3  ON T3.veterinarian_id = T1.id
WHERE T3.status IN ('Programada', 'Completada')
GROUP BY T1.id, T1.first_name, T1.last_name, T2.name
HAVING COUNT(T3.id) > 10
ORDER BY total DESC, veterinarian_name;


-- =====================================================================
-- Consulta adicional: búsqueda de citas (no es un reporte)
-- =====================================================================
-- La caja de búsqueda de la página llama a GET /api/appointments?search=...
-- y la API (app/routers/appointments.py) agrega esta condición al listado:
-- junta mascota, dueño, veterinario y motivo en un solo texto, lo pasa a
-- minúsculas y le quita las tildes, y busca el patrón con LIKE.
--
-- En la API el patrón es un parámetro (%s) que se arma en Python con el
-- texto del usuario ya en minúsculas y sin tildes, entre comodines.
-- Aquí, de ejemplo, se busca "ramirez", que encuentra "Ramírez".
SELECT
    T1.id,
    T1.scheduled_at,
    T2.name AS pet_name,
    CONCAT(T3.first_name, ' ', T3.last_name) AS owner_name,
    CONCAT(T4.first_name, ' ', T4.last_name) AS veterinarian_name,
    T1.reason,
    T1.status
FROM vetcare.appointments T1
INNER JOIN vetcare.pets T2          ON T1.pet_id = T2.id
INNER JOIN vetcare.clients T3       ON T2.client_id = T3.id
INNER JOIN vetcare.veterinarians T4 ON T1.veterinarian_id = T4.id
WHERE TRANSLATE(
          LOWER(CONCAT_WS(' ', T2.name, T3.first_name, T3.last_name,
                               T4.first_name, T4.last_name, T1.reason)),
          'áéíóúüñ', 'aeiouun'
      ) LIKE '%ramirez%'
ORDER BY T1.scheduled_at DESC, T1.id DESC;
