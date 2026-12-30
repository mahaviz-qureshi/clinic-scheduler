"""
Clinic OS v2.0 API Router (/api/v2/*)
All clinical, billing, staff, and admin routes enforce server-side JWT + RBAC guards.
"""

import secrets
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional

import psycopg2
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, Field

from backend.auth import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_user,
    hash_password,
    is_argon2_hash,
    require_roles,
    verify_password,
    write_audit_log,
)
from backend.db import get_conn

router = APIRouter(prefix="/api/v2", tags=["Clinic OS v2"])

# Pakistan Standard Time (UTC+5, no DST — avoids Windows tzdata dependency)
PKT = timezone(timedelta(hours=5))
PAYMENT_METHODS = r"^(cash|card|jazzcash|easypaisa|bank_transfer)$"
ALLOWED_RBAC_ROLES = {"clinic_receptionist", "clinic_doctor", "clinic_admin"}


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------
def _to_pkt_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=PKT)
    return dt.astimezone(PKT)


def _money(value) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _get_settings(cur) -> dict:
    cur.execute("SELECT * FROM clinic_settings WHERE setting_id = 1;")
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=500, detail="clinic_settings row (setting_id=1) is missing.")
    return dict(row)


def _attach_prescriptions(cur, rows: list) -> list:
    record_ids = [r["record_id"] for r in rows if r.get("record_id")]
    rx_map = {rid: [] for rid in record_ids}
    if record_ids:
        cur.execute(
            """
            SELECT prescription_id, record_id, medicine_name, dosage, duration_days
            FROM prescriptions
            WHERE record_id = ANY(%s)
            ORDER BY prescription_id
            """,
            (record_ids,),
        )
        for rx in cur.fetchall():
            rx_map[rx["record_id"]].append(rx)
    for r in rows:
        rid = r.get("record_id")
        r["prescriptions"] = rx_map.get(rid, []) if rid else []
    return rows


def _attach_doctor_schedules(cur, docs: list) -> list:
    doc_ids = [d["doctor_id"] for d in docs]
    sched_map = {did: [] for did in doc_ids}
    if doc_ids:
        cur.execute(
            """
            SELECT doctor_id, day_of_week,
                   TO_CHAR(start_time, 'HH24:MI') AS start_time,
                   TO_CHAR(end_time, 'HH24:MI') AS end_time
            FROM doctor_schedules
            WHERE doctor_id = ANY(%s)
            ORDER BY day_of_week, start_time
            """,
            (doc_ids,),
        )
        for s in cur.fetchall():
            sched_map[s["doctor_id"]].append(
                {"day_of_week": s["day_of_week"], "start_time": s["start_time"], "end_time": s["end_time"]}
            )
    for d in docs:
        d["schedules"] = sched_map.get(d["doctor_id"], [])
    return docs


def _check_followup_eligibility(cur, patient_id: int, doctor_id: int) -> dict:
    settings = _get_settings(cur)
    free_days = int(settings["followup_free_days"])
    discount_pct = float(settings["followup_discount_pct"])

    cur.execute(
        "SELECT dept.consultation_fee FROM doctors doc JOIN departments dept ON doc.dept_id = dept.dept_id WHERE doc.doctor_id = %s",
        (doctor_id,),
    )
    fee_row = cur.fetchone()
    base_fee = _money(fee_row["consultation_fee"]) if fee_row else Decimal("0.00")

    cur.execute(
        """
        SELECT appointment_id, start_time,
               ((NOW() AT TIME ZONE 'Asia/Karachi')::date - (start_time AT TIME ZONE 'Asia/Karachi')::date) AS days_ago
        FROM appointments
        WHERE patient_id = %s AND doctor_id = %s AND status = 'completed'
        ORDER BY start_time DESC
        LIMIT 1
        """,
        (patient_id, doctor_id),
    )
    last_visit = cur.fetchone()
    eligible = bool(last_visit and free_days > 0 and last_visit["days_ago"] is not None and 0 <= int(last_visit["days_ago"]) <= free_days)
    suggested_fee = _money(base_fee * (Decimal("100") - Decimal(str(discount_pct))) / Decimal("100")) if eligible else base_fee

    return {
        "eligible": eligible,
        "followup_window_days": free_days,
        "discount_pct": discount_pct if eligible else 0.0,
        "base_fee": float(base_fee),
        "suggested_fee": float(suggested_fee),
        "last_appointment_id": last_visit["appointment_id"] if last_visit else None,
        "last_visit_date": last_visit["start_time"].astimezone(PKT).date().isoformat() if last_visit else None,
        "days_since_last": int(last_visit["days_ago"]) if last_visit and last_visit["days_ago"] is not None else None,
    }


def _recalc_invoice(cur, invoice_id: int) -> dict:
    cur.execute("SELECT invoice_id, amount, status, paid_at FROM invoices WHERE invoice_id = %s FOR UPDATE", (invoice_id,))
    inv = cur.fetchone()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found.")

    cur.execute("SELECT COALESCE(SUM(line_total), 0) AS total, COUNT(*) AS cnt FROM invoice_items WHERE invoice_id = %s", (invoice_id,))
    item_agg = cur.fetchone()
    has_items = int(item_agg["cnt"]) > 0
    total = max(Decimal("0.00"), _money(item_agg["total"])) if has_items else _money(inv["amount"])

    cur.execute("SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = %s", (invoice_id,))
    paid_total = _money(cur.fetchone()["paid"])
    cur.execute("SELECT COALESCE(SUM(amount), 0) AS refunded FROM refunds WHERE invoice_id = %s", (invoice_id,))
    refunded_total = _money(cur.fetchone()["refunded"])

    net_paid = paid_total - refunded_total
    is_legacy_paid = inv["status"] == "paid" and paid_total == Decimal("0.00") and refunded_total == Decimal("0.00") and not has_items

    if inv["status"] == "void":
        new_status, new_paid_at, balance_due = "void", inv["paid_at"], Decimal("0.00")
    elif is_legacy_paid:
        new_status, new_paid_at, balance_due = "paid", inv["paid_at"], Decimal("0.00")
    elif total == Decimal("0.00") or net_paid >= total:
        new_status, new_paid_at, balance_due = "paid", inv["paid_at"] or datetime.now(timezone.utc), Decimal("0.00")
    else:
        new_status, new_paid_at, balance_due = "unpaid", None, max(Decimal("0.00"), total - net_paid)

    cur.execute("UPDATE invoices SET amount = %s, status = %s, paid_at = %s WHERE invoice_id = %s", (total, new_status, new_paid_at, invoice_id))
    return {
        "invoice_id": invoice_id, "amount": float(total), "status": new_status, "paid_at": new_paid_at,
        "paid_total": float(paid_total), "refunded_total": float(refunded_total),
        "net_paid": float(net_paid), "balance_due": float(balance_due),
    }


def _build_slip(cur, appointment_id: int, include_notes: bool = False) -> dict:
    notes_col = "mr.notes," if include_notes else "NULL::text AS notes,"
    cur.execute(
        f"""
        SELECT
            a.appointment_id, COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
            a.token_code, a.visit_type, a.is_followup_free, a.start_time, a.end_time, a.status,
            a.checked_in_at, a.consultation_started_at, a.handed_over_at, a.cancel_reason,
            pu.user_id AS patient_id, pu.full_name AS patient_name, p.phone AS patient_phone,
            p.blood_group AS patient_blood_group, p.gender AS patient_gender,
            p.allergies AS patient_allergies, p.chronic_conditions AS patient_chronic_conditions,
            CASE WHEN p.dob IS NOT NULL THEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, p.dob))::int ELSE NULL END AS patient_age,
            du.user_id AS doctor_id, du.full_name AS doctor_name, doc.license_no AS doctor_license,
            doc.qualification AS doctor_qualification, dept.name AS department_name, dept.consultation_fee,
            v.bp_systolic, v.bp_diastolic, v.temperature_f, v.pulse_bpm, v.spo2_pct, v.weight_kg,
            mr.record_id, mr.chief_complaint, mr.diagnosis, {notes_col}
            mr.lab_tests, mr.revisit_days, mr.revisit_date, mr.prescription_printed_at,
            COALESCE(mr.print_count, 0) AS print_count,
            inv.invoice_id, inv.amount AS invoice_amount, inv.status AS invoice_status, inv.paid_at AS invoice_paid_at
        FROM appointments a
        JOIN patients p ON a.patient_id = p.patient_id
        JOIN users pu ON p.patient_id = pu.user_id
        JOIN doctors doc ON a.doctor_id = doc.doctor_id
        JOIN users du ON doc.doctor_id = du.user_id
        JOIN departments dept ON doc.dept_id = dept.dept_id
        LEFT JOIN patient_vitals v ON v.appointment_id = a.appointment_id
        LEFT JOIN medical_records mr ON mr.appointment_id = a.appointment_id
        LEFT JOIN invoices inv ON inv.appointment_id = a.appointment_id
        WHERE a.appointment_id = %s
        """,
        (appointment_id,),
    )
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    slip = dict(row)
    _attach_prescriptions(cur, [slip])
    slip["is_duplicate"] = int(slip.get("print_count") or 0) > 1
    slip["clinic"] = _get_settings(cur)

    if slip.get("invoice_id"):
        cur.execute("SELECT item_id, item_type, description, quantity, unit_price, line_total FROM invoice_items WHERE invoice_id = %s ORDER BY item_id", (slip["invoice_id"],))
        slip["invoice_items"] = cur.fetchall()
        cur.execute("SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = %s", (slip["invoice_id"],))
        paid_total = _money(cur.fetchone()["paid"])
        cur.execute("SELECT COALESCE(SUM(amount), 0) AS refunded FROM refunds WHERE invoice_id = %s", (slip["invoice_id"],))
        refunded_total = _money(cur.fetchone()["refunded"])
        net_paid = paid_total - refunded_total
        inv_amt = _money(slip["invoice_amount"] or 0)
        cur.execute(
            "SELECT payment_id, amount, method, reference_no, received_at FROM payments WHERE invoice_id = %s ORDER BY payment_id",
            (slip["invoice_id"],),
        )
        slip["payments"] = [dict(p) for p in cur.fetchall()]
        if slip["invoice_status"] == "paid" and paid_total == 0 and not slip["invoice_items"]:
            slip["paid_total"], slip["balance_due"] = float(inv_amt), 0.0
        elif slip["invoice_status"] == "void":
            slip["paid_total"], slip["balance_due"] = float(net_paid), 0.0
        else:
            slip["paid_total"], slip["balance_due"] = float(net_paid), float(max(Decimal("0.00"), inv_amt - net_paid))
    else:
        slip["invoice_items"], slip["payments"], slip["paid_total"], slip["balance_due"] = [], [], 0.0, 0.0
    return slip


def _build_token_response(user: dict) -> dict:
    clean_user = {
        "user_id": user["user_id"], "full_name": user["full_name"], "email": user["email"],
        "role": user["role"], "is_active": user.get("is_active", True),
    }
    return {
        "access_token": create_access_token(clean_user),
        "refresh_token": create_refresh_token(clean_user),
        "token_type": "bearer",
        "user": clean_user,
    }


def _assert_appointment_access(appt_row: dict, user: dict) -> None:
    role = user["role"]
    if role in ("admin", "receptionist"):
        return
    if role == "doctor" and int(appt_row["doctor_id"]) == int(user["user_id"]):
        return
    if role == "patient" and int(appt_row["patient_id"]) == int(user["user_id"]):
        return
    raise HTTPException(status_code=403, detail="You are not authorized to access this appointment.")


