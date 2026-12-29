-- ============================================================================
-- Role-Based Access Control (RBAC) — Least-Privilege Security
-- ============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_admin') THEN
        CREATE ROLE clinic_admin NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_doctor') THEN
        CREATE ROLE clinic_doctor NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_receptionist') THEN
        CREATE ROLE clinic_receptionist NOLOGIN;
    END IF;
END
$$;

-- Lock down default PUBLIC privileges on clinical tables
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

-- Schema access
GRANT USAGE ON SCHEMA public TO clinic_admin, clinic_doctor, clinic_receptionist;

-- ----------------------------------------------------------------------------
-- 1. clinic_admin: Full operational & reporting access
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO clinic_admin;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO clinic_admin;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO clinic_admin;
GRANT EXECUTE ON ALL PROCEDURES IN SCHEMA public TO clinic_admin;

-- ----------------------------------------------------------------------------
-- 2. clinic_receptionist: Scheduling, patient onboarding & billing ONLY
--    STRICTLY NO ACCESS to medical_records or prescriptions
-- ----------------------------------------------------------------------------
GRANT SELECT ON departments, doctors, doctor_schedules TO clinic_receptionist;
GRANT SELECT, INSERT, UPDATE ON users, patients, appointments, invoices TO clinic_receptionist;

GRANT USAGE, SELECT ON SEQUENCE
    users_user_id_seq,
    appointments_appointment_id_seq,
    invoices_invoice_id_seq
TO clinic_receptionist;

GRANT EXECUTE ON PROCEDURE book_appointment(INT, INT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, INT) TO clinic_receptionist;
GRANT EXECUTE ON FUNCTION get_available_slots(INT, DATE, INT, TEXT) TO clinic_receptionist;

REVOKE ALL ON medical_records, prescriptions FROM clinic_receptionist;

-- ----------------------------------------------------------------------------
-- 3. clinic_doctor: View schedules/appointments + write clinical records
--    Cannot delete invoices or modify billing fees
-- ----------------------------------------------------------------------------
GRANT SELECT ON users, departments, doctors, patients, doctor_schedules TO clinic_doctor;
GRANT SELECT, UPDATE (status) ON appointments TO clinic_doctor;
GRANT SELECT, INSERT, UPDATE ON medical_records, prescriptions TO clinic_doctor;
GRANT SELECT ON invoices TO clinic_doctor;

GRANT USAGE, SELECT ON SEQUENCE
    medical_records_record_id_seq,
    prescriptions_prescription_id_seq
TO clinic_doctor;
