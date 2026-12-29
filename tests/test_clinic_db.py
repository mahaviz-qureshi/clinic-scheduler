"""
Automated database integrity, concurrency, trigger, and RBAC tests
for Clinic & Appointment Scheduling System (Neon PostgreSQL 18.7).
All synthetic test rows are deleted in finally blocks.
"""

import os
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from decimal import Decimal

import psycopg2
from dotenv import load_dotenv

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")


def connect():
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL not set in .env")
    return psycopg2.connect(DATABASE_URL, connect_timeout=15)


def find_open_slot_and_patients():
    """Finds a future weekday open slot, its department fee, and two distinct patients."""
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT patient_id FROM patients ORDER BY patient_id LIMIT 2;")
            patients = [row[0] for row in cur.fetchall()]
            assert len(patients) == 2, "Need at least 2 seeded patients."

            cur.execute(
                """
                SELECT doc.doctor_id, d.consultation_fee
                FROM doctors doc
                JOIN departments d ON doc.dept_id = d.dept_id
                ORDER BY doc.doctor_id;
                """
            )
            doctors = cur.fetchall()

            for offset in range(1, 31):
                target = date.today() + timedelta(days=offset)
                for doctor_id, fee in doctors:
                    cur.execute(
                        "SELECT slot_start, slot_end FROM get_available_slots(%s, %s, 30, 'Asia/Karachi') LIMIT 1;",
                        (doctor_id, target),
                    )
                    slot = cur.fetchone()
                    if slot:
                        return patients[0], patients[1], doctor_id, fee, slot[0], slot[1]

    raise RuntimeError("No open 30-minute slot found in the next 30 days.")


def cleanup_appointments(appt_ids):
    if not appt_ids:
        return
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM invoices WHERE appointment_id = ANY(%s);", (appt_ids,))
            cur.execute("DELETE FROM medical_records WHERE appointment_id = ANY(%s);", (appt_ids,))
            cur.execute("DELETE FROM appointments WHERE appointment_id = ANY(%s);", (appt_ids,))
        conn.commit()


def test_seeded_scale():
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM appointments;")
            assert cur.fetchone()[0] >= 5200
            cur.execute("SELECT COUNT(*) FROM invoices;")
            assert cur.fetchone()[0] >= 3795


def test_concurrent_double_booking_blocked():
    p1, p2, doctor_id, _fee, slot_start, slot_end = find_open_slot_and_patients()
    barrier = threading.Barrier(2)
    created_ids = []

    def attempt_booking(patient_id):
        conn = connect()
        try:
            with conn.cursor() as cur:
                barrier.wait(timeout=15)
                cur.execute(
                    "CALL book_appointment(%s, %s, %s, %s, 'Asia/Karachi', NULL);",
                    (patient_id, doctor_id, slot_start, slot_end),
                )
                new_id = cur.fetchone()[0]
            conn.commit()
            return ("ok", new_id, None)
        except psycopg2.Error as exc:
            conn.rollback()
            return ("error", exc.pgcode, str(exc).split("\n")[0])
        finally:
            conn.close()

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(attempt_booking, [p1, p2]))

        successes = [r for r in results if r[0] == "ok"]
        errors = [r for r in results if r[0] == "error"]
        created_ids = [r[1] for r in successes]

        assert len(successes) == 1, f"Expected exactly 1 booking, got: {results}"
        assert len(errors) == 1, f"Expected exactly 1 conflict error, got: {results}"
        assert errors[0][1] == "23P01", f"Expected btree_gist 23P01 violation, got: {errors[0]}"
    finally:
        cleanup_appointments(created_ids)


def test_auto_invoice_trigger():
    p1, _p2, doctor_id, expected_fee, slot_start, slot_end = find_open_slot_and_patients()
    created_ids = []
    try:
        with connect() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "CALL book_appointment(%s, %s, %s, %s, 'Asia/Karachi', NULL);",
                    (p1, doctor_id, slot_start, slot_end),
                )
                appt_id = cur.fetchone()[0]
                created_ids.append(appt_id)

                cur.execute(
                    "UPDATE appointments SET status = 'completed' WHERE appointment_id = %s;",
                    (appt_id,),
                )
                cur.execute(
                    "SELECT amount, status FROM invoices WHERE appointment_id = %s;",
                    (appt_id,),
                )
                inv = cur.fetchone()
            conn.commit()

        assert inv is not None, "trg_auto_invoice did not create an invoice row."
        assert Decimal(inv[0]) == Decimal(expected_fee)
        assert inv[1] == "unpaid"
    finally:
        cleanup_appointments(created_ids)


def test_rbac_least_privilege():
    # Receptionist must be denied SELECT on medical_records (42501)
    conn = connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SET LOCAL ROLE clinic_receptionist;")
            try:
                cur.execute("SELECT record_id FROM medical_records LIMIT 1;")
                raise AssertionError("clinic_receptionist should not read medical_records.")
            except psycopg2.Error as exc:
                assert exc.pgcode == "42501"
                conn.rollback()
    finally:
        conn.close()

    # Doctor must be allowed to read medical_records
    conn = connect()
    try:
        with conn.cursor() as cur:
            cur.execute("SET LOCAL ROLE clinic_doctor;")
            cur.execute("SELECT record_id FROM medical_records LIMIT 1;")
            assert cur.fetchone() is not None
        conn.rollback()
    finally:
        conn.close()
