from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from backend.db import get_connection

app = FastAPI(title="VetCare API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {"message": "API de VetCare funcionando"}


@app.get("/appointments")
def list_appointments(status: str | None = Query(default=None)):
    sql = """
        SELECT
            T1.id,
            T1.scheduled_at,
            T1.reason,
            T1.status,
            T1.notes,
            T2.name AS pet_name,
            CONCAT(T3.first_name, ' ', T3.last_name) AS veterinarian_name,
            T4.name AS specialty_name
        FROM vetcare.appointments   T1
        INNER JOIN vetcare.pets T2 ON T1.pet_id = T2.id
        INNER JOIN vetcare.veterinarians T3 ON T1.veterinarian_id = T3.id
        INNER JOIN vetcare.specialties T4 ON T3.specialty_id = T4.id
    """
    params = []

    if status:
        sql = sql + " WHERE T1.status = %s"
        params.append(status)

    sql += " ORDER BY T1.scheduled_at DESC, T1.id DESC;"

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()