def _upsert_vitals(cur, appointment_id: int, vitals, recorded_by: int) -> None:
    cur.execute(
        """
        INSERT INTO patient_vitals
            (appointment_id, bp_systolic, bp_diastolic, temperature_f, pulse_bpm, spo2_pct, weight_kg, recorded_by, recorded_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW())
        ON CONFLICT (appointment_id)
        DO UPDATE SET
            bp_systolic = EXCLUDED.bp_systolic, bp_diastolic = EXCLUDED.bp_diastolic,
            temperature_f = EXCLUDED.temperature_f, pulse_bpm = EXCLUDED.pulse_bpm,
            spo2_pct = EXCLUDED.spo2_pct, weight_kg = EXCLUDED.weight_kg,
            recorded_by = EXCLUDED.recorded_by, recorded_at = NOW()
        """,
        (appointment_id, vitals.bp_systolic, vitals.bp_diastolic, vitals.temperature_f,
         vitals.pulse_bpm, vitals.spo2_pct, vitals.weight_kg, recorded_by),
    )


# ---------------------------------------------------------------------------
# Pydantic Schemas
# ---------------------------------------------------------------------------
class LoginRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class PatientRegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=8, max_length=128)
    dob: date
    phone: str = Field(..., min_length=7, max_length=30)
    blood_group: Optional[str] = Field(default=None, max_length=5)
    gender: Optional[str] = Field(default=None, pattern=r"^(male|female|other)$")
    emergency_contact: Optional[str] = Field(default=None, max_length=30)
    allergies: Optional[str] = Field(default=None, max_length=500)
    chronic_conditions: Optional[str] = Field(default=None, max_length=500)


class ClinicSettingsUpdate(BaseModel):
    clinic_name: str = Field(..., min_length=2, max_length=150)
    tagline: str = Field(default="", max_length=200)
    address: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=50)
    email: str = Field(default="", max_length=150)
    currency: str = Field(default="PKR", min_length=2, max_length=10)
    slot_minutes: int = Field(..., ge=10, le=120)
    followup_free_days: int = Field(..., ge=0, le=90)
    followup_discount_pct: float = Field(..., ge=0, le=100)
    max_receptionist_discount_pct: float = Field(..., ge=0, le=100)
    cancel_free_hours: int = Field(..., ge=0, le=72)
    receipt_footer: str = Field(default="", max_length=400)


class ScheduleWindowInput(BaseModel):
    day_of_week: int = Field(..., ge=0, le=6)
    start_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(..., pattern=r"^\d{2}:\d{2}$")


class DoctorCreateInput(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=8, max_length=128)
    dept_id: int
    license_no: str = Field(..., min_length=3, max_length=60)
    qualification: Optional[str] = Field(default="", max_length=200)
    payout_pct: float = Field(default=70.0, ge=0, le=100)
    bio: Optional[str] = Field(default="", max_length=500)
    schedules: List[ScheduleWindowInput] = Field(..., min_length=1)


class DoctorUpdateInput(BaseModel):
    dept_id: Optional[int] = None
    qualification: Optional[str] = Field(default=None, max_length=200)
    payout_pct: Optional[float] = Field(default=None, ge=0, le=100)
    bio: Optional[str] = Field(default=None, max_length=500)
    is_active: Optional[bool] = None


class ReceptionistCreateInput(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    password: str = Field(..., min_length=8, max_length=128)


class UserStatusUpdate(BaseModel):
    is_active: bool


class AdminResetPasswordInput(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)


class MedicineCreateInput(BaseModel):
    brand_name: str = Field(..., min_length=1, max_length=150)
    generic_name: Optional[str] = Field(default="", max_length=200)
    form: str = Field(default="Tablet", min_length=1, max_length=50)
    default_dosage: str = Field(default="1-0-1 after meal", min_length=1, max_length=150)
    default_days: int = Field(default=5, ge=1, le=365)


class DoctorLeaveCreateInput(BaseModel):
    doctor_id: int
    leave_date: date
    reason: Optional[str] = Field(default="", max_length=300)


class PatientCreateInput(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: Optional[str] = Field(default=None, max_length=150)
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)
    dob: date
    phone: str = Field(..., min_length=7, max_length=30)
    blood_group: Optional[str] = Field(default=None, max_length=5)
    gender: Optional[str] = Field(default=None, pattern=r"^(male|female|other)$")
    emergency_contact: Optional[str] = Field(default=None, max_length=30)
    allergies: Optional[str] = Field(default=None, max_length=500)
    chronic_conditions: Optional[str] = Field(default=None, max_length=500)


class PatientUpdateInput(BaseModel):
    phone: Optional[str] = Field(default=None, min_length=7, max_length=30)
    blood_group: Optional[str] = Field(default=None, max_length=5)
    gender: Optional[str] = Field(default=None, pattern=r"^(male|female|other)$")
    emergency_contact: Optional[str] = Field(default=None, max_length=30)
    allergies: Optional[str] = Field(default=None, max_length=500)
    chronic_conditions: Optional[str] = Field(default=None, max_length=500)


class VitalsInput(BaseModel):
    bp_systolic: Optional[int] = Field(default=None, ge=40, le=300)
    bp_diastolic: Optional[int] = Field(default=None, ge=20, le=200)
    temperature_f: Optional[float] = Field(default=None, ge=90.0, le=110.0)
    pulse_bpm: Optional[int] = Field(default=None, ge=30, le=250)
    spo2_pct: Optional[int] = Field(default=None, ge=50, le=100)
    weight_kg: Optional[float] = Field(default=None, ge=0.5, le=400.0)


class CheckInRequest(BaseModel):
    vitals: Optional[VitalsInput] = None


class AppointmentBookRequest(BaseModel):
    patient_id: int
    doctor_id: int
    visit_type: str = Field(default="scheduled", pattern=r"^(scheduled|walk_in|follow_up|emergency)$")
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    payment_mode: str = Field(default="later", pattern=r"^(now|later|waive)$")
    payment_method: Optional[str] = Field(default="cash", pattern=PAYMENT_METHODS)
    reference_no: Optional[str] = Field(default="", max_length=100)
    discount_amount: float = Field(default=0.0, ge=0)
    discount_reason: Optional[str] = Field(default="", max_length=200)


class CancelRequest(BaseModel):
    reason: str = Field(..., min_length=2, max_length=300)


class ConflictTestRequest(BaseModel):
    appointment_id: int


class RxItemInput(BaseModel):
    medicine_name: str = Field(..., min_length=1, max_length=150)
    dosage: str = Field(..., min_length=1, max_length=150)
    duration_days: int = Field(default=5, ge=1, le=365)


class ConsultationInput(BaseModel):
    chief_complaint: Optional[str] = Field(default="", max_length=500)
    diagnosis: str = Field(..., min_length=2, max_length=500)
    notes: Optional[str] = Field(default="", max_length=2000)
    lab_tests: Optional[str] = Field(default="", max_length=1000)
    revisit_days: Optional[int] = Field(default=None, ge=1, le=365)
    prescriptions: List[RxItemInput] = Field(default_factory=list)


class InvoiceItemCreateInput(BaseModel):
    item_type: str = Field(..., pattern=r"^(procedure|lab_test|discount|tax|misc)$")
    description: str = Field(..., min_length=2, max_length=200)
    quantity: int = Field(default=1, ge=1, le=100)
    unit_price: float


class PaymentCreateInput(BaseModel):
    amount: float = Field(..., gt=0)
    method: str = Field(..., pattern=PAYMENT_METHODS)
    reference_no: Optional[str] = Field(default="", max_length=100)


class RefundCreateInput(BaseModel):
    amount: float = Field(..., gt=0)
    method: str = Field(..., pattern=PAYMENT_METHODS)
    reason: str = Field(..., min_length=3, max_length=300)


class VoidInvoiceInput(BaseModel):
    reason: str = Field(..., min_length=3, max_length=300)


class ZReportCloseInput(BaseModel):
    closing_date: Optional[date] = None
    counted_cash: float = Field(..., ge=0)
    notes: Optional[str] = Field(default="", max_length=500)


# ---------------------------------------------------------------------------
# 1. Authentication & Session Endpoints
# ---------------------------------------------------------------------------
@router.post("/auth/login")
def v2_login(payload: LoginRequest):
    email_clean = payload.email.strip().lower()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT user_id, full_name, email, password_hash, role, is_active FROM users WHERE LOWER(email) = %s", (email_clean,))
            user = cur.fetchone()
            if not user:
                raise HTTPException(status_code=401, detail="Invalid email or password.")
            if not user["is_active"]:
                raise HTTPException(status_code=403, detail="This account has been deactivated.")
            if not is_argon2_hash(user["password_hash"]):
                raise HTTPException(status_code=401, detail="Password uses a legacy format. Run bootstrap_auth or ask Admin to reset it.")
            if not verify_password(payload.password, user["password_hash"]):
                raise HTTPException(status_code=401, detail="Invalid email or password.")
            write_audit_log(cur, user["user_id"], "user", user["user_id"], "LOGIN", None, {"role": user["role"]})
            return _build_token_response(dict(user))


@router.post("/auth/refresh")
def v2_refresh(payload: RefreshRequest):
    claims = decode_token(payload.refresh_token, expected_type="refresh")
    user_id = int(claims["sub"])
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT user_id, full_name, email, role, is_active FROM users WHERE user_id = %s", (user_id,))
            user = cur.fetchone()
    if not user or not user["is_active"]:
        raise HTTPException(status_code=401, detail="Account unavailable.")
    return _build_token_response(dict(user))


@router.post("/auth/register", status_code=201)
def v2_register_patient(payload: PatientRegisterRequest):
    email_clean = payload.email.strip().lower()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    "INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES (%s, %s, %s, 'patient', TRUE) RETURNING user_id, full_name, email, role, is_active",
                    (payload.full_name.strip(), email_clean, hash_password(payload.password)),
                )
                user_row = dict(cur.fetchone())
                cur.execute(
                    "INSERT INTO patients (patient_id, dob, blood_group, phone, emergency_contact, gender, allergies, chronic_conditions) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                    (user_row["user_id"], payload.dob, payload.blood_group.strip() if payload.blood_group else None,
                     payload.phone.strip(), payload.emergency_contact.strip() if payload.emergency_contact else None,
                     payload.gender, payload.allergies.strip() if payload.allergies else None,
                     payload.chronic_conditions.strip() if payload.chronic_conditions else None),
                )
                write_audit_log(cur, user_row["user_id"], "patient", user_row["user_id"], "SELF_REGISTER")
                return _build_token_response(user_row)
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="An account with this email already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.get("/auth/me")
def v2_me(user: dict = Depends(get_current_user)):
    profile = None
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if user["role"] == "doctor":
                cur.execute(
                    "SELECT doc.doctor_id, doc.dept_id, dept.name AS department_name, doc.license_no, doc.qualification, doc.payout_pct, doc.bio FROM doctors doc JOIN departments dept ON doc.dept_id = dept.dept_id WHERE doc.doctor_id = %s",
                    (user["user_id"],),
                )
                profile = cur.fetchone()
            elif user["role"] == "patient":
                cur.execute("SELECT patient_id, dob, blood_group, gender, phone, emergency_contact, allergies, chronic_conditions FROM patients WHERE patient_id = %s", (user["user_id"],))
                profile = cur.fetchone()
    return {"user": user, "profile": profile}


