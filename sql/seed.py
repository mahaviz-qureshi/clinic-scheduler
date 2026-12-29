"""
Phase 3: Realistic Clinic Dataset Seeder (5,200+ Appointments)
Populates all 9 normalized tables in Neon PostgreSQL while honoring all
CHECK, UNIQUE, FOREIGN KEY, and GiST EXCLUDE constraints.
"""

import hashlib
import os
import random
from datetime import date, datetime, time, timedelta, timezone

import psycopg2
from psycopg2.extras import execute_values
from dotenv import load_dotenv
from faker import Faker

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL not found in .env file.")

fake = Faker()
Faker.seed(42)
random.seed(42)

PKT = timezone(timedelta(hours=5))  # Asia/Karachi (UTC+5)

DEPARTMENTS = [
    ("Cardiology", 3500.00),
    ("Pediatrics", 2000.00),
    ("Dermatology", 2500.00),
    ("Orthopedics", 3000.00),
    ("Neurology", 4000.00),
    ("General Medicine", 1500.00),
]

BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]

DIAGNOSES_BY_DEPT = {
    "Cardiology": [
        "Essential Hypertension (Stage 1)",
        "Mild Sinus Tachycardia",
        "Hyperlipidemia Follow-up",
        "Stable Angina Evaluation",
    ],
    "Pediatrics": [
        "Acute Viral Upper Respiratory Infection",
        "Seasonal Allergic Rhinitis",
        "Routine Growth & Vaccination Check",
        "Mild Acute Gastroenteritis",
    ],
    "Dermatology": [
        "Atopic Dermatitis (Eczema)",
        "Acne Vulgaris (Moderate)",
        "Contact Dermatitis",
        "Seborrheic Dermatitis",
    ],
    "Orthopedics": [
        "Lumbar Muscle Strain",
        "Mild Knee Osteoarthritis",
        "Rotator Cuff Tendinitis",
        "Ankle Sprain Recovery Review",
    ],
    "Neurology": [
        "Episodic Migraine without Aura",
        "Tension-Type Headache",
        "Peripheral Neuropathy Assessment",
        "Benign Positional Vertigo",
    ],
    "General Medicine": [
        "Acute Pharyngitis",
        "Type 2 Diabetes Routine Monitoring",
        "Vitamin D Deficiency",
        "Gastroesophageal Reflux Disease (GERD)",
    ],
}

MEDICINES = [
    ("Paracetamol 500mg", "1 tablet every 8 hours as needed", 5),
    ("Amoxicillin 500mg", "1 capsule twice daily after meals", 7),
    ("Omeprazole 20mg", "1 capsule once daily before breakfast", 14),
    ("Cetirizine 10mg", "1 tablet once daily at bedtime", 10),
    ("Ibuprofen 400mg", "1 tablet twice daily after food", 5),
    ("Amlodipine 5mg", "1 tablet once daily in the morning", 30),
    ("Atorvastatin 20mg", "1 tablet once daily at night", 30),
    ("Metformin 500mg", "1 tablet twice daily with meals", 30),
    ("Vitamin D3 5000 IU", "1 softgel once weekly", 28),
    ("Sumatriptan 50mg", "1 tablet at migraine onset", 7),
    ("Hydrocortisone 1% Cream", "Apply thin layer twice daily", 10),
    ("Azithromycin 250mg", "1 tablet once daily", 5),
]


def hash_demo_password(password: str = "demo123") -> str:
    salt = b"clinic_scheduler_v1_salt"
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 100_000)
    return f"pbkdf2_sha256$100000${salt.hex()}${dk.hex()}"


def random_pk_phone() -> str:
    return f"+92-3{random.randint(0, 4)}{random.randint(0, 9)}-{random.randint(1000000, 9999999)}"


