-- =====================================================================
--  VetCare - Sistema de gestión para una clínica veterinaria
--  Script 01: Esquema y tablas (DDL)
--  Motor: PostgreSQL 16+ (Neon)
--
--  DÓNDE EJECUTARLO: conectado a la base de datos "vetcare"
--  (después de 00_database_roles.sql).
--
--  Todo se crea dentro del esquema "vetcare" (nada queda en public)
--  y el dueño de todo es el usuario vetcare_admin.
--
--  Si se vuelve a ejecutar, BORRA el esquema completo con sus datos
--  y lo crea de nuevo. Después: 02_seed.sql y 03_permissions.sql.
-- =====================================================================

-- Todo lo que sigue se crea a nombre de vetcare_admin
SET ROLE vetcare_admin;

-- ---------------------------------------------------------------------
--  ESQUEMA
-- ---------------------------------------------------------------------
DROP SCHEMA IF EXISTS vetcare CASCADE;
CREATE SCHEMA vetcare AUTHORIZATION vetcare_admin;
COMMENT ON SCHEMA vetcare IS 'Tablas del sistema VetCare';

-- Nadie (salvo el dueño) puede crear objetos en el esquema public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

SET search_path TO vetcare;

-- ---------------------------------------------------------------------
--  MÓDULO: CLIENTES Y MASCOTAS
-- ---------------------------------------------------------------------

