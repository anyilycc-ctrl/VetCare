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
-- 1. Agenda detallada · INNER JOIN de 5 tablas
-- ---------------------------------------------------------------------
-- Pregunta de negocio: ¿qué citas tiene la clínica, de qué mascota y dueño
-- son y quién las atiende?
--
-- La cita solo guarda ids (pet_id, veterinarian_id). Para mostrar nombres
-- se sigue la cadena: cita -> mascota -> dueño, y cita -> veterinario ->
-- especialidad. Es INNER JOIN porque pet_id y veterinarian_id son NOT NULL:
-- toda cita tiene mascota y veterinario, así que ninguna fila se pierde.
SELECT
    T1.scheduled_at,
    T2.name AS pet_name,
    CONCAT(T3.first_name, ' ', T3.last_name) AS owner_name,
    CONCAT(T4.first_name, ' ', T4.last_name) AS veterinarian_name,
    T5.name AS specialty_name,
    T1.status
FROM vetcare.appointments T1
INNER JOIN vetcare.pets T2          ON T1.pet_id = T2.id              -- mascota de la cita
INNER JOIN vetcare.clients T3       ON T2.client_id = T3.id           -- dueño de la mascota
INNER JOIN vetcare.veterinarians T4 ON T1.veterinarian_id = T4.id     -- veterinario asignado
INNER JOIN vetcare.specialties T5   ON T4.specialty_id = T5.id        -- su especialidad
ORDER BY T1.scheduled_at DESC, T1.id DESC
LIMIT 50;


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
-- NULL y le da 0, mientras que COUNT(*) le daría 1.
SELECT
    CONCAT(T1.first_name, ' ', T1.last_name) AS veterinarian_name,
    T2.name AS specialty_name,
    COUNT(T3.id) AS total
FROM vetcare.veterinarians T1
INNER JOIN vetcare.specialties T2  ON T1.specialty_id = T2.id
LEFT JOIN vetcare.appointments T3  ON T3.veterinarian_id = T1.id
GROUP BY T1.id, T1.first_name, T1.last_name, T2.name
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