def seed_database():
    conn = psycopg2.connect(DATABASE_URL)
    conn.autocommit = False
    cur = conn.cursor()

    try:
        print("1. Resetting existing tables...")
        cur.execute("""
            TRUNCATE TABLE
                prescriptions,
                medical_records,
                invoices,
                appointments,
                doctor_schedules,
                doctors,
                patients,
                departments,
                users
            RESTART IDENTITY CASCADE;
        """)

        # 1. Departments
        print("2. Inserting departments...")
        dept_rows = execute_values(
            cur,
            "INSERT INTO departments (name, consultation_fee) VALUES %s RETURNING dept_id, name, consultation_fee",
            DEPARTMENTS,
            fetch=True,
        )
        dept_map = {row[0]: (row[1], float(row[2])) for row in dept_rows}
        dept_ids = list(dept_map.keys())

        # 2. Users (1 admin, 2 receptionists, 20 doctors, 500 patients)
        print("3. Inserting 523 users (admin, receptionists, doctors, patients)...")
        pw_hash = hash_demo_password("demo123")
        users_payload = [
            ("Dr. Mahaviz Qureshi", "admin@clinic.com", pw_hash, "admin"),
            ("Ayesha Siddiqui", "reception1@clinic.com", pw_hash, "receptionist"),
            ("Bilal Ahmed", "reception2@clinic.com", pw_hash, "receptionist"),
        ]

        num_doctors = 20
        for i in range(1, num_doctors + 1):
            users_payload.append((f"Dr. {fake.name()}", f"doctor{i}@clinic.com", pw_hash, "doctor"))

        num_patients = 500
        for i in range(1, num_patients + 1):
            users_payload.append((fake.name(), f"patient{i}@clinic.com", pw_hash, "patient"))

        inserted_users = execute_values(
            cur,
            "INSERT INTO users (full_name, email, password_hash, role) VALUES %s RETURNING user_id, role",
            users_payload,
            fetch=True,
            page_size=500,
        )

        doctor_user_ids = [uid for uid, role in inserted_users if role == "doctor"]
        patient_user_ids = [uid for uid, role in inserted_users if role == "patient"]

        # 3. Doctors
        print("4. Inserting doctor profiles & weekly schedules...")
        doctor_dept_map = {}
        doctors_payload = []
        for idx, doc_id in enumerate(doctor_user_ids):
            dept_id = dept_ids[idx % len(dept_ids)]
            doctor_dept_map[doc_id] = dept_id
            dept_name = dept_map[dept_id][0]
            doctors_payload.append((
                doc_id,
                dept_id,
                f"PMC-{20001 + idx}",
                f"Senior specialist in {dept_name} with {random.randint(4, 18)} years of clinical experience.",
            ))

        execute_values(
            cur,
            "INSERT INTO doctors (doctor_id, dept_id, license_no, bio) VALUES %s",
            doctors_payload,
        )

        # 4. Doctor Weekly Schedules (PG DOW: 0=Sun, 1=Mon ... 6=Sat)
        # All doctors work Mon-Fri (1..5), half also work Saturday (6)
        schedules_payload = []
        doctor_shift_lookup = {}  # (doc_id, pg_dow) -> (start_hour, end_hour)
        for idx, doc_id in enumerate(doctor_user_ids):
            days = [1, 2, 3, 4, 5, 6] if idx % 2 == 0 else [1, 2, 3, 4, 5]
            start_hr = 9 if idx % 3 != 0 else 10
            end_hr = 17 if idx % 3 != 0 else 18
            for dow in days:
                schedules_payload.append((doc_id, dow, time(start_hr, 0), time(end_hr, 0)))
                doctor_shift_lookup[(doc_id, dow)] = (start_hr, end_hr)

        execute_values(
            cur,
            "INSERT INTO doctor_schedules (doctor_id, day_of_week, start_time, end_time) VALUES %s",
            schedules_payload,
        )

        # 5. Patients
        print("5. Inserting 500 patient profiles...")
        patients_payload = []
        for pat_id in patient_user_ids:
            dob = fake.date_of_birth(minimum_age=5, maximum_age=80)
            patients_payload.append((
                pat_id,
                dob,
                random.choice(BLOOD_GROUPS),
                random_pk_phone(),
                f"{fake.name()} ({random_pk_phone()})"[:100],
            ))

        execute_values(
            cur,
            "INSERT INTO patients (patient_id, dob, blood_group, phone, emergency_contact) VALUES %s",
            patients_payload,
            page_size=500,
        )

        # 6. Appointments (5,200 conflict-free 30-min slots: 180 past days + 14 upcoming days)
        print("6. Generating 5,200 conflict-free appointments...")
        now_pkt = datetime.now(PKT)
        today_pkt = now_pkt.date()

        used_slots = set()  # (doctor_id, start_dt)
        appointments_payload = []
        target_total = 5200
        target_future = 350

        def generate_slots(count, min_offset_days, max_offset_days, future_mode=False):
            created = 0
            attempts = 0
            while created < count and attempts < count * 20:
                attempts += 1
                doc_id = random.choice(doctor_user_ids)
                day_offset = random.randint(min_offset_days, max_offset_days)
                appt_date = today_pkt + timedelta(days=day_offset)
                pg_dow = (appt_date.weekday() + 1) % 7  # Python Mon=0 -> PG Mon=1, Sun=0

                if (doc_id, pg_dow) not in doctor_shift_lookup:
                    continue

                start_hr, end_hr = doctor_shift_lookup[(doc_id, pg_dow)]
                hour = random.randint(start_hr, end_hr - 1)
                minute = random.choice([0, 30])
                start_dt = datetime(appt_date.year, appt_date.month, appt_date.day, hour, minute, tzinfo=PKT)
                end_dt = start_dt + timedelta(minutes=30)

                if future_mode and start_dt <= now_pkt:
                    continue
                if not future_mode and end_dt >= now_pkt:
                    continue

                key = (doc_id, start_dt)
                if key in used_slots:
                    continue
                used_slots.add(key)

                pat_id = random.choice(patient_user_ids)
                if future_mode:
                    status = "scheduled"
                else:
                    status = random.choices(
                        ["completed", "cancelled", "no_show"],
                        weights=[0.78, 0.12, 0.10],
                        k=1,
                    )[0]

                appointments_payload.append((pat_id, doc_id, start_dt, end_dt, status))
                created += 1

        generate_slots(target_total - target_future, -180, 0, future_mode=False)
        generate_slots(target_future, 0, 14, future_mode=True)

        inserted_appts = execute_values(
            cur,
            """
            INSERT INTO appointments (patient_id, doctor_id, start_time, end_time, status)
            VALUES %s
            RETURNING appointment_id, doctor_id, end_time, status
            """,
            appointments_payload,
            fetch=True,
            page_size=1000,
        )

        # 7. Medical Records & Invoices for all completed appointments
        print("7. Inserting medical records, prescriptions, and invoices...")
        completed_appts = [row for row in inserted_appts if row[3] == "completed"]

        med_records_payload = []
        invoices_payload = []

        for appt_id, doc_id, end_dt, _ in completed_appts:
            dept_id = doctor_dept_map[doc_id]
            dept_name, fee = dept_map[dept_id]
            diagnosis = random.choice(DIAGNOSES_BY_DEPT[dept_name])
            notes = f"Patient evaluated in {dept_name}. Vitals stable; follow-up advised in 2 weeks if symptoms persist."
            med_records_payload.append((appt_id, diagnosis, notes, end_dt))

            inv_status = random.choices(["paid", "unpaid"], weights=[0.85, 0.15], k=1)[0]
            paid_at = end_dt + timedelta(minutes=random.randint(5, 45)) if inv_status == "paid" else None
            invoices_payload.append((appt_id, fee, inv_status, end_dt, paid_at))

        inserted_records = execute_values(
            cur,
            """
            INSERT INTO medical_records (appointment_id, diagnosis, notes, created_at)
            VALUES %s
            RETURNING record_id
            """,
            med_records_payload,
            fetch=True,
            page_size=1000,
        )

        execute_values(
            cur,
            """
            INSERT INTO invoices (appointment_id, amount, status, issued_at, paid_at)
            VALUES %s
            """,
            invoices_payload,
            page_size=1000,
        )

        # 8. Prescriptions (1 to 3 items per medical record)
        prescriptions_payload = []
        for (record_id,) in inserted_records:
            chosen = random.sample(MEDICINES, k=random.randint(1, 3))
            for med_name, dosage, days in chosen:
                prescriptions_payload.append((record_id, med_name, dosage, days))

        execute_values(
            cur,
            """
            INSERT INTO prescriptions (record_id, medicine_name, dosage, duration_days)
            VALUES %s
            """,
            prescriptions_payload,
            page_size=1000,
        )

        # Update planner statistics for accurate EXPLAIN ANALYZE benchmarks
        cur.execute("ANALYZE;")
        conn.commit()

        # Summary counts
        print("\nSeeding complete! Row counts:")
        tables = [
            "users", "departments", "doctors", "patients",
            "doctor_schedules", "appointments", "medical_records",
            "prescriptions", "invoices",
        ]
        for t in tables:
            cur.execute(f"SELECT COUNT(*) FROM {t};")
            print(f"  {t:<20}: {cur.fetchone()[0]:,}")

    except Exception as exc:
        conn.rollback()
        print("Seeding failed, rolled back:", exc)
        raise
    finally:
        cur.close()
        conn.close()


if __name__ == "__main__":
    seed_database()
