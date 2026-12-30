"""
Clinic & Appointment Scheduling System — FastAPI Backend
All routes are prefixed with /api so both local Vite proxying and Vercel
serverless routing work on the same domain.
"""

import hashlib
import hmac
import os
from datetime import date, datetime, timedelta, timezone
from typing import List, Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from psycopg2 import sql
from psycopg2.extras import RealDictCursor

from backend.db import get_conn

PKT = timezone(timedelta(hours=5))  # Asia/Karachi (UTC+5)
DEMO_SALT = b"clinic_scheduler_v1_salt"

ALLOWED_RBAC_ROLES = {"clinic_receptionist", "clinic_doctor", "clinic_admin"}

app = FastAPI(
    title="Clinic & Appointment Scheduling System API",
    description="Database-first FastAPI backend powered by Neon PostgreSQL 16 (3NF, btree_gist, PL/pgSQL, RBAC).",
    version="1.0.0",
)
from backend.v2_router import router as v2_router

app.include_router(v2_router)

cors_origins = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def hash_password(password: str) -> str:
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), DEMO_SALT, 100_000)
    return f"pbkdf2_sha256$100000${DEMO_SALT.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        _, iters_s, salt_hex, expected_hex = stored_hash.split("$")
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt_hex), int(iters_s))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def to_float(val) -> float:
    return float(val) if val is not None else 0.0


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class LoginRequest(BaseModel):
    email: str
    password: str


class PatientCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    dob: date
    blood_group: Optional[Literal["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]] = None
    phone: str = Field(..., min_length=7, max_length=25)
    emergency_contact: Optional[str] = Field(default=None, max_length=100)


class AppointmentCreate(BaseModel):
    patient_id: int
    doctor_id: int
    start_time: datetime
    end_time: datetime
    timezone: str = "Asia/Karachi"


class AppointmentStatusUpdate(BaseModel):
    status: Literal["scheduled", "completed", "cancelled", "no_show"]


class PrescriptionItem(BaseModel):
    medicine_name: str = Field(..., min_length=1, max_length=150)
    dosage: str = Field(..., min_length=1, max_length=100)
    duration_days: int = Field(..., gt=0, le=365)


class ClinicalRecordCreate(BaseModel):
    diagnosis: str = Field(..., min_length=2)
    notes: Optional[str] = ""
    prescriptions: List[PrescriptionItem] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Health & Auth
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health_check():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_database(), version();")
            db_name, pg_version = cur.fetchone()
            cur.execute("SELECT COUNT(*) FROM appointments;")
            appt_count = cur.fetchone()[0]
    return {
        "status": "ok",
        "database": db_name,
        "postgres": pg_version.split(",")[0],
        "appointments_count": appt_count,
    }


@app.post("/api/auth/login")
def login(payload: LoginRequest):
    """Demo login endpoint verifying password hashes stored in public.users."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT user_id, full_name, email, password_hash, role
                FROM users
                WHERE LOWER(email) = LOWER(%s)
                """,
                (payload.email.strip(),),
            )
            user = cur.fetchone()
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    return {
        "user_id": user["user_id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "role": user["role"],
    }


# ---------------------------------------------------------------------------
# Departments, Doctors & Dynamic Slot Discovery
# ---------------------------------------------------------------------------
@app.get("/api/departments")
def list_departments():
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    d.dept_id,
                    d.name,
                    d.consultation_fee,
                    COUNT(doc.doctor_id) AS doctor_count
                FROM departments d
                LEFT JOIN doctors doc ON d.dept_id = doc.dept_id
                GROUP BY d.dept_id, d.name, d.consultation_fee
                ORDER BY d.name
                """
            )
            rows = cur.fetchall()
    for r in rows:
        r["consultation_fee"] = to_float(r["consultation_fee"])
    return rows


@app.get("/api/doctors")
def list_doctors(dept_id: Optional[int] = Query(default=None)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            sql_q = """
                SELECT
                    doc.doctor_id,
                    u.full_name,
                    u.email,
                    doc.dept_id,
                    d.name AS department_name,
                    d.consultation_fee,
                    doc.license_no,
                    doc.bio
                FROM doctors doc
                JOIN users u ON doc.doctor_id = u.user_id
                JOIN departments d ON doc.dept_id = d.dept_id
            """
            params = []
            if dept_id is not None:
                sql_q += " WHERE doc.dept_id = %s"
                params.append(dept_id)
            sql_q += " ORDER BY d.name, u.full_name"
            cur.execute(sql_q, params)
            doctors = cur.fetchall()

            cur.execute(
                """
                SELECT doctor_id, day_of_week, start_time::TEXT, end_time::TEXT
                FROM doctor_schedules
                ORDER BY doctor_id, day_of_week, start_time
                """
            )
            sched_map = {}
            for s in cur.fetchall():
                sched_map.setdefault(s["doctor_id"], []).append({
                    "day_of_week": s["day_of_week"],
                    "start_time": s["start_time"][:5],
                    "end_time": s["end_time"][:5],
                })

    for doc in doctors:
        doc["consultation_fee"] = to_float(doc["consultation_fee"])
        doc["schedules"] = sched_map.get(doc["doctor_id"], [])
    return doctors


@app.get("/api/doctors/{doctor_id}/slots")
def get_doctor_open_slots(
    doctor_id: int,
    target_date: date = Query(..., alias="date"),
    slot_minutes: int = Query(default=30, ge=15, le=120),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT slot_start, slot_end
                FROM get_available_slots(%s, %s, %s, 'Asia/Karachi')
                """,
                (doctor_id, target_date, slot_minutes),
            )
            slots = cur.fetchall()
    return {
        "doctor_id": doctor_id,
        "date": target_date.isoformat(),
        "available_slots": [
            {
                "slot_start": s["slot_start"].astimezone(PKT).isoformat(),
                "slot_end": s["slot_end"].astimezone(PKT).isoformat(),
                "label": f"{s['slot_start'].astimezone(PKT).strftime('%I:%M %p')} - {s['slot_end'].astimezone(PKT).strftime('%I:%M %p')}",
            }
            for s in slots
        ],
    }


# ---------------------------------------------------------------------------
# Patients
# ---------------------------------------------------------------------------
@app.get("/api/patients")
def list_patients(q: str = Query(default=""), limit: int = Query(default=50, ge=1, le=200)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if q.strip():
                like = f"%{q.strip()}%"
                cur.execute(
                    """
                    SELECT p.patient_id, u.full_name, u.email, p.dob, p.blood_group, p.phone, p.emergency_contact
                    FROM patients p
                    JOIN users u ON p.patient_id = u.user_id
                    WHERE u.full_name ILIKE %s OR u.email ILIKE %s OR p.phone ILIKE %s
                    ORDER BY u.full_name
                    LIMIT %s
                    """,
                    (like, like, like, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT p.patient_id, u.full_name, u.email, p.dob, p.blood_group, p.phone, p.emergency_contact
                    FROM patients p
                    JOIN users u ON p.patient_id = u.user_id
                    ORDER BY p.patient_id DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            return cur.fetchall()


@app.post("/api/patients", status_code=201)
def create_patient(payload: PatientCreate):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role)
                    VALUES (%s, %s, %s, 'patient')
                    RETURNING user_id
                    """,
                    (payload.full_name.strip(), payload.email.strip().lower(), hash_password("demo123")),
                )
                user_id = cur.fetchone()["user_id"]
                cur.execute(
                    """
                    INSERT INTO patients (patient_id, dob, blood_group, phone, emergency_contact)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (user_id, payload.dob, payload.blood_group, payload.phone.strip(), payload.emergency_contact),
                )
            except Exception as exc:
                if getattr(exc, "pgcode", None) == "23505":
                    raise HTTPException(status_code=409, detail="A user with this email already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])

    return {
        "patient_id": user_id,
        "full_name": payload.full_name.strip(),
        "email": payload.email.strip().lower(),
        "dob": payload.dob.isoformat(),
        "blood_group": payload.blood_group,
        "phone": payload.phone.strip(),
    }


# ---------------------------------------------------------------------------
# Appointments (Booking Procedure + Status Transitions + Auto-Invoicing)
# ---------------------------------------------------------------------------
@app.get("/api/appointments")
def list_appointments(
    doctor_id: Optional[int] = None,
    patient_id: Optional[int] = None,
    status: Optional[Literal["scheduled", "completed", "cancelled", "no_show"]] = None,
    limit: int = Query(default=60, ge=1, le=300),
):
    filters = []
    params = []
    if doctor_id is not None:
        filters.append("a.doctor_id = %s")
        params.append(doctor_id)
    if patient_id is not None:
        filters.append("a.patient_id = %s")
        params.append(patient_id)
    if status is not None:
        filters.append("a.status = %s")
        params.append(status)

    where_clause = f"WHERE {' AND '.join(filters)}" if filters else ""
    params.append(limit)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    a.appointment_id,
                    a.patient_id,
                    pu.full_name AS patient_name,
                    a.doctor_id,
                    du.full_name AS doctor_name,
                    d.name AS department_name,
                    d.consultation_fee,
                    a.start_time,
                    a.end_time,
                    a.status,
                    i.invoice_id,
                    i.amount AS invoice_amount,
                    i.status AS invoice_status,
                    mr.record_id,
                    mr.diagnosis
                FROM appointments a
                JOIN patients p ON a.patient_id = p.patient_id
                JOIN users pu ON p.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments d ON doc.dept_id = d.dept_id
                LEFT JOIN invoices i ON a.appointment_id = i.appointment_id
                LEFT JOIN medical_records mr ON a.appointment_id = mr.appointment_id
                {where_clause}
                ORDER BY a.start_time DESC
                LIMIT %s
                """,
                params,
            )
            rows = cur.fetchall()

    for r in rows:
        r["consultation_fee"] = to_float(r["consultation_fee"])
        if r["invoice_amount"] is not None:
            r["invoice_amount"] = to_float(r["invoice_amount"])
        r["start_time"] = r["start_time"].astimezone(PKT).isoformat()
        r["end_time"] = r["end_time"].astimezone(PKT).isoformat()
    return rows


@app.post("/api/appointments", status_code=201)
def book_appointment_endpoint(payload: AppointmentCreate):
    """Calls PL/pgSQL CALL book_appointment(...) backed by btree_gist EXCLUDE constraint."""
    start_dt = payload.start_time if payload.start_time.tzinfo else payload.start_time.replace(tzinfo=PKT)
    end_dt = payload.end_time if payload.end_time.tzinfo else payload.end_time.replace(tzinfo=PKT)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    "CALL book_appointment(%s, %s, %s, %s, %s, NULL);",
                    (payload.patient_id, payload.doctor_id, start_dt, end_dt, payload.timezone),
                )
                row = cur.fetchone()
                new_id = list(row.values())[0]
            except Exception as exc:
                code = getattr(exc, "pgcode", None)
                msg = str(exc).split("\n")[0]
                if code == "23P01":
                    raise HTTPException(status_code=409, detail=msg)
                if code in ("P0001", "22007", "23503"):
                    raise HTTPException(status_code=400, detail=msg)
                raise HTTPException(status_code=500, detail=msg)

    return {
        "appointment_id": new_id,
        "patient_id": payload.patient_id,
        "doctor_id": payload.doctor_id,
        "start_time": start_dt.astimezone(PKT).isoformat(),
        "end_time": end_dt.astimezone(PKT).isoformat(),
        "status": "scheduled",
    }


@app.patch("/api/appointments/{appointment_id}/status")
def update_appointment_status(appointment_id: int, payload: AppointmentStatusUpdate):
    """Updates appointment status; setting 'completed' fires trg_auto_invoice."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    """
                    UPDATE appointments
                    SET status = %s
                    WHERE appointment_id = %s
                    RETURNING appointment_id, status
                    """,
                    (payload.status, appointment_id),
                )
                updated = cur.fetchone()
            except Exception as exc:
                if getattr(exc, "pgcode", None) == "23P01":
                    raise HTTPException(
                        status_code=409,
                        detail="Cannot re-open appointment: another scheduled visit already occupies this slot.",
                    )
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])

            if not updated:
                raise HTTPException(status_code=404, detail="Appointment not found.")

            cur.execute(
                """
                SELECT invoice_id, amount, status, issued_at, paid_at
                FROM invoices
                WHERE appointment_id = %s
                """,
                (appointment_id,),
            )
            invoice = cur.fetchone()
            if invoice:
                invoice["amount"] = to_float(invoice["amount"])

    return {
        "appointment_id": updated["appointment_id"],
        "status": updated["status"],
        "auto_generated_invoice": invoice,
    }


# ---------------------------------------------------------------------------
# Medical Records & Prescriptions (Doctor Clinical Workspace)
# ---------------------------------------------------------------------------
@app.post("/api/appointments/{appointment_id}/record", status_code=201)
def save_clinical_record(appointment_id: int, payload: ClinicalRecordCreate):
    """Atomically completes the appointment (firing trg_auto_invoice), saves record & prescriptions."""
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT status FROM appointments WHERE appointment_id = %s;", (appointment_id,))
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            if appt["status"] in ("cancelled", "no_show"):
                raise HTTPException(status_code=400, detail="Cannot record a clinical visit for a cancelled or no-show appointment.")

            if appt["status"] != "completed":
                cur.execute(
                    "UPDATE appointments SET status = 'completed' WHERE appointment_id = %s;",
                    (appointment_id,),
                )

            cur.execute(
                """
                INSERT INTO medical_records (appointment_id, diagnosis, notes)
                VALUES (%s, %s, %s)
                ON CONFLICT (appointment_id)
                DO UPDATE SET diagnosis = EXCLUDED.diagnosis, notes = EXCLUDED.notes
                RETURNING record_id
                """,
                (appointment_id, payload.diagnosis.strip(), (payload.notes or "").strip()),
            )
            record_id = cur.fetchone()["record_id"]

            if payload.prescriptions:
                cur.execute("DELETE FROM prescriptions WHERE record_id = %s;", (record_id,))
                for item in payload.prescriptions:
                    cur.execute(
                        """
                        INSERT INTO prescriptions (record_id, medicine_name, dosage, duration_days)
                        VALUES (%s, %s, %s, %s)
                        """,
                        (record_id, item.medicine_name.strip(), item.dosage.strip(), item.duration_days),
                    )

            cur.execute(
                "SELECT invoice_id, amount, status FROM invoices WHERE appointment_id = %s;",
                (appointment_id,),
            )
            inv = cur.fetchone()
            if inv:
                inv["amount"] = to_float(inv["amount"])

    return {
        "record_id": record_id,
        "appointment_id": appointment_id,
        "prescriptions_saved": len(payload.prescriptions),
        "invoice": inv,
    }


@app.get("/api/medical-records")
def list_medical_records(limit: int = Query(default=40, ge=1, le=200)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    mr.record_id,
                    mr.appointment_id,
                    pu.full_name AS patient_name,
                    du.full_name AS doctor_name,
                    d.name AS department_name,
                    mr.diagnosis,
                    mr.notes,
                    mr.created_at
                FROM medical_records mr
                JOIN appointments a ON mr.appointment_id = a.appointment_id
                JOIN users pu ON a.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments d ON doc.dept_id = d.dept_id
                ORDER BY mr.created_at DESC
                LIMIT %s
                """,
                (limit,),
            )
            records = cur.fetchall()
            if not records:
                return []

            rec_ids = [r["record_id"] for r in records]
            cur.execute(
                """
                SELECT prescription_id, record_id, medicine_name, dosage, duration_days
                FROM prescriptions
                WHERE record_id = ANY(%s)
                ORDER BY prescription_id
                """,
                (rec_ids,),
            )
            rx_map = {}
            for rx in cur.fetchall():
                rx_map.setdefault(rx["record_id"], []).append({
                    "prescription_id": rx["prescription_id"],
                    "medicine_name": rx["medicine_name"],
                    "dosage": rx["dosage"],
                    "duration_days": rx["duration_days"],
                })

    for r in records:
        r["prescriptions"] = rx_map.get(r["record_id"], [])
    return records


# ---------------------------------------------------------------------------
# Invoices (Automated Billing View)
# ---------------------------------------------------------------------------
@app.get("/api/invoices")
def list_invoices(
    status: Optional[Literal["unpaid", "paid", "void"]] = None,
    limit: int = Query(default=60, ge=1, le=200),
):
    where_clause = "WHERE i.status = %s" if status else ""
    params = [status, limit] if status else [limit]

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    i.invoice_id,
                    i.appointment_id,
                    pu.full_name AS patient_name,
                    du.full_name AS doctor_name,
                    d.name AS department_name,
                    i.amount,
                    i.status,
                    i.issued_at,
                    i.paid_at
                FROM invoices i
                JOIN appointments a ON i.appointment_id = a.appointment_id
                JOIN users pu ON a.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments d ON doc.dept_id = d.dept_id
                {where_clause}
                ORDER BY i.issued_at DESC
                LIMIT %s
                """,
                params,
            )
            rows = cur.fetchall()
    for r in rows:
        r["amount"] = to_float(r["amount"])
    return rows


@app.patch("/api/invoices/{invoice_id}/pay")
def mark_invoice_paid(invoice_id: int):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE invoices
                SET status = 'paid', paid_at = NOW()
                WHERE invoice_id = %s AND status = 'unpaid'
                RETURNING invoice_id, amount, status, paid_at
                """,
                (invoice_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Unpaid invoice not found.")
    row["amount"] = to_float(row["amount"])
    return row


# ---------------------------------------------------------------------------
# Admin Analytics (Driven by PostgreSQL Views & Window Functions)
# ---------------------------------------------------------------------------
@app.get("/api/analytics/summary")
def analytics_summary():
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    (SELECT COUNT(*) FROM patients) AS total_patients,
                    (SELECT COUNT(*) FROM doctors) AS total_doctors,
                    (SELECT COUNT(*) FROM appointments) AS total_appointments,
                    (SELECT COUNT(*) FROM appointments WHERE status = 'scheduled') AS scheduled_appointments,
                    (SELECT COALESCE(SUM(amount), 0) FROM invoices WHERE status = 'paid') AS total_collected_revenue,
                    (SELECT COALESCE(SUM(amount), 0) FROM invoices WHERE status = 'unpaid') AS total_pending_revenue
                """
            )
            kpis = cur.fetchone()
            kpis["total_collected_revenue"] = to_float(kpis["total_collected_revenue"])
            kpis["total_pending_revenue"] = to_float(kpis["total_pending_revenue"])

            cur.execute("SELECT * FROM vw_department_analytics ORDER BY collected_revenue DESC;")
            departments = cur.fetchall()
            for d in departments:
                d["no_show_rate_pct"] = to_float(d["no_show_rate_pct"])
                d["collected_revenue"] = to_float(d["collected_revenue"])

            cur.execute(
                """
                SELECT *
                FROM vw_doctor_monthly_revenue
                WHERE revenue_month = (SELECT MAX(revenue_month) FROM vw_doctor_monthly_revenue)
                ORDER BY monthly_revenue_rank, doctor_name
                LIMIT 10
                """
            )
            top_doctors = cur.fetchall()
            for doc in top_doctors:
                doc["total_billed"] = to_float(doc["total_billed"])
                doc["total_collected"] = to_float(doc["total_collected"])

            cur.execute("SELECT * FROM vw_peak_booking_hours ORDER BY booking_hour;")
            peak_hours = cur.fetchall()

    return {
        "kpis": kpis,
        "department_analytics": departments,
        "top_doctors_latest_month": top_doctors,
        "peak_booking_hours": peak_hours,
    }


# ---------------------------------------------------------------------------
# Live RBAC Security Check (for Viva Demonstration)
# ---------------------------------------------------------------------------
@app.get("/api/rbac-demo")
def rbac_demo(role: str = Query(default="clinic_receptionist")):
    """Tests live PostgreSQL role permissions against medical_records using SET LOCAL ROLE."""
    if role not in ALLOWED_RBAC_ROLES:
        raise HTTPException(status_code=400, detail=f"Role must be one of {sorted(ALLOWED_RBAC_ROLES)}.")

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(sql.SQL("SET LOCAL ROLE {};").format(sql.Identifier(role)))
                cur.execute("SELECT record_id, appointment_id, diagnosis FROM medical_records LIMIT 3;")
                rows = cur.fetchall()
                return {
                    "role": role,
                    "access_granted": True,
                    "sample_records": rows,
                    "message": f"Role '{role}' is authorized to read medical_records.",
                }
            except Exception as exc:
                code = getattr(exc, "pgcode", None)
                return {
                    "role": role,
                    "access_granted": False,
                    "pgcode": code,
                    "message": str(exc).split("\n")[0],
                }

# ---------------------------------------------------------------------------
# Security Lockdown: Remove legacy unauthenticated v1 /api/* routes
# Keeps /api/health (status badge) and all JWT/RBAC-guarded /api/v2/* routes.
# Legacy v1 demo code remains archived under Git tag 'v1-proposal-base'.
# ---------------------------------------------------------------------------
_ALLOWED_NON_V2_PATHS = {
    p
    for p in (
        "/",
        "/api/health",
        app.openapi_url,
        app.docs_url,
        app.redoc_url,
        getattr(app, "swagger_ui_oauth2_redirect_url", None),
    )
    if p
}


def _is_allowed_route(path: str) -> bool:
    if path in _ALLOWED_NON_V2_PATHS:
        return True
    if path == "/api/v2" or path.startswith("/api/v2/"):
        return True
    if path.startswith("/api/"):
        return False
    return True


app.router.routes[:] = [
    r for r in app.router.routes
    if _is_allowed_route(getattr(r, "path", ""))
]
app.openapi_schema = None
