-- =====================================================================
--  VetCare - Sistema de gestión para una clínica veterinaria
--  Script 03: Permisos del usuario de la aplicación
--  Motor: PostgreSQL 16+ (Neon)
--
--  DÓNDE EJECUTARLO: conectado a la base de datos "vetcare",
--  DESPUÉS de 01_schema.sql y 02_seed.sql.
--
--  Principio de mínimo privilegio:
--    vetcare_admin  -> todo (es el dueño). Solo para el docente / DBA.
--    vetcare_app    -> conectarse, leer y modificar DATOS.
--                      No puede crear, alterar, vaciar (TRUNCATE) ni
--                      borrar tablas, ni crear objetos en ningún esquema.
--
--  El backend SIEMPRE se conecta con vetcare_app.
-- =====================================================================

SET ROLE vetcare_admin;

-- ---------------------------------------------------------------------
--  1. Acceso a la base de datos
-- ---------------------------------------------------------------------
-- Por defecto cualquier usuario puede conectarse; se quita ese permiso
-- general y se da solo a quien lo necesita.
REVOKE ALL     ON DATABASE vetcare FROM PUBLIC;
GRANT  CONNECT ON DATABASE vetcare TO vetcare_app;

-- ---------------------------------------------------------------------
--  2. Acceso al esquema
-- ---------------------------------------------------------------------
-- USAGE = puede "ver" lo que hay en el esquema. Sin CREATE: no crea tablas.
REVOKE ALL   ON SCHEMA vetcare FROM PUBLIC;
GRANT  USAGE ON SCHEMA vetcare TO vetcare_app;

-- ---------------------------------------------------------------------
--  3. Permisos sobre las tablas (CRUD)
-- ---------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE
    ON ALL TABLES IN SCHEMA vetcare
    TO vetcare_app;

-- Secuencias de las columnas id (identity): permiso de lectura y uso
GRANT USAGE, SELECT
    ON ALL SEQUENCES IN SCHEMA vetcare
    TO vetcare_app;

-- ---------------------------------------------------------------------
--  4. Tablas que se creen en el futuro
-- ---------------------------------------------------------------------
-- Si vetcare_admin crea una tabla nueva, vetcare_app recibe los mismos
-- permisos automáticamente.
ALTER DEFAULT PRIVILEGES FOR ROLE vetcare_admin IN SCHEMA vetcare
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vetcare_app;
ALTER DEFAULT PRIVILEGES FOR ROLE vetcare_admin IN SCHEMA vetcare
    GRANT USAGE, SELECT ON SEQUENCES TO vetcare_app;

RESET ROLE;

-- ---------------------------------------------------------------------
--  5. Verificación (opcional)
-- ---------------------------------------------------------------------
-- Permisos de vetcare_app sobre cada tabla:
SELECT table_name,
       string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM   information_schema.role_table_grants
WHERE  grantee = 'vetcare_app' AND table_schema = 'vetcare'
GROUP  BY table_name
ORDER  BY table_name;

-- Para probar a mano, conéctese con vetcare_app y ejecute:
--   SELECT COUNT(*) FROM pets;          -> 85 (funciona)
--   DELETE FROM pets WHERE id = 1;      -> error de llave foránea (tiene citas)
--   DROP TABLE pets;                    -> ERROR: must be owner of table pets
--   CREATE TABLE prueba (id INT);       -> ERROR: permission denied for schema vetcare