CREATE TABLE vetcare.clients (
    id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    document_number  VARCHAR(20)  NOT NULL UNIQUE,
    first_name       VARCHAR(60)  NOT NULL,
    last_name        VARCHAR(60)  NOT NULL,
    phone            VARCHAR(20)  NOT NULL,
    email            VARCHAR(120) UNIQUE,
    address          VARCHAR(150),
    city             VARCHAR(60)  NOT NULL DEFAULT 'Bogotá',
    created_at       TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE TABLE vetcare.species (
    id    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  VARCHAR(40) NOT NULL UNIQUE
);

CREATE TABLE vetcare.breeds (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    species_id  INT         NOT NULL REFERENCES vetcare.species(id),
    name        VARCHAR(60) NOT NULL,
    CONSTRAINT uq_breeds_species_name UNIQUE (species_id, name)
);

CREATE TABLE vetcare.pets (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id   INT          NOT NULL REFERENCES vetcare.clients(id),
    breed_id    INT          NOT NULL REFERENCES vetcare.breeds(id),
    name        VARCHAR(60)  NOT NULL,
    sex         VARCHAR(10)  NOT NULL CHECK (sex IN ('Macho', 'Hembra')),
    birth_date  DATE         CHECK (birth_date <= CURRENT_DATE),
    weight_kg   NUMERIC(5,2) CHECK (weight_kg > 0),
    color       VARCHAR(40),
    is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
--  MÓDULO: VETERINARIOS Y CITAS
-- ---------------------------------------------------------------------

CREATE TABLE vetcare.specialties (
    id    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  VARCHAR(60) NOT NULL UNIQUE
);

CREATE TABLE vetcare.veterinarians (
    id                 INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    specialty_id       INT          NOT NULL REFERENCES vetcare.specialties(id),
    document_number    VARCHAR(20)  NOT NULL UNIQUE,
    professional_card  VARCHAR(20)  NOT NULL UNIQUE,
    first_name         VARCHAR(60)  NOT NULL,
    last_name          VARCHAR(60)  NOT NULL,
    phone              VARCHAR(20)  NOT NULL,
    email              VARCHAR(120) NOT NULL UNIQUE,
    hire_date          DATE         NOT NULL,
    is_active          BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE vetcare.appointments (
    id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pet_id           INT          NOT NULL REFERENCES vetcare.pets(id),
    veterinarian_id  INT          NOT NULL REFERENCES vetcare.veterinarians(id),
    scheduled_at     TIMESTAMP    NOT NULL,
    reason           VARCHAR(200) NOT NULL,
    status           VARCHAR(15)  NOT NULL DEFAULT 'Programada'
                     CHECK (status IN ('Programada', 'Completada', 'Cancelada')),
    notes            TEXT,
    created_at       TIMESTAMP    NOT NULL DEFAULT NOW()
);

CREATE TABLE vetcare.services (
    id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name         VARCHAR(80)   NOT NULL UNIQUE,
    description  VARCHAR(200),
    price        NUMERIC(10,2) NOT NULL CHECK (price >= 0),
    is_active    BOOLEAN       NOT NULL DEFAULT TRUE
);

-- Tabla intermedia (muchos a muchos): servicios realizados en cada cita
CREATE TABLE vetcare.appointment_services (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    appointment_id  INT           NOT NULL REFERENCES vetcare.appointments(id),
    service_id      INT           NOT NULL REFERENCES vetcare.services(id),
    quantity        INT           NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit_price      NUMERIC(10,2) NOT NULL CHECK (unit_price >= 0),
    CONSTRAINT uq_appointment_service UNIQUE (appointment_id, service_id)
);

-- ---------------------------------------------------------------------
--  MÓDULO: VACUNACIÓN
-- ---------------------------------------------------------------------

CREATE TABLE vetcare.vaccines (
    id                     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    species_id             INT          NOT NULL REFERENCES vetcare.species(id),
    name                   VARCHAR(80)  NOT NULL,
    description            VARCHAR(200),
    booster_interval_days  INT          CHECK (booster_interval_days > 0),
    CONSTRAINT uq_vaccines_species_name UNIQUE (species_id, name)
);

CREATE TABLE vetcare.vaccinations (
    id               INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pet_id           INT         NOT NULL REFERENCES vetcare.pets(id),
    vaccine_id       INT         NOT NULL REFERENCES vetcare.vaccines(id),
    veterinarian_id  INT         NOT NULL REFERENCES vetcare.veterinarians(id),
    applied_on       DATE        NOT NULL,
    next_dose_on     DATE,
    batch_number     VARCHAR(30) NOT NULL,
    CONSTRAINT chk_next_dose CHECK (next_dose_on IS NULL OR next_dose_on > applied_on)
);

-- ---------------------------------------------------------------------
--  MÓDULO: TIENDA (INVENTARIO Y VENTAS)
-- ---------------------------------------------------------------------

CREATE TABLE vetcare.categories (
    id    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name  VARCHAR(60) NOT NULL UNIQUE
);

CREATE TABLE vetcare.suppliers (
    id            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tax_id        VARCHAR(20)  NOT NULL UNIQUE,   -- NIT
    name          VARCHAR(100) NOT NULL,
    contact_name  VARCHAR(100),
    phone         VARCHAR(20)  NOT NULL,
    email         VARCHAR(120),
    city          VARCHAR(60)  NOT NULL
);

CREATE TABLE vetcare.products (
    id           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id  INT           NOT NULL REFERENCES vetcare.categories(id),
    supplier_id  INT           NOT NULL REFERENCES vetcare.suppliers(id),
    sku          VARCHAR(20)   NOT NULL UNIQUE,
    name         VARCHAR(120)  NOT NULL,
    sale_price   NUMERIC(10,2) NOT NULL CHECK (sale_price > 0),
    stock        INT           NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_active    BOOLEAN       NOT NULL DEFAULT TRUE
);

CREATE TABLE vetcare.sales (
    id              INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id       INT         NOT NULL REFERENCES vetcare.clients(id),
    sold_at         TIMESTAMP   NOT NULL DEFAULT NOW(),
    payment_method  VARCHAR(20) NOT NULL
                    CHECK (payment_method IN ('Efectivo', 'Tarjeta', 'Transferencia', 'Nequi'))
);

-- Tabla intermedia (muchos a muchos): productos vendidos en cada venta
CREATE TABLE vetcare.sale_items (
    id          INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sale_id     INT           NOT NULL REFERENCES vetcare.sales(id),
    product_id  INT           NOT NULL REFERENCES vetcare.products(id),
    quantity    INT           NOT NULL CHECK (quantity > 0),
    unit_price  NUMERIC(10,2) NOT NULL CHECK (unit_price > 0),
    CONSTRAINT uq_sale_product UNIQUE (sale_id, product_id)
);

RESET ROLE;