@router.post("/auth/change-password")
def v2_change_password(payload: ChangePasswordRequest, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT password_hash FROM users WHERE user_id = %s", (user["user_id"],))
            row = cur.fetchone()
            if not row or not verify_password(payload.current_password, row["password_hash"]):
                raise HTTPException(status_code=400, detail="Current password is incorrect.")
            cur.execute("UPDATE users SET password_hash = %s WHERE user_id = %s", (hash_password(payload.new_password), user["user_id"]))
            write_audit_log(cur, user["user_id"], "user", user["user_id"], "PASSWORD_CHANGED")
    return {"ok": True, "message": "Password updated successfully."}


# ---------------------------------------------------------------------------
# 2. Public White-Label Branding & Privacy-Safe Waiting Room TV Board
# ---------------------------------------------------------------------------
@router.get("/public/branding")
def get_public_branding():
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            s = _get_settings(cur)
            return {k: s[k] for k in ("clinic_name", "tagline", "address", "phone", "email", "currency", "slot_minutes", "receipt_footer")}


@router.get("/public/queue-board")
def get_public_queue_board():
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM vw_live_queue_board LIMIT 60;")
            rows = cur.fetchall()
            settings = _get_settings(cur)
            return {"clinic_name": settings["clinic_name"], "updated_at": datetime.now(PKT).isoformat(), "entries": rows}


# ---------------------------------------------------------------------------
# 3. Clinic Settings & Business Rules
# ---------------------------------------------------------------------------
@router.get("/settings")
def get_clinic_settings(_user: dict = Depends(require_roles("admin", "doctor", "receptionist"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            return _get_settings(cur)


@router.put("/settings")
def update_clinic_settings(payload: ClinicSettingsUpdate, admin: dict = Depends(require_roles("admin"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            old = _get_settings(cur)
            cur.execute(
                """
                UPDATE clinic_settings
                SET clinic_name = %s, tagline = %s, address = %s, phone = %s, email = %s,
                    currency = %s, slot_minutes = %s, followup_free_days = %s, followup_discount_pct = %s,
                    max_receptionist_discount_pct = %s, cancel_free_hours = %s, receipt_footer = %s, updated_at = NOW()
                WHERE setting_id = 1 RETURNING *
                """,
                (payload.clinic_name.strip(), payload.tagline.strip(), payload.address.strip(), payload.phone.strip(),
                 payload.email.strip(), payload.currency.strip().upper(), payload.slot_minutes, payload.followup_free_days,
                 payload.followup_discount_pct, payload.max_receptionist_discount_pct, payload.cancel_free_hours,
                 payload.receipt_footer.strip()),
            )
            updated = dict(cur.fetchone())
            write_audit_log(cur, admin["user_id"], "clinic_settings", 1, "UPDATE", old, updated)
            return updated


# ---------------------------------------------------------------------------
# 4. Departments, Staff, Doctors, Leaves & Medicine Catalog
# ---------------------------------------------------------------------------
@router.get("/departments")
def list_departments(_user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT dept_id, name, consultation_fee FROM departments ORDER BY name;")
            return cur.fetchall()


@router.get("/doctors")
def list_doctors(user: dict = Depends(get_current_user)):
    payout_col = "doc.payout_pct," if user["role"] == "admin" else "NULL::numeric AS payout_pct,"
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT doc.doctor_id, u.full_name, u.email, u.is_active, doc.dept_id,
                       dept.name AS department_name, dept.consultation_fee,
                       doc.license_no, doc.qualification, {payout_col} doc.bio
                FROM doctors doc
                JOIN users u ON doc.doctor_id = u.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                ORDER BY u.is_active DESC, dept.name, u.full_name
                """
            )
            return _attach_doctor_schedules(cur, [dict(r) for r in cur.fetchall()])


@router.get("/staff/users")
def list_staff_users(_admin: dict = Depends(require_roles("admin"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT user_id, full_name, email, role, is_active FROM users WHERE role IN ('admin', 'receptionist', 'doctor') ORDER BY role, is_active DESC, full_name")
            return cur.fetchall()


@router.post("/staff/receptionists", status_code=201)
def create_receptionist(payload: ReceptionistCreateInput, admin: dict = Depends(require_roles("admin"))):
    email_clean = payload.email.strip().lower()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    "INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES (%s, %s, %s, 'receptionist', TRUE) RETURNING user_id, full_name, email, role, is_active",
                    (payload.full_name.strip(), email_clean, hash_password(payload.password)),
                )
                row = dict(cur.fetchone())
                write_audit_log(cur, admin["user_id"], "user", row["user_id"], "CREATE_RECEPTIONIST", None, row)
                return row
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="A user with this email already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.post("/staff/doctors", status_code=201)
def create_doctor(payload: DoctorCreateInput, admin: dict = Depends(require_roles("admin"))):
    seen_days = set()
    for s in payload.schedules:
        sh, sm = map(int, s.start_time.split(":"))
        eh, em = map(int, s.end_time.split(":"))
        if not (0 <= sh <= 23 and 0 <= sm <= 59 and 0 <= eh <= 23 and 0 <= em <= 59):
            raise HTTPException(status_code=400, detail="Shift times must be valid 24-hour HH:MM values.")
        if (eh, em) <= (sh, sm):
            raise HTTPException(status_code=400, detail="Shift end time must be after start time.")
        if s.day_of_week in seen_days:
            raise HTTPException(status_code=400, detail="Duplicate shift day selected.")
        seen_days.add(s.day_of_week)

    email_clean, license_clean = payload.email.strip().lower(), payload.license_no.strip().upper()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    "INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES (%s, %s, %s, 'doctor', TRUE) RETURNING user_id",
                    (payload.full_name.strip(), email_clean, hash_password(payload.password)),
                )
                doctor_id = cur.fetchone()["user_id"]
                cur.execute(
                    "INSERT INTO doctors (doctor_id, dept_id, license_no, qualification, payout_pct, bio) VALUES (%s, %s, %s, %s, %s, %s)",
                    (doctor_id, payload.dept_id, license_clean, (payload.qualification or "").strip() or None, payload.payout_pct, (payload.bio or "").strip()),
                )
                for s in payload.schedules:
                    cur.execute("INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time) VALUES (%s, %s, %s, %s)",
                                (doctor_id, s.day_of_week, f"{s.start_time}:00", f"{s.end_time}:00"))
                created = {
                    "doctor_id": doctor_id, "full_name": payload.full_name.strip(), "email": email_clean,
                    "dept_id": payload.dept_id, "license_no": license_clean, "payout_pct": payload.payout_pct,
                    "days_scheduled": sorted(seen_days),
                }
                write_audit_log(cur, admin["user_id"], "doctor", doctor_id, "CREATE_DOCTOR", None, created)
                return created
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="A user with this email or a doctor with this license number already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.patch("/staff/doctors/{doctor_id}")
def update_doctor(doctor_id: int, payload: DoctorUpdateInput, admin: dict = Depends(require_roles("admin"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM doctors WHERE doctor_id = %s", (doctor_id,))
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Doctor not found.")
            cur.execute(
                """
                UPDATE doctors
                SET dept_id = COALESCE(%s, dept_id), qualification = COALESCE(%s, qualification),
                    payout_pct = COALESCE(%s, payout_pct), bio = COALESCE(%s, bio)
                WHERE doctor_id = %s RETURNING *
                """,
                (payload.dept_id, payload.qualification.strip() if payload.qualification is not None else None,
                 payload.payout_pct, payload.bio.strip() if payload.bio is not None else None, doctor_id),
            )
            updated = dict(cur.fetchone())
            if payload.is_active is not None:
                cur.execute("UPDATE users SET is_active = %s WHERE user_id = %s", (payload.is_active, doctor_id))
                updated["is_active"] = payload.is_active
            write_audit_log(cur, admin["user_id"], "doctor", doctor_id, "UPDATE_DOCTOR", dict(existing), updated)
            return updated


@router.patch("/staff/users/{user_id}/status")
def toggle_user_status(user_id: int, payload: UserStatusUpdate, admin: dict = Depends(require_roles("admin"))):
    if int(user_id) == int(admin["user_id"]) and not payload.is_active:
        raise HTTPException(status_code=400, detail="Admin cannot deactivate their own account.")
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("UPDATE users SET is_active = %s WHERE user_id = %s RETURNING user_id, full_name, role, is_active", (payload.is_active, user_id))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="User not found.")
            write_audit_log(cur, admin["user_id"], "user", user_id, "STATUS_TOGGLE", None, dict(row))
            return row


@router.post("/staff/users/{user_id}/reset-password")
def admin_reset_password(user_id: int, payload: AdminResetPasswordInput, admin: dict = Depends(require_roles("admin"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("UPDATE users SET password_hash = %s WHERE user_id = %s RETURNING user_id, email", (hash_password(payload.new_password), user_id))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="User not found.")
            write_audit_log(cur, admin["user_id"], "user", user_id, "ADMIN_PASSWORD_RESET")
            return {"ok": True, "user_id": user_id, "email": row["email"]}


@router.get("/medicines")
def search_medicines(q: str = Query(default=""), limit: int = Query(default=40, ge=1, le=200), _user: dict = Depends(require_roles("admin", "doctor", "receptionist"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if q.strip():
                like = f"%{q.strip()}%"
                cur.execute("SELECT medicine_id, brand_name, generic_name, form, default_dosage, default_days FROM medicine_master WHERE is_active = TRUE AND (brand_name ILIKE %s OR COALESCE(generic_name, '') ILIKE %s) ORDER BY brand_name LIMIT %s", (like, like, limit))
            else:
                cur.execute("SELECT medicine_id, brand_name, generic_name, form, default_dosage, default_days FROM medicine_master WHERE is_active = TRUE ORDER BY brand_name LIMIT %s", (limit,))
            return cur.fetchall()


@router.post("/medicines", status_code=201)
def create_medicine(payload: MedicineCreateInput, user: dict = Depends(require_roles("admin", "doctor"))):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    "INSERT INTO medicine_master (brand_name, generic_name, form, default_dosage, default_days) VALUES (%s, %s, %s, %s, %s) RETURNING *",
                    (payload.brand_name.strip(), (payload.generic_name or "").strip() or None, payload.form.strip(), payload.default_dosage.strip(), payload.default_days),
                )
                row = dict(cur.fetchone())
                write_audit_log(cur, user["user_id"], "medicine", row["medicine_id"], "CREATE", None, row)
                return row
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="Medicine with this brand and form already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.get("/leaves")
def list_doctor_leaves(doctor_id: Optional[int] = None, _user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if doctor_id is not None:
                cur.execute("SELECT dl.leave_id, dl.doctor_id, u.full_name AS doctor_name, dl.leave_date, dl.reason, dl.created_at FROM doctor_leaves dl JOIN users u ON dl.doctor_id = u.user_id WHERE dl.doctor_id = %s ORDER BY dl.leave_date DESC LIMIT 100", (doctor_id,))
            else:
                cur.execute("SELECT dl.leave_id, dl.doctor_id, u.full_name AS doctor_name, dl.leave_date, dl.reason, dl.created_at FROM doctor_leaves dl JOIN users u ON dl.doctor_id = u.user_id ORDER BY dl.leave_date DESC LIMIT 100")
            return cur.fetchall()


@router.post("/leaves", status_code=201)
def add_doctor_leave(payload: DoctorLeaveCreateInput, user: dict = Depends(require_roles("admin", "doctor"))):
    if user["role"] == "doctor" and int(payload.doctor_id) != int(user["user_id"]):
        raise HTTPException(status_code=403, detail="Doctors can only add leaves for their own schedule.")
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute("INSERT INTO doctor_leaves (doctor_id, leave_date, reason, created_by) VALUES (%s, %s, %s, %s) RETURNING *",
                            (payload.doctor_id, payload.leave_date, (payload.reason or "").strip() or None, user["user_id"]))
                row = dict(cur.fetchone())
                write_audit_log(cur, user["user_id"], "doctor_leave", row["leave_id"], "CREATE", None, row)
                return row
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="Leave is already marked for this doctor on that date.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.delete("/leaves/{leave_id}")
def delete_doctor_leave(
    leave_id: int,
    user: dict = Depends(require_roles("admin", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM doctor_leaves WHERE leave_id = %s", (leave_id,))
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Leave entry not found.")
            if user["role"] == "doctor" and int(existing["doctor_id"]) != int(user["user_id"]):
                raise HTTPException(status_code=403, detail="Doctors can only remove their own leaves.")
            cur.execute("DELETE FROM doctor_leaves WHERE leave_id = %s", (leave_id,))
            write_audit_log(cur, user["user_id"], "doctor_leave", leave_id, "DELETE", dict(existing), None)
            return {"ok": True, "deleted_leave_id": leave_id}


# ---------------------------------------------------------------------------
# 5. Patients & Clinical History
# ---------------------------------------------------------------------------
@router.get("/patients")
def search_patients(
    q: str = Query(default=""),
    limit: int = Query(default=60, ge=1, le=200),
    _user: dict = Depends(require_roles("admin", "receptionist", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if q.strip():
                like = f"%{q.strip()}%"
                cur.execute(
                    """
                    SELECT
                        p.patient_id, u.full_name, u.email, p.dob, p.blood_group, p.gender,
                        p.phone, p.emergency_contact, p.allergies, p.chronic_conditions,
                        CASE WHEN p.dob IS NOT NULL
                             THEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, p.dob))::int
                             ELSE NULL END AS age
                    FROM patients p
                    JOIN users u ON p.patient_id = u.user_id
                    WHERE u.full_name ILIKE %s
                       OR p.phone ILIKE %s
                       OR u.email ILIKE %s
                       OR CAST(p.patient_id AS TEXT) = %s
                    ORDER BY p.patient_id DESC
                    LIMIT %s
                    """,
                    (like, like, like, q.strip(), limit),
                )
            else:
                cur.execute(
                    """
                    SELECT
                        p.patient_id, u.full_name, u.email, p.dob, p.blood_group, p.gender,
                        p.phone, p.emergency_contact, p.allergies, p.chronic_conditions,
                        CASE WHEN p.dob IS NOT NULL
                             THEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, p.dob))::int
                             ELSE NULL END AS age
                    FROM patients p
                    JOIN users u ON p.patient_id = u.user_id
                    ORDER BY p.patient_id DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            return cur.fetchall()


@router.post("/patients", status_code=201)
def create_patient(
    payload: PatientCreateInput,
    actor: dict = Depends(require_roles("admin", "receptionist")),
):
    raw_email = (payload.email or "").strip().lower()
    auto_email = False
    if raw_email:
        if len(raw_email) < 5 or "@" not in raw_email or "." not in raw_email.split("@", 1)[-1]:
            raise HTTPException(
                status_code=400,
                detail="Enter a valid email address or leave email blank.",
            )
        email_clean = raw_email
    else:
        phone_digits = "".join(ch for ch in payload.phone if ch.isdigit())[-6:] or "000000"
        email_clean = f"pt-{phone_digits}-{secrets.token_hex(4)}@walkin.clinic.invalid"
        auto_email = True
    raw_password = payload.password or secrets.token_urlsafe(12)
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            try:
                cur.execute(
                    """
                    INSERT INTO users (full_name, email, password_hash, role, is_active)
                    VALUES (%s, %s, %s, 'patient', TRUE)
                    RETURNING user_id, full_name, email
                    """,
                    (payload.full_name.strip(), email_clean, hash_password(raw_password)),
                )
                u = cur.fetchone()
                cur.execute(
                    """
                    INSERT INTO patients
                        (patient_id, dob, blood_group, gender, phone, emergency_contact, allergies, chronic_conditions)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        u["user_id"],
                        payload.dob,
                        payload.blood_group.strip() if payload.blood_group else None,
                        payload.gender,
                        payload.phone.strip(),
                        payload.emergency_contact.strip() if payload.emergency_contact else None,
                        payload.allergies.strip() if payload.allergies else None,
                        payload.chronic_conditions.strip() if payload.chronic_conditions else None,
                    ),
                )
                created = {
                    "patient_id": u["user_id"],
                    "full_name": u["full_name"],
                    "email": u["email"],
                    "auto_email": auto_email,
                    "phone": payload.phone.strip(),
                    "dob": payload.dob.isoformat(),
                    "blood_group": payload.blood_group,
                    "gender": payload.gender,
                }
                write_audit_log(cur, actor["user_id"], "patient", u["user_id"], "CREATE_PATIENT", None, created)
                return created
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="A user with this email already exists.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])


@router.patch("/patients/{patient_id}")
def update_patient(
    patient_id: int,
    payload: PatientUpdateInput,
    actor: dict = Depends(require_roles("admin", "receptionist", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM patients WHERE patient_id = %s", (patient_id,))
            existing = cur.fetchone()
            if not existing:
                raise HTTPException(status_code=404, detail="Patient not found.")
            cur.execute(
                """
                UPDATE patients
                SET phone = COALESCE(%s, phone),
                    blood_group = COALESCE(%s, blood_group),
                    gender = COALESCE(%s, gender),
                    emergency_contact = COALESCE(%s, emergency_contact),
                    allergies = COALESCE(%s, allergies),
                    chronic_conditions = COALESCE(%s, chronic_conditions)
                WHERE patient_id = %s
                RETURNING *
                """,
                (
                    payload.phone.strip() if payload.phone is not None else None,
                    payload.blood_group.strip() if payload.blood_group is not None else None,
                    payload.gender,
                    payload.emergency_contact.strip() if payload.emergency_contact is not None else None,
                    payload.allergies.strip() if payload.allergies is not None else None,
                    payload.chronic_conditions.strip() if payload.chronic_conditions is not None else None,
                    patient_id,
                ),
            )
            updated = dict(cur.fetchone())
            write_audit_log(cur, actor["user_id"], "patient", patient_id, "UPDATE_PATIENT", dict(existing), updated)
            return updated


@router.get("/patients/{patient_id}/history")
def get_patient_history(
    patient_id: int,
    user: dict = Depends(require_roles("admin", "doctor", "patient")),
):
    if user["role"] == "patient" and int(user["user_id"]) != int(patient_id):
        raise HTTPException(status_code=403, detail="Patients can only view their own medical history.")
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    p.patient_id, u.full_name, u.email, p.dob, p.blood_group, p.gender,
                    p.phone, p.emergency_contact, p.allergies, p.chronic_conditions,
                    CASE WHEN p.dob IS NOT NULL
                         THEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, p.dob))::int
                         ELSE NULL END AS age
                FROM patients p
                JOIN users u ON p.patient_id = u.user_id
                WHERE p.patient_id = %s
                """,
                (patient_id,),
            )
            patient = cur.fetchone()
            if not patient:
                raise HTTPException(status_code=404, detail="Patient not found.")

            notes_col = "mr.notes," if user["role"] in ("doctor", "admin") else "NULL::text AS notes,"
            cur.execute(
                f"""
                SELECT
                    a.appointment_id,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    a.visit_type, a.start_time, a.status,
                    du.full_name AS doctor_name,
                    dept.name AS department_name,
                    v.bp_systolic, v.bp_diastolic, v.temperature_f,
                    v.pulse_bpm, v.spo2_pct, v.weight_kg,
                    mr.record_id, mr.chief_complaint, mr.diagnosis,
                    {notes_col}
                    mr.lab_tests, mr.revisit_days, mr.revisit_date
                FROM appointments a
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                LEFT JOIN patient_vitals v ON v.appointment_id = a.appointment_id
                LEFT JOIN medical_records mr ON mr.appointment_id = a.appointment_id
                WHERE a.patient_id = %s
                ORDER BY a.start_time DESC
                LIMIT 30
                """,
                (patient_id,),
            )
            visits = [dict(r) for r in cur.fetchall()]
            _attach_prescriptions(cur, visits)
            return {"patient": patient, "visits": visits}


# ---------------------------------------------------------------------------
# 6. Slots, Follow-Up Rule, Booking, Walk-In, Vitals & Check-In
# ---------------------------------------------------------------------------
@router.get("/doctors/{doctor_id}/slots")
def get_doctor_slots_v2(
    doctor_id: int,
    target_date: date = Query(..., alias="date"),
    slot_minutes: Optional[int] = Query(default=None, ge=10, le=120),
    _user: dict = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            settings = _get_settings(cur)
            minutes = slot_minutes or int(settings["slot_minutes"])
            cur.execute(
                "SELECT reason FROM doctor_leaves WHERE doctor_id = %s AND leave_date = %s",
                (doctor_id, target_date),
            )
            leave = cur.fetchone()
            if leave:
                return {
                    "doctor_id": doctor_id,
                    "date": target_date.isoformat(),
                    "slot_minutes": minutes,
                    "on_leave": True,
                    "leave_reason": leave["reason"] or "Doctor is on leave",
                    "available_slots": [],
                }

            cur.execute(
                "SELECT slot_start, slot_end FROM get_available_slots_v2(%s, %s, %s, 'Asia/Karachi');",
                (doctor_id, target_date, minutes),
            )
            slots = []
            for s in cur.fetchall():
                st = s["slot_start"].astimezone(PKT)
                en = s["slot_end"].astimezone(PKT)
                slots.append(
                    {
                        "slot_start": st.isoformat(),
                        "slot_end": en.isoformat(),
                        "label": f"{st.strftime('%I:%M %p')} – {en.strftime('%I:%M %p')}",
                    }
                )
            return {
                "doctor_id": doctor_id,
                "date": target_date.isoformat(),
                "slot_minutes": minutes,
                "on_leave": False,
                "leave_reason": None,
                "available_slots": slots,
            }


@router.get("/appointments/followup-eligibility")
def check_followup_eligibility(
    patient_id: int,
    doctor_id: int,
    user: dict = Depends(get_current_user),
):
    if user["role"] == "patient" and int(user["user_id"]) != int(patient_id):
        raise HTTPException(status_code=403, detail="Patients can only check their own eligibility.")
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            return _check_followup_eligibility(cur, patient_id, doctor_id)


@router.get("/appointments")
def list_appointments_v2(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    visit_type: Optional[str] = None,
    target_date: Optional[date] = Query(default=None, alias="date"),
    search: str = Query(default=""),
    limit: int = Query(default=60, ge=1, le=200),
    user: dict = Depends(get_current_user),
):
    conditions = ["1=1"]
    params = []

    if user["role"] == "patient":
        conditions.append("a.patient_id = %s")
        params.append(user["user_id"])
    elif user["role"] == "doctor":
        conditions.append("a.doctor_id = %s")
        params.append(user["user_id"])

    if status_filter:
        conditions.append("a.status = %s")
        params.append(status_filter)
    if visit_type:
        conditions.append("a.visit_type = %s")
        params.append(visit_type)
    if target_date:
        conditions.append("(a.start_time AT TIME ZONE 'Asia/Karachi')::date = %s")
        params.append(target_date)
    if search.strip():
        like = f"%{search.strip()}%"
        conditions.append(
            "(pu.full_name ILIKE %s OR du.full_name ILIKE %s OR COALESCE(a.token_code, '') ILIKE %s OR CAST(a.appointment_id AS TEXT) = %s)"
        )
        params.extend([like, like, like, search.strip()])

    params.append(limit)
    where_sql = " AND ".join(conditions)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    a.appointment_id,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    a.token_code, a.visit_type, a.is_followup_free,
                    a.start_time, a.end_time, a.status,
                    a.checked_in_at, a.consultation_started_at, a.handed_over_at,
                    a.cancel_reason,
                    a.patient_id, pu.full_name AS patient_name, p.phone AS patient_phone,
                    a.doctor_id, du.full_name AS doctor_name, dept.name AS department_name,
                    inv.invoice_id, inv.amount AS invoice_amount, inv.status AS invoice_status
                FROM appointments a
                JOIN patients p ON a.patient_id = p.patient_id
                JOIN users pu ON p.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                LEFT JOIN invoices inv ON inv.appointment_id = a.appointment_id
                WHERE {where_sql}
                ORDER BY a.start_time DESC
                LIMIT %s
                """,
                params,
            )
            return cur.fetchall()


@router.post("/appointments", status_code=201)
def book_appointment_v2(
    payload: AppointmentBookRequest,
    user: dict = Depends(get_current_user),
):
    effective_patient_id = int(payload.patient_id)
    visit_type = payload.visit_type

    if user["role"] == "patient":
        effective_patient_id = int(user["user_id"])
        if visit_type in ("walk_in", "emergency"):
            raise HTTPException(
                status_code=403,
                detail="Only receptionists or admins can register walk-in or emergency tokens.",
            )
        if payload.payment_mode != "later" or _money(payload.discount_amount) > Decimal("0.00"):
            raise HTTPException(
                status_code=403,
                detail="Only receptionists or admins can collect payments or apply discounts.",
            )

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            settings = _get_settings(cur)
            slot_minutes = int(settings["slot_minutes"])
            followup = _check_followup_eligibility(cur, effective_patient_id, payload.doctor_id)
            is_followup_free = bool(followup["eligible"] and visit_type in ("follow_up", "scheduled", "walk_in"))
            if is_followup_free and visit_type == "scheduled":
                visit_type = "follow_up"

            # Pre-validate consultation fee, follow-up discount & check-in payment before creating slot
            base_fee = Decimal("0.00")
            fu_disc = Decimal("0.00")
            manual_disc = Decimal("0.00")
            net_due = Decimal("0.00")
            disc_reason_clean = (payload.discount_reason or "").strip()
            create_checkin_invoice = user["role"] in ("receptionist", "admin")

            if create_checkin_invoice:
                cur.execute(
                    """
                    SELECT d.consultation_fee
                    FROM doctors doc
                    JOIN departments d ON doc.dept_id = d.dept_id
                    WHERE doc.doctor_id = %s
                    """,
                    (payload.doctor_id,),
                )
                doc_fee_row = cur.fetchone()
                if not doc_fee_row:
                    raise HTTPException(status_code=404, detail="Doctor not found.")
                base_fee = _money(doc_fee_row["consultation_fee"])

                if is_followup_free and base_fee > Decimal("0.00"):
                    if followup.get("suggested_fee") is not None:
                        fu_disc = max(
                            Decimal("0.00"),
                            min(base_fee, _money(base_fee - _money(followup["suggested_fee"]))),
                        )
                    else:
                        fu_pct = Decimal(str(followup.get("discount_pct") or 0))
                        if fu_pct > Decimal("0.00"):
                            fu_disc = max(
                                Decimal("0.00"),
                                min(base_fee, _money(base_fee * fu_pct / Decimal("100"))),
                            )

                after_fu = max(Decimal("0.00"), base_fee - fu_disc)
                if payload.payment_mode == "waive":
                    if after_fu > Decimal("0.00") and len(disc_reason_clean) < 2:
                        raise HTTPException(
                            status_code=400,
                            detail="Please enter a reason for waiving the consultation fee.",
                        )
                    manual_disc = after_fu
                else:
                    manual_disc = _money(payload.discount_amount)
                    if manual_disc > after_fu:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Discount exceeds consultation fee (PKR {after_fu}).",
                        )

                if manual_disc > Decimal("0.00") and user["role"] == "receptionist":
                    max_pct = Decimal(str(settings["max_receptionist_discount_pct"]))
                    max_allowed = _money(after_fu * max_pct / Decimal("100"))
                    if manual_disc > max_allowed:
                        raise HTTPException(
                            status_code=403,
                            detail=f"Discount exceeds receptionist limit ({max_pct}% / PKR {max_allowed}). Ask Admin to apply it.",
                        )

                net_due = max(Decimal("0.00"), after_fu - manual_disc)

            # Plain tuple cursor guarantees row[0] works regardless of OUT parameter name
            tcur = conn.cursor()

            if visit_type in ("scheduled", "follow_up"):
                if not payload.start_time or not payload.end_time:
                    raise HTTPException(
                        status_code=400,
                        detail="start_time and end_time are required for scheduled and follow-up bookings.",
                    )
                st = _to_pkt_aware(payload.start_time)
                en = _to_pkt_aware(payload.end_time)
                if en <= st:
                    raise HTTPException(status_code=400, detail="end_time must be after start_time.")

                cur.execute(
                    "SELECT reason FROM doctor_leaves WHERE doctor_id = %s AND leave_date = %s",
                    (payload.doctor_id, st.date()),
                )
                leave = cur.fetchone()
                if leave:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Doctor is on leave on {st.date().isoformat()} ({leave['reason'] or 'Unavailable'}).",
                    )

                try:
                    tcur.execute(
                        "CALL book_appointment(%s, %s, %s, %s, 'Asia/Karachi', NULL);",
                        (effective_patient_id, payload.doctor_id, st, en),
                    )
                    appt_id = tcur.fetchone()[0]
                except psycopg2.Error as exc:
                    msg = str(exc).split("\n")[0]
                    if exc.pgcode in ("23P01", "P0001"):
                        raise HTTPException(status_code=409, detail=msg)
                    raise HTTPException(status_code=400, detail=msg)

                token_date = st.date()
            else:
                # Walk-in or Emergency: auto-assign the earliest non-overlapping slot today
                duration = 15 if visit_type == "emergency" else slot_minutes
                now_pkt = datetime.now(PKT).replace(second=0, microsecond=0) + timedelta(minutes=1)
                candidate = now_pkt
                appt_id = None
                token_date = now_pkt.date()

                cur.execute(
                    "SELECT reason FROM doctor_leaves WHERE doctor_id = %s AND leave_date = %s",
                    (payload.doctor_id, token_date),
                )
                leave = cur.fetchone()
                if leave:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Doctor is on leave today ({leave['reason'] or 'Unavailable'}).",
                    )

                for _ in range(32):
                    cand_end = candidate + timedelta(minutes=duration)
                    cur.execute("SAVEPOINT sp_walkin;")
                    try:
                        tcur.execute(
                            "CALL book_appointment(%s, %s, %s, %s, 'Asia/Karachi', NULL);",
                            (effective_patient_id, payload.doctor_id, candidate, cand_end),
                        )
                        appt_id = tcur.fetchone()[0]
                        cur.execute("RELEASE SAVEPOINT sp_walkin;")
                        token_date = candidate.date()
                        break
                    except psycopg2.Error as exc:
                        cur.execute("ROLLBACK TO SAVEPOINT sp_walkin;")
                        cur.execute("RELEASE SAVEPOINT sp_walkin;")
                        if exc.pgcode in ("23P01", "P0001"):
                            candidate += timedelta(minutes=duration)
                            continue
                        raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])

                if appt_id is None:
                    raise HTTPException(
                        status_code=409,
                        detail="No open walk-in slot available right now. Please select a scheduled slot.",
                    )

            cur.execute("SELECT generate_daily_token(%s, %s) AS tok;", (payload.doctor_id, token_date))
            token_code = cur.fetchone()["tok"]
            checked_in_sql = "NOW()" if visit_type in ("walk_in", "emergency") else "NULL"

            cur.execute(
                f"""
                UPDATE appointments
                SET token_code = %s,
                    visit_type = %s,
                    is_followup_free = %s,
                    checked_in_at = COALESCE(checked_in_at, {checked_in_sql})
                WHERE appointment_id = %s
                """,
                (token_code, visit_type, is_followup_free, appt_id),
            )
            if create_checkin_invoice:
                cur.execute(
                    """
                    INSERT INTO invoices (appointment_id, amount, status)
                    VALUES (%s, %s, 'unpaid')
                    ON CONFLICT (appointment_id) DO NOTHING
                    RETURNING invoice_id
                    """,
                    (appt_id, base_fee),
                )
                inv_row = cur.fetchone()
                if inv_row:
                    invoice_id = int(inv_row["invoice_id"])
                    cur.execute(
                        """
                        INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                        VALUES (%s, 'consultation', 'Consultation Fee', 1, %s, %s)
                        """,
                        (invoice_id, base_fee, user["user_id"]),
                    )
                    if fu_disc > Decimal("0.00"):
                        fu_pct_label = followup.get("discount_pct", "")
                        cur.execute(
                            """
                            INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                            VALUES (%s, 'discount', %s, 1, %s, %s)
                            """,
                            (invoice_id, f"Follow-up Discount ({fu_pct_label}%)", -fu_disc, user["user_id"]),
                        )
                    if manual_disc > Decimal("0.00"):
                        label = disc_reason_clean or ("Fee Waiver" if payload.payment_mode == "waive" else "Check-in Discount")
                        cur.execute(
                            """
                            INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                            VALUES (%s, 'discount', %s, 1, %s, %s)
                            """,
                            (invoice_id, label[:200], -manual_disc, user["user_id"]),
                        )
                    if payload.payment_mode == "now" and net_due > Decimal("0.00"):
                        cur.execute(
                            """
                            INSERT INTO payments (invoice_id, amount, method, reference_no, received_by)
                            VALUES (%s, %s, %s, %s, %s)
                            RETURNING *
                            """,
                            (
                                invoice_id,
                                net_due,
                                payload.payment_method or "cash",
                                (payload.reference_no or "").strip() or None,
                                user["user_id"],
                            ),
                        )
                        payment = dict(cur.fetchone())
                        write_audit_log(
                            cur,
                            user["user_id"],
                            "payment",
                            payment["payment_id"],
                            "PAYMENT_RECEIVED",
                            None,
                            payment,
                        )
                    _recalc_invoice(cur, invoice_id)

            write_audit_log(
                cur,
                user["user_id"],
                "appointment",
                appt_id,
                "BOOK",
                None,
                {
                    "token_code": token_code,
                    "visit_type": visit_type,
                    "is_followup_free": is_followup_free,
                    "payment_mode": payload.payment_mode if create_checkin_invoice else "later",
                    "net_due": float(net_due) if create_checkin_invoice else None,
                },
            )
            return _build_slip(cur, appt_id, include_notes=False)


@router.post("/appointments/test-conflict")
def test_double_booking_conflict(
    payload: ConflictTestRequest,
    user: dict = Depends(require_roles("admin", "receptionist", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT appointment_id, patient_id, doctor_id, start_time, end_time FROM appointments WHERE appointment_id = %s",
                (payload.appointment_id,),
            )
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)

            tcur = conn.cursor()
            cur.execute("SAVEPOINT sp_conflict;")
            try:
                tcur.execute(
                    "CALL book_appointment(%s, %s, %s, %s, 'Asia/Karachi', NULL);",
                    (appt["patient_id"], appt["doctor_id"], appt["start_time"], appt["end_time"]),
                )
                cur.execute("ROLLBACK TO SAVEPOINT sp_conflict;")
                cur.execute("RELEASE SAVEPOINT sp_conflict;")
                return {"blocked": False, "pgcode": None, "message": "Duplicate booking unexpectedly succeeded."}
            except psycopg2.Error as exc:
                cur.execute("ROLLBACK TO SAVEPOINT sp_conflict;")
                cur.execute("RELEASE SAVEPOINT sp_conflict;")
                return {
                    "blocked": True,
                    "pgcode": exc.pgcode,
                    "message": str(exc).split("\n")[0],
                }


@router.patch("/appointments/{appointment_id}/checkin")
def checkin_appointment(
    appointment_id: int,
    payload: CheckInRequest,
    user: dict = Depends(require_roles("admin", "receptionist", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT appointment_id, patient_id, doctor_id, status FROM appointments WHERE appointment_id = %s",
                (appointment_id,),
            )
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            if appt["status"] != "scheduled":
                raise HTTPException(status_code=409, detail="Only scheduled appointments can be checked in.")

            cur.execute(
                """
                UPDATE appointments
                SET checked_in_at = COALESCE(checked_in_at, NOW())
                WHERE appointment_id = %s
                RETURNING appointment_id, checked_in_at
                """,
                (appointment_id,),
            )
            updated = cur.fetchone()

            if payload.vitals is not None:
                _upsert_vitals(cur, appointment_id, payload.vitals, user["user_id"])

            write_audit_log(cur, user["user_id"], "appointment", appointment_id, "CHECK_IN")
            return {"ok": True, **dict(updated)}


@router.patch("/appointments/{appointment_id}/cancel")
def cancel_appointment_v2(
    appointment_id: int,
    payload: CancelRequest,
    user: dict = Depends(get_current_user),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM appointments WHERE appointment_id = %s FOR UPDATE", (appointment_id,))
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            if appt["status"] != "scheduled":
                raise HTTPException(status_code=409, detail=f"Cannot cancel appointment in '{appt['status']}' status.")

            settings = _get_settings(cur)
            hours_before = (appt["start_time"] - datetime.now(timezone.utc)).total_seconds() / 3600.0
            within_free_window = hours_before >= float(settings["cancel_free_hours"])

            cur.execute(
                """
                UPDATE appointments
                SET status = 'cancelled', cancel_reason = %s
                WHERE appointment_id = %s
                RETURNING appointment_id, status, cancel_reason
                """,
                (payload.reason.strip(), appointment_id),
            )
            res = dict(cur.fetchone())
            write_audit_log(
                cur,
                user["user_id"],
                "appointment",
                appointment_id,
                "CANCEL",
                {"status": appt["status"]},
                {"status": "cancelled", "reason": payload.reason.strip(), "within_free_window": within_free_window},
            )
            return {
                **res,
                "hours_before_slot": round(hours_before, 2),
                "free_cancel_policy_hours": settings["cancel_free_hours"],
                "within_free_window": within_free_window,
            }


@router.patch("/appointments/{appointment_id}/no-show")
def mark_no_show_v2(
    appointment_id: int,
    user: dict = Depends(require_roles("admin", "receptionist", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT appointment_id, patient_id, doctor_id, status FROM appointments WHERE appointment_id = %s",
                (appointment_id,),
            )
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            if appt["status"] != "scheduled":
                raise HTTPException(status_code=409, detail="Only scheduled appointments can be marked no-show.")

            cur.execute(
                "UPDATE appointments SET status = 'no_show' WHERE appointment_id = %s RETURNING appointment_id, status",
                (appointment_id,),
            )
            write_audit_log(cur, user["user_id"], "appointment", appointment_id, "NO_SHOW")
            return cur.fetchone()


# ---------------------------------------------------------------------------
# 7. Doctor Consultation Desk & Prescriptions
# ---------------------------------------------------------------------------
@router.get("/workflow/doctor/{doctor_id}/queue")
def get_doctor_queue_v2(
    doctor_id: int,
    limit: int = Query(default=60, ge=1, le=200),
    user: dict = Depends(require_roles("admin", "doctor")),
):
    if user["role"] == "doctor" and int(user["user_id"]) != int(doctor_id):
        raise HTTPException(status_code=403, detail="Doctors can only view their own queue.")
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    a.appointment_id,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    a.visit_type, a.is_followup_free,
                    a.start_time, a.end_time, a.status,
                    a.checked_in_at, a.consultation_started_at, a.handed_over_at,
                    pu.user_id AS patient_id, pu.full_name AS patient_name,
                    p.phone AS patient_phone, p.blood_group AS patient_blood_group,
                    p.gender AS patient_gender, p.allergies AS patient_allergies,
                    p.chronic_conditions AS patient_chronic_conditions,
                    CASE WHEN p.dob IS NOT NULL
                         THEN EXTRACT(YEAR FROM AGE(CURRENT_DATE, p.dob))::int
                         ELSE NULL END AS patient_age,
                    v.bp_systolic, v.bp_diastolic, v.temperature_f,
                    v.pulse_bpm, v.spo2_pct, v.weight_kg,
                    mr.record_id, mr.chief_complaint, mr.diagnosis,
                    mr.lab_tests, mr.revisit_days, mr.revisit_date,
                    mr.prescription_printed_at,
                    inv.invoice_id, inv.amount AS invoice_amount, inv.status AS invoice_status
                FROM appointments a
                JOIN patients p ON a.patient_id = p.patient_id
                JOIN users pu ON p.patient_id = pu.user_id
                LEFT JOIN patient_vitals v ON v.appointment_id = a.appointment_id
                LEFT JOIN medical_records mr ON mr.appointment_id = a.appointment_id
                LEFT JOIN invoices inv ON inv.appointment_id = a.appointment_id
                WHERE a.doctor_id = %s
                  AND a.status IN ('scheduled', 'completed')
                ORDER BY
                    CASE WHEN a.status = 'scheduled' AND a.consultation_started_at IS NOT NULL THEN 0
                         WHEN a.status = 'scheduled' AND a.checked_in_at IS NOT NULL THEN 1
                         WHEN a.status = 'scheduled' THEN 2
                         ELSE 3 END,
                    CASE WHEN a.visit_type = 'emergency' THEN 0 ELSE 1 END,
                    a.start_time DESC
                LIMIT %s
                """,
                (doctor_id, limit),
            )
            rows = [dict(r) for r in cur.fetchall()]
            return _attach_prescriptions(cur, rows)


@router.patch("/workflow/appointments/{appointment_id}/start")
def start_consultation(
    appointment_id: int,
    user: dict = Depends(require_roles("admin", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM appointments WHERE appointment_id = %s", (appointment_id,))
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            if appt["status"] != "scheduled":
                raise HTTPException(status_code=409, detail="Only scheduled visits can start consultation.")

            cur.execute(
                """
                UPDATE appointments
                SET checked_in_at = COALESCE(checked_in_at, NOW()),
                    consultation_started_at = COALESCE(consultation_started_at, NOW())
                WHERE appointment_id = %s
                RETURNING appointment_id, checked_in_at, consultation_started_at
                """,
                (appointment_id,),
            )
            updated = cur.fetchone()
            write_audit_log(cur, user["user_id"], "appointment", appointment_id, "START_CONSULTATION")
            return updated


@router.post("/workflow/appointments/{appointment_id}/consult", status_code=201)
def save_doctor_consultation_v2(
    appointment_id: int,
    payload: ConsultationInput,
    user: dict = Depends(require_roles("admin", "doctor")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT a.*, dept.consultation_fee
                FROM appointments a
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                WHERE a.appointment_id = %s
                FOR UPDATE OF a
                """,
                (appointment_id,),
            )
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            if appt["status"] != "scheduled":
                raise HTTPException(
                    status_code=409,
                    detail=f"Cannot consult appointment in '{appt['status']}' status.",
                )

            cur.execute(
                """
                UPDATE appointments
                SET status = 'completed',
                    checked_in_at = COALESCE(checked_in_at, NOW()),
                    consultation_started_at = COALESCE(consultation_started_at, NOW())
                WHERE appointment_id = %s
                """,
                (appointment_id,),
            )

            # Seed invoice_items and apply follow-up rule on the auto-triggered invoice
            cur.execute(
                "SELECT invoice_id, amount FROM invoices WHERE appointment_id = %s",
                (appointment_id,),
            )
            inv = cur.fetchone()
            if inv:
                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM invoice_items WHERE invoice_id = %s",
                    (inv["invoice_id"],),
                )
                if int(cur.fetchone()["cnt"]) == 0:
                    base_fee = _money(inv["amount"] or appt["consultation_fee"] or 0)
                    cur.execute(
                        """
                        INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                        VALUES (%s, 'consultation', 'Consultation Fee', 1, %s, %s)
                        """,
                        (inv["invoice_id"], base_fee, user["user_id"]),
                    )
                    if appt["is_followup_free"]:
                        settings = _get_settings(cur)
                        disc_pct = Decimal(str(settings["followup_discount_pct"]))
                        disc_amt = _money(base_fee * disc_pct / Decimal("100"))
                        if disc_amt > 0:
                            cur.execute(
                                """
                                INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                                VALUES (%s, 'discount', %s, 1, %s, %s)
                                """,
                                (
                                    inv["invoice_id"],
                                    f"Follow-Up Discount ({settings['followup_free_days']}d policy)",
                                    -disc_amt,
                                    user["user_id"],
                                ),
                            )
                _recalc_invoice(cur, inv["invoice_id"])

            try:
                cur.execute(
                    """
                    INSERT INTO medical_records
                        (appointment_id, chief_complaint, diagnosis, notes, lab_tests, revisit_days, revisit_date)
                    VALUES (
                        %s, %s, %s, %s, %s, %s,
                        CASE WHEN %s::int IS NOT NULL
                             THEN (NOW() AT TIME ZONE 'Asia/Karachi')::date + %s::int
                             ELSE NULL END
                    )
                    RETURNING record_id
                    """,
                    (
                        appointment_id,
                        (payload.chief_complaint or "").strip() or None,
                        payload.diagnosis.strip(),
                        (payload.notes or "").strip(),
                        (payload.lab_tests or "").strip() or None,
                        payload.revisit_days,
                        payload.revisit_days,
                        payload.revisit_days,
                    ),
                )
                record_id = cur.fetchone()["record_id"]
            except psycopg2.Error as exc:
                if exc.pgcode == "23505":
                    raise HTTPException(status_code=409, detail="A medical record already exists for this visit.")
                raise HTTPException(status_code=400, detail=str(exc).split("\n")[0])

            for rx in payload.prescriptions:
                cur.execute(
                    """
                    INSERT INTO prescriptions (record_id, medicine_name, dosage, duration_days)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (record_id, rx.medicine_name.strip(), rx.dosage.strip(), rx.duration_days),
                )

            write_audit_log(
                cur,
                user["user_id"],
                "medical_record",
                record_id,
                "CREATE_CONSULTATION",
                None,
                {"appointment_id": appointment_id, "rx_count": len(payload.prescriptions)},
            )
            return _build_slip(cur, appointment_id, include_notes=True)


# ---------------------------------------------------------------------------
# 8. Receptionist Print Queue, Slip & Handover Tracking
# ---------------------------------------------------------------------------
@router.get("/workflow/print-queue")
def get_print_queue_v2(
    only_unprinted: bool = False,
    search: str = "",
    limit: int = Query(default=60, ge=1, le=200),
    _user: dict = Depends(require_roles("receptionist", "admin", "doctor")),
):
    conditions = ["mr.record_id IS NOT NULL"]
    params = []
    if only_unprinted:
        conditions.append("mr.prescription_printed_at IS NULL")
    if search.strip():
        like = f"%{search.strip()}%"
        conditions.append(
            "(pu.full_name ILIKE %s OR du.full_name ILIKE %s OR COALESCE(a.token_code, '') ILIKE %s OR CAST(a.appointment_id AS TEXT) = %s)"
        )
        params.extend([like, like, like, search.strip()])
    params.append(limit)
    where_sql = " AND ".join(conditions)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    a.appointment_id,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    a.visit_type, a.is_followup_free, a.start_time, a.status,
                    a.handed_over_at,
                    pu.user_id AS patient_id, pu.full_name AS patient_name,
                    p.phone AS patient_phone,
                    du.full_name AS doctor_name,
                    dept.name AS department_name,
                    mr.record_id, mr.diagnosis, mr.lab_tests,
                    mr.revisit_days, mr.revisit_date,
                    mr.prescription_printed_at,
                    COALESCE(mr.print_count, 0) AS print_count,
                    inv.invoice_id, inv.amount AS invoice_amount, inv.status AS invoice_status
                FROM medical_records mr
                JOIN appointments a ON mr.appointment_id = a.appointment_id
                JOIN patients p ON a.patient_id = p.patient_id
                JOIN users pu ON p.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                LEFT JOIN invoices inv ON inv.appointment_id = a.appointment_id
                WHERE {where_sql}
                ORDER BY
                    CASE WHEN mr.prescription_printed_at IS NULL THEN 0 ELSE 1 END,
                    mr.record_id DESC
                LIMIT %s
                """,
                params,
            )
            rows = [dict(r) for r in cur.fetchall()]
            return _attach_prescriptions(cur, rows)


@router.get("/workflow/appointments/{appointment_id}/slip")
def get_slip_v2(appointment_id: int, user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                "SELECT appointment_id, patient_id, doctor_id FROM appointments WHERE appointment_id = %s",
                (appointment_id,),
            )
            appt = cur.fetchone()
            if not appt:
                raise HTTPException(status_code=404, detail="Appointment not found.")
            _assert_appointment_access(appt, user)
            return _build_slip(cur, appointment_id, include_notes=user["role"] in ("doctor", "admin"))


@router.patch("/workflow/records/{record_id}/mark-printed")
def mark_printed_v2(
    record_id: int,
    user: dict = Depends(require_roles("receptionist", "admin")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                UPDATE medical_records
                SET prescription_printed_at = COALESCE(prescription_printed_at, NOW()),
                    print_count = COALESCE(print_count, 0) + 1
                WHERE record_id = %s
                RETURNING record_id, appointment_id, print_count, prescription_printed_at
                """,
                (record_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Medical record not found.")

            cur.execute(
                "UPDATE appointments SET handed_over_at = COALESCE(handed_over_at, NOW()) WHERE appointment_id = %s",
                (row["appointment_id"],),
            )
            write_audit_log(
                cur,
                user["user_id"],
                "medical_record",
                record_id,
                "REPRINT" if int(row["print_count"]) > 1 else "PRINT_HANDOVER",
                None,
                {"print_count": row["print_count"]},
            )
            return _build_slip(cur, row["appointment_id"], include_notes=False)


# ---------------------------------------------------------------------------
# 9. Itemized Billing, Split Payments, Refunds, Void & Z-Report
# ---------------------------------------------------------------------------
@router.get("/billing/invoices")
def list_invoices_v2(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: str = Query(default=""),
    limit: int = Query(default=60, ge=1, le=200),
    _user: dict = Depends(require_roles("receptionist", "admin")),
):
    conditions = ["1=1"]
    params = []
    if status_filter:
        conditions.append("inv.status = %s")
        params.append(status_filter)
    if search.strip():
        like = f"%{search.strip()}%"
        conditions.append(
            "(pu.full_name ILIKE %s OR du.full_name ILIKE %s OR COALESCE(a.token_code, '') ILIKE %s OR CAST(inv.invoice_id AS TEXT) = %s)"
        )
        params.extend([like, like, like, search.strip()])
    params.append(limit)
    where_sql = " AND ".join(conditions)

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                f"""
                SELECT
                    inv.invoice_id, inv.appointment_id, inv.amount, inv.status,
                    inv.issued_at, inv.paid_at,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    pu.full_name AS patient_name,
                    du.full_name AS doctor_name,
                    dept.name AS department_name,
                    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = inv.invoice_id), 0) AS paid_total,
                    COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.invoice_id = inv.invoice_id), 0) AS refunded_total,
                    (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = inv.invoice_id) AS item_count
                FROM invoices inv
                JOIN appointments a ON inv.appointment_id = a.appointment_id
                JOIN patients pt ON a.patient_id = pt.patient_id
                JOIN users pu ON pt.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                WHERE {where_sql}
                ORDER BY inv.issued_at DESC
                LIMIT %s
                """,
                params,
            )
            rows = []
            for r in cur.fetchall():
                d = dict(r)
                amt = _money(d["amount"])
                net_paid = _money(d["paid_total"]) - _money(d["refunded_total"])
                if d["status"] == "paid" and _money(d["paid_total"]) == 0 and int(d["item_count"]) == 0:
                    d["balance_due"] = 0.0
                elif d["status"] == "void":
                    d["balance_due"] = 0.0
                else:
                    d["balance_due"] = float(max(Decimal("0.00"), amt - net_paid))
                rows.append(d)
            return rows


@router.get("/billing/invoices/{invoice_id}")
def get_invoice_detail_v2(
    invoice_id: int,
    _user: dict = Depends(require_roles("receptionist", "admin")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT
                    inv.*,
                    COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
                    pu.full_name AS patient_name,
                    du.full_name AS doctor_name,
                    dept.name AS department_name
                FROM invoices inv
                JOIN appointments a ON inv.appointment_id = a.appointment_id
                JOIN patients pt ON a.patient_id = pt.patient_id
                JOIN users pu ON pt.patient_id = pu.user_id
                JOIN doctors doc ON a.doctor_id = doc.doctor_id
                JOIN users du ON doc.doctor_id = du.user_id
                JOIN departments dept ON doc.dept_id = dept.dept_id
                WHERE inv.invoice_id = %s
                """,
                (invoice_id,),
            )
            inv = cur.fetchone()
            if not inv:
                raise HTTPException(status_code=404, detail="Invoice not found.")
            cur.execute("SELECT * FROM invoice_items WHERE invoice_id = %s ORDER BY item_id", (invoice_id,))
            items = cur.fetchall()
            cur.execute(
                """
                SELECT p.*, u.full_name AS received_by_name
                FROM payments p LEFT JOIN users u ON p.received_by = u.user_id
                WHERE p.invoice_id = %s ORDER BY p.received_at DESC
                """,
                (invoice_id,),
            )
            payments = cur.fetchall()
            cur.execute(
                """
                SELECT r.*, u.full_name AS approved_by_name
                FROM refunds r LEFT JOIN users u ON r.approved_by = u.user_id
                WHERE r.invoice_id = %s ORDER BY r.refunded_at DESC
                """,
                (invoice_id,),
            )
            refunds = cur.fetchall()
            paid_sum = sum((_money(p["amount"]) for p in payments), Decimal("0.00"))
            refund_sum = sum((_money(r["amount"]) for r in refunds), Decimal("0.00"))
            net_paid = paid_sum - refund_sum
            balance_due = (
                0.0
                if inv["status"] == "void" or (inv["status"] == "paid" and paid_sum == 0 and not items)
                else float(max(Decimal("0.00"), _money(inv["amount"]) - net_paid))
            )
            return {
                "invoice": dict(inv),
                "items": items,
                "payments": payments,
                "refunds": refunds,
                "paid_total": float(paid_sum),
                "refunded_total": float(refund_sum),
                "net_paid": float(net_paid),
                "balance_due": balance_due,
            }


@router.post("/billing/invoices/{invoice_id}/items", status_code=201)
def add_invoice_item(
    invoice_id: int,
    payload: InvoiceItemCreateInput,
    user: dict = Depends(require_roles("receptionist", "admin")),
):
    unit_price = _money(payload.unit_price)
    if payload.item_type == "discount":
        unit_price = -abs(unit_price)
    elif unit_price < 0:
        raise HTTPException(status_code=400, detail="Only discount line items can have a negative amount.")

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM invoices WHERE invoice_id = %s FOR UPDATE", (invoice_id,))
            inv = cur.fetchone()
            if not inv:
                raise HTTPException(status_code=404, detail="Invoice not found.")
            if inv["status"] == "void":
                raise HTTPException(status_code=409, detail="Cannot edit a voided invoice.")

            cur.execute("SELECT COUNT(*) AS cnt FROM invoice_items WHERE invoice_id = %s", (invoice_id,))
            if int(cur.fetchone()["cnt"]) == 0 and _money(inv["amount"]) > 0:
                cur.execute(
                    """
                    INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                    VALUES (%s, 'consultation', 'Consultation Fee', 1, %s, %s)
                    """,
                    (invoice_id, _money(inv["amount"]), user["user_id"]),
                )

            # Enforce receptionist discount cap server-side
            if payload.item_type == "discount" and user["role"] == "receptionist":
                settings = _get_settings(cur)
                max_pct = Decimal(str(settings["max_receptionist_discount_pct"]))
                cur.execute(
                    "SELECT COALESCE(SUM(line_total), 0) AS pos_total FROM invoice_items WHERE invoice_id = %s AND line_total > 0",
                    (invoice_id,),
                )
                gross = _money(cur.fetchone()["pos_total"])
                cur.execute(
                    "SELECT COALESCE(SUM(ABS(line_total)), 0) AS existing_disc FROM invoice_items WHERE invoice_id = %s AND item_type = 'discount'",
                    (invoice_id,),
                )
                existing_disc = _money(cur.fetchone()["existing_disc"])
                new_disc_total = existing_disc + abs(unit_price) * payload.quantity
                max_allowed = _money(gross * max_pct / Decimal("100"))
                if new_disc_total > max_allowed:
                    raise HTTPException(
                        status_code=403,
                        detail=f"Discount exceeds receptionist limit ({max_pct}% / PKR {max_allowed}). Ask Admin to apply it.",
                    )

            cur.execute(
                """
                INSERT INTO invoice_items (invoice_id, item_type, description, quantity, unit_price, created_by)
                VALUES (%s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (invoice_id, payload.item_type, payload.description.strip(), payload.quantity, unit_price, user["user_id"]),
            )
            item = dict(cur.fetchone())
            totals = _recalc_invoice(cur, invoice_id)
            write_audit_log(cur, user["user_id"], "invoice_item", item["item_id"], "ADD_ITEM", None, item)
            return {"item": item, "totals": totals}


@router.delete("/billing/invoices/{invoice_id}/items/{item_id}")
def delete_invoice_item(
    invoice_id: int,
    item_id: int,
    user: dict = Depends(require_roles("receptionist", "admin")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT status FROM invoices WHERE invoice_id = %s FOR UPDATE", (invoice_id,))
            inv = cur.fetchone()
            if not inv:
                raise HTTPException(status_code=404, detail="Invoice not found.")
            if inv["status"] == "void":
                raise HTTPException(status_code=409, detail="Cannot edit a voided invoice.")

            cur.execute(
                "SELECT * FROM invoice_items WHERE item_id = %s AND invoice_id = %s",
                (item_id, invoice_id),
            )
            item = cur.fetchone()
            if not item:
                raise HTTPException(status_code=404, detail="Line item not found.")
            if user["role"] == "receptionist" and item["item_type"] == "consultation":
                raise HTTPException(status_code=403, detail="Only Admin can remove the consultation fee line item.")

            cur.execute("DELETE FROM invoice_items WHERE item_id = %s", (item_id,))
            totals = _recalc_invoice(cur, invoice_id)
            write_audit_log(cur, user["user_id"], "invoice_item", item_id, "DELETE_ITEM", dict(item), None)
            return {"ok": True, "totals": totals}


@router.post("/billing/invoices/{invoice_id}/payments", status_code=201)
def record_payment(
    invoice_id: int,
    payload: PaymentCreateInput,
    user: dict = Depends(require_roles("receptionist", "admin")),
):
    pay_amt = _money(payload.amount)
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            state = _recalc_invoice(cur, invoice_id)
            if state["status"] == "void":
                raise HTTPException(status_code=409, detail="Cannot pay a voided invoice.")
            balance = _money(state["balance_due"])
            if balance <= 0:
                raise HTTPException(status_code=409, detail="Invoice is already fully settled.")
            if pay_amt > balance:
                raise HTTPException(status_code=400, detail=f"Payment exceeds remaining balance (PKR {balance}).")

            cur.execute(
                """
                INSERT INTO payments (invoice_id, amount, method, reference_no, received_by)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
                """,
                (invoice_id, pay_amt, payload.method, (payload.reference_no or "").strip() or None, user["user_id"]),
            )
            payment = dict(cur.fetchone())
            totals = _recalc_invoice(cur, invoice_id)
            write_audit_log(cur, user["user_id"], "payment", payment["payment_id"], "PAYMENT_RECEIVED", None, payment)
            return {"payment": payment, "totals": totals}


@router.post("/billing/invoices/{invoice_id}/refunds", status_code=201)
def record_refund(
    invoice_id: int,
    payload: RefundCreateInput,
    admin: dict = Depends(require_roles("admin")),
):
    refund_amt = _money(payload.amount)
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            state = _recalc_invoice(cur, invoice_id)
            net_paid = _money(state["net_paid"])
            if refund_amt > net_paid:
                raise HTTPException(
                    status_code=400,
                    detail=f"Refund exceeds net collected payments (PKR {net_paid}).",
                )
            cur.execute(
                """
                INSERT INTO refunds (invoice_id, amount, method, reason, approved_by)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
                """,
                (invoice_id, refund_amt, payload.method, payload.reason.strip(), admin["user_id"]),
            )
            refund = dict(cur.fetchone())
            totals = _recalc_invoice(cur, invoice_id)
            write_audit_log(cur, admin["user_id"], "refund", refund["refund_id"], "REFUND_ISSUED", None, refund)
            return {"refund": refund, "totals": totals}


@router.post("/billing/invoices/{invoice_id}/void")
def void_invoice(
    invoice_id: int,
    payload: VoidInvoiceInput,
    admin: dict = Depends(require_roles("admin")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            state = _recalc_invoice(cur, invoice_id)
            if _money(state["net_paid"]) > 0:
                raise HTTPException(
                    status_code=409,
                    detail="Invoice has collected payments. Issue a refund before voiding.",
                )
            cur.execute(
                "UPDATE invoices SET status = 'void' WHERE invoice_id = %s RETURNING invoice_id, status",
                (invoice_id,),
            )
            row = dict(cur.fetchone())
            write_audit_log(
                cur,
                admin["user_id"],
                "invoice",
                invoice_id,
                "VOID",
                {"status": state["status"]},
                {"status": "void", "reason": payload.reason.strip()},
            )
            return row


@router.get("/billing/z-report/preview")
def z_report_preview(
    target_date: Optional[date] = Query(default=None, alias="date"),
    _user: dict = Depends(require_roles("receptionist", "admin")),
):
    d = target_date or datetime.now(PKT).date()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM vw_daily_cash_summary WHERE txn_date = %s", (d,))
            summary = cur.fetchone() or {
                "txn_date": d.isoformat(),
                "cash_received": 0,
                "card_received": 0,
                "digital_received": 0,
                "gross_received": 0,
                "total_refunded": 0,
                "net_received": 0,
                "payment_count": 0,
            }
            cur.execute(
                """
                SELECT COALESCE(SUM(amount), 0) AS cash_refunded
                FROM refunds
                WHERE (refunded_at AT TIME ZONE 'Asia/Karachi')::date = %s AND method = 'cash'
                """,
                (d,),
            )
            cash_refunded = _money(cur.fetchone()["cash_refunded"])
            expected_cash = max(Decimal("0.00"), _money(summary["cash_received"]) - cash_refunded)

            cur.execute(
                """
                SELECT c.*, u.full_name AS closed_by_name
                FROM daily_cash_closings c
                LEFT JOIN users u ON c.closed_by = u.user_id
                ORDER BY c.closed_at DESC
                LIMIT 20
                """
            )
            closings = cur.fetchall()
            return {
                "date": d.isoformat(),
                "summary": summary,
                "cash_refunded": float(cash_refunded),
                "expected_cash": float(expected_cash),
                "recent_closings": closings,
            }


@router.post("/billing/z-report/close", status_code=201)
def close_z_report(
    payload: ZReportCloseInput,
    user: dict = Depends(require_roles("receptionist", "admin")),
):
    d = payload.closing_date or datetime.now(PKT).date()
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute("SELECT * FROM vw_daily_cash_summary WHERE txn_date = %s", (d,))
            s = cur.fetchone() or {"cash_received": 0, "card_received": 0, "digital_received": 0, "total_refunded": 0}
            cur.execute(
                """
                SELECT COALESCE(SUM(amount), 0) AS cash_refunded
                FROM refunds
                WHERE (refunded_at AT TIME ZONE 'Asia/Karachi')::date = %s AND method = 'cash'
                """,
                (d,),
            )
            cash_refunded = _money(cur.fetchone()["cash_refunded"])
            expected_cash = max(Decimal("0.00"), _money(s["cash_received"]) - cash_refunded)

            cur.execute(
                """
                INSERT INTO daily_cash_closings
                    (closing_date, closed_by, expected_cash, counted_cash, card_total, digital_total, refund_total, notes)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING *
                """,
                (
                    d,
                    user["user_id"],
                    expected_cash,
                    _money(payload.counted_cash),
                    _money(s["card_received"]),
                    _money(s["digital_received"]),
                    _money(s["total_refunded"]),
                    (payload.notes or "").strip() or None,
                ),
            )
            row = dict(cur.fetchone())
            write_audit_log(cur, user["user_id"], "z_report", row["closing_id"], "CLOSE_SHIFT", None, row)
            return row


# ---------------------------------------------------------------------------
# 10. Analytics, Doctor Payouts, Audit Logs & Live PostgreSQL RBAC Lab
# ---------------------------------------------------------------------------
@router.get("/analytics/summary")
def analytics_summary_v2(user: dict = Depends(require_roles("admin", "doctor"))):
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
            cur.execute("SELECT * FROM vw_department_analytics ORDER BY collected_revenue DESC;")
            dept_analytics = cur.fetchall()
            cur.execute("SELECT * FROM vw_peak_booking_hours ORDER BY booking_hour;")
            peak_hours = cur.fetchall()
            cur.execute(
                """
                SELECT * FROM vw_doctor_monthly_revenue
                WHERE revenue_month = (SELECT MAX(revenue_month) FROM vw_doctor_monthly_revenue)
                ORDER BY monthly_revenue_rank ASC
                LIMIT 10
                """
            )
            top_doctors = cur.fetchall()

            payouts = []
            if user["role"] == "admin":
                cur.execute(
                    """
                    SELECT * FROM vw_doctor_payout_monthly
                    WHERE payout_month = (SELECT MAX(payout_month) FROM vw_doctor_payout_monthly)
                    ORDER BY gross_collected DESC
                    """
                )
                payouts = cur.fetchall()

            return {
                "kpis": kpis,
                "department_analytics": dept_analytics,
                "peak_booking_hours": peak_hours,
                "top_doctors_latest_month": top_doctors,
                "doctor_payouts_latest_month": payouts,
            }


@router.get("/audit-logs")
def list_audit_logs(
    entity_type: Optional[str] = None,
    limit: int = Query(default=100, ge=1, le=300),
    _admin: dict = Depends(require_roles("admin")),
):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if entity_type:
                cur.execute(
                    """
                    SELECT l.*, u.full_name AS actor_name, u.role AS actor_role
                    FROM audit_logs l
                    LEFT JOIN users u ON l.actor_user_id = u.user_id
                    WHERE l.entity_type = %s
                    ORDER BY l.created_at DESC
                    LIMIT %s
                    """,
                    (entity_type, limit),
                )
            else:
                cur.execute(
                    """
                    SELECT l.*, u.full_name AS actor_name, u.role AS actor_role
                    FROM audit_logs l
                    LEFT JOIN users u ON l.actor_user_id = u.user_id
                    ORDER BY l.created_at DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
            return cur.fetchall()


@router.get("/rbac-demo")
def rbac_demo_v2(
    role: str = Query(...),
    _user: dict = Depends(require_roles("admin", "doctor")),
):
    if role not in ALLOWED_RBAC_ROLES:
        raise HTTPException(status_code=400, detail=f"Role must be one of: {sorted(ALLOWED_RBAC_ROLES)}")

    with get_conn() as conn:
        cur = conn.cursor(cursor_factory=RealDictCursor)
        try:
            cur.execute(f"SET LOCAL ROLE {role};")
            cur.execute("SELECT record_id, appointment_id, diagnosis FROM medical_records LIMIT 3;")
            rows = cur.fetchall()
            conn.rollback()
            return {
                "role": role,
                "access_granted": True,
                "sample_records": rows,
                "message": f"Role '{role}' is authorized to read medical_records.",
            }
        except psycopg2.Error as exc:
            conn.rollback()
            return {
                "role": role,
                "access_granted": False,
                "pgcode": exc.pgcode,
                "message": str(exc).split("\n")[0],
            }
        finally:
            cur.close()


@router.get("/meta/badges")
def get_sidebar_badges(user: dict = Depends(get_current_user)):
    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            print_cnt = 0
            doctor_cnt = 0
            if user["role"] in ("receptionist", "admin"):
                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM medical_records WHERE prescription_printed_at IS NULL;"
                )
                print_cnt = int(cur.fetchone()["cnt"])
            if user["role"] == "doctor":
                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM appointments WHERE doctor_id = %s AND status = 'scheduled';",
                    (user["user_id"],),
                )
                doctor_cnt = int(cur.fetchone()["cnt"])
            return {"print": print_cnt, "doctor": doctor_cnt}
