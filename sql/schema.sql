-- ============================================================================
-- Clinic & Appointment Scheduling System — Core 3NF Schema (PostgreSQL 16)
-- ============================================================================

-- Required for combining equality (=) and timestamp range overlap (&&)
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Centralized Authentication & Role Directory
CREATE TABLE users (
    user_id       SERIAL PRIMARY KEY,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          VARCHAR(20) NOT NULL
        CHECK (role IN ('admin', 'doctor', 'receptionist', 'patient')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Clinical Departments & Standard Consultation Fees
CREATE TABLE departments (
    dept_id          SERIAL PRIMARY KEY,
    name             VARCHAR(100) NOT NULL UNIQUE,
    consultation_fee NUMERIC(10, 2) NOT NULL CHECK (consultation_fee >= 0)
);

-- 3. Physician Profiles (1:0..1 with users, N:1 with departments)
CREATE TABLE doctors (
    doctor_id  INT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    dept_id    INT NOT NULL REFERENCES departments(dept_id) ON DELETE RESTRICT,
    license_no VARCHAR(50) NOT NULL UNIQUE,
    bio        TEXT
);

-- 4. Patient Profiles (1:0..1 with users)
CREATE TABLE patients (
    patient_id        INT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    dob               DATE NOT NULL CHECK (dob <= CURRENT_DATE),
    blood_group       VARCHAR(5)
        CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    phone             VARCHAR(25) NOT NULL,
    emergency_contact VARCHAR(100)
);

-- 5. Recurring Weekly Doctor Availability (0 = Sunday ... 6 = Saturday)
CREATE TABLE doctor_schedules (
    schedule_id SERIAL PRIMARY KEY,
    doctor_id   INT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time  TIME NOT NULL,
    end_time    TIME NOT NULL,
    CONSTRAINT valid_schedule_window CHECK (end_time > start_time),
    CONSTRAINT unique_doctor_shift UNIQUE (doctor_id, day_of_week, start_time)
);

-- 6. Booked Appointments with Database-Level Double-Booking Prevention
CREATE TABLE appointments (
    appointment_id SERIAL PRIMARY KEY,
    patient_id     INT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    doctor_id      INT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    start_time     TIMESTAMPTZ NOT NULL,
    end_time       TIMESTAMPTZ NOT NULL,
    status         VARCHAR(20) NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'completed', 'cancelled', 'no_show')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_appointment_range CHECK (end_time > start_time),

    -- Blocks overlapping active appointments for the same doctor even under concurrency
    CONSTRAINT no_doctor_overlap EXCLUDE USING gist (
        doctor_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
    ) WHERE (status = 'scheduled')
);

-- 7. Visit-Linked Medical Records (1:0..1 with appointments)
CREATE TABLE medical_records (
    record_id      SERIAL PRIMARY KEY,
    appointment_id INT NOT NULL UNIQUE REFERENCES appointments(appointment_id) ON DELETE CASCADE,
    diagnosis      TEXT NOT NULL,
    notes          TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Multi-Item Prescriptions per Clinical Visit
CREATE TABLE prescriptions (
    prescription_id SERIAL PRIMARY KEY,
    record_id       INT NOT NULL REFERENCES medical_records(record_id) ON DELETE CASCADE,
    medicine_name   VARCHAR(150) NOT NULL,
    dosage          VARCHAR(100) NOT NULL,
    duration_days   INT NOT NULL CHECK (duration_days > 0)
);

-- 9. Consultation Billing Invoices (1:0..1 with appointments)
CREATE TABLE invoices (
    invoice_id     SERIAL PRIMARY KEY,
    appointment_id INT NOT NULL UNIQUE REFERENCES appointments(appointment_id) ON DELETE CASCADE,
    amount         NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
    status         VARCHAR(20) NOT NULL DEFAULT 'unpaid'
        CHECK (status IN ('unpaid', 'paid', 'void')),
    issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at        TIMESTAMPTZ,
    CONSTRAINT paid_timestamp_check CHECK (
        (status = 'paid' AND paid_at IS NOT NULL) OR
        (status <> 'paid')
    )
);

-- ============================================================================
-- Composite & Foreign-Key Indexes (for Query Optimization Benchmarks)
-- ============================================================================
CREATE INDEX idx_appointments_doctor_start   ON appointments (doctor_id, start_time);
CREATE INDEX idx_appointments_patient_status ON appointments (patient_id, status);
CREATE INDEX idx_doctors_dept                ON doctors (dept_id);
CREATE INDEX idx_schedules_doctor_day        ON doctor_schedules (doctor_id, day_of_week);
CREATE INDEX idx_prescriptions_record        ON prescriptions (record_id);
CREATE INDEX idx_invoices_status             ON invoices (status);
