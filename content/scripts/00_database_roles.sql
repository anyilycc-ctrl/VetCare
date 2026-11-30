-- =====================================================================
--  VetCare - Sistema de gestión para una clínica veterinaria
--  Script 00: Usuarios (roles) y base de datos
--  Motor: PostgreSQL 16+ (Neon)
--
--  DÓNDE EJECUTARLO: conectado a la base por defecto de Neon (neondb)
--  con el rol dueño del proyecto (neondb_owner).
--
--  QUÉ HACE:
--    1. Crea dos usuarios:
--       * vetcare_admin -> dueño de la base y del esquema. Crea tablas,
--                          carga datos y da permisos. NO lo usa la app.
--       * vetcare_app   -> usuario de la aplicación (backend). Solo puede
--                          SELECT, INSERT, UPDATE y DELETE sobre las tablas.
--                          No puede crear, alterar ni borrar tablas.
--    2. Crea la base de datos vetcare, con dueño vetcare_admin.
--
--  ANTES DE EJECUTAR: cambie las dos contraseñas. Neon exige mínimo
--  12 caracteres con mayúsculas, minúsculas, números y símbolos.
--
--  ATENCIÓN: si la base y los usuarios ya existen, este script los
--  BORRA y los crea de nuevo (se pierde todo lo que haya en vetcare).
-- =====================================================================

-- Reinicio (por si el script se ejecuta otra vez)
DROP DATABASE IF EXISTS vetcare WITH (FORCE);
DROP ROLE IF EXISTS vetcare_app;
DROP ROLE IF EXISTS vetcare_admin;

-- ---------------------------------------------------------------------
--  1. Usuarios
-- ---------------------------------------------------------------------
CREATE ROLE vetcare_admin WITH LOGIN PASSWORD 'Trabajoadm2026';
CREATE ROLE vetcare_app   WITH LOGIN PASSWORD 'Trabajousuario2026';

COMMENT ON ROLE vetcare_admin IS 'Administrador de VetCare: dueño de la base y del esquema';
COMMENT ON ROLE vetcare_app   IS 'Usuario de la aplicación: solo lectura y escritura de datos';

-- Al conectarse, ambos usuarios trabajan por defecto en el esquema vetcare
ALTER ROLE vetcare_admin SET search_path = vetcare;
ALTER ROLE vetcare_app   SET search_path = vetcare;

-- El usuario con el que se ejecuta este script (neondb_owner) necesita
-- poder "actuar como" vetcare_admin para entregarle la base de datos
-- y para ejecutar los scripts 01, 02 y 03 en su nombre.
GRANT vetcare_admin TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;

-- ---------------------------------------------------------------------
--  2. Base de datos
-- ---------------------------------------------------------------------
CREATE DATABASE vetcare
    OWNER    vetcare_admin
    ENCODING 'UTF8';

COMMENT ON DATABASE vetcare IS 'VetCare - clínica veterinaria (proyecto final de Bases de Datos)';

-- Siguiente paso: conectarse a la base "vetcare" y ejecutar 01_schema.sql
