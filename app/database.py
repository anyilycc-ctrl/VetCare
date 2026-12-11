"""Conexión a PostgreSQL (Neon) para VetCare.

El backend SIEMPRE se conecta con el usuario `vetcare_app` (permisos
limitados: solo SELECT, INSERT, UPDATE y DELETE sobre las tablas).
La cadena de conexión no se escribe en el código: se lee de la variable
de entorno DATABASE_URL.

- En el computador: se define en el archivo `.env` (que NO se sube a GitHub).
- En Render: se define en Environment > Environment Variables.

No se usa ORM: las rutas escriben su propio SQL parametrizado (%s) y lo
ejecutan con psycopg 3.
"""

import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

# Busca el archivo .env en la raíz del proyecto (una carpeta arriba de /app).
# Si el archivo no existe (como en Render), no pasa nada: se usan las
# variables de entorno que ya tenga el sistema.
env_path = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(env_path)

# .strip() quita espacios y saltos de línea que se cuelan al copiar y pegar la
# cadena (por ejemplo en Render), y .strip('"\'') quita comillas alrededor.
DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip().strip("\"'").strip()
if not DATABASE_URL:
    raise RuntimeError(
        "No se encontró la variable DATABASE_URL. "
        "Créala en el archivo .env (local) o en Environment (Render)."
    )
if not DATABASE_URL.startswith(("postgresql://", "postgres://")):
    # No se muestra el valor para no exponer la contraseña en los logs.
    raise RuntimeError(
        "DATABASE_URL no tiene el formato esperado: debe empezar con "
        "'postgresql://'. Revisa que no incluya comentarios (#) ni el texto "
        "'DATABASE_URL=' dentro del valor."
    )


def get_connection():
    """Abre una conexión nueva a la base de datos.

    Se usa con `with get_connection() as database_connection:`. Al salir del bloque,
    psycopg confirma (commit) los cambios si todo salió bien, hace
    rollback si hubo un error y cierra la conexión.

    row_factory=dict_row hace que cada fila llegue como diccionario
    ({"id": 1, "status": "Programada", ...}), que FastAPI convierte
    directamente a JSON.
    """
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, connect_timeout=10)


def get_db():
    """Dependencia de FastAPI: entrega una conexión por petición.

    Las rutas la reciben como `db_connection = Depends(get_db)`. Al terminar la
    petición la conexión se confirma (o se revierte si hubo error) y se cierra.
    """
    with get_connection() as database_connection:
        yield database_connection


def check_db():
    """Verifica la conexión al arrancar (SELECT 1). No crea ni modifica tablas:
    el esquema se crea con los scripts de content/scripts/."""
    with get_connection() as database_connection:
        with database_connection.cursor() as database_cursor:
            database_cursor.execute("SELECT 1 AS ok;")
            return database_cursor.fetchone()["ok"] == 1
