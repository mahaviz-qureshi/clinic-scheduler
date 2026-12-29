-- ============================================================================
-- Clinic & Appointment Scheduling System — v2.0 Commercial OS Upgrade
-- Target: Neon PostgreSQL 18.7 (idempotent; preserves all 9 proposal tables)
-- ============================================================================

-- 1) Extend existing proposal tables safely (optional columns only)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE doctors
  ADD COLUMN IF NOT EXISTS qualification TEXT,
  ADD COLUMN IF NOT EXISTS payout_pct NUMERIC(5,2) NOT NULL DEFAULT 70.00
    CHECK (payout_pct BETWEEN 0 AND 100);

ALTER TABLE patients
  ADD COLUMN IF NOT EXISTS gender TEXT
    CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  ADD COLUMN IF NOT EXISTS allergies TEXT,
  ADD COLUMN IF NOT EXISTS chronic_conditions TEXT;

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS token_code TEXT,
  ADD COLUMN IF NOT EXISTS visit_type TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (visit_type IN ('scheduled', 'walk_in', 'follow_up', 'emergency')),
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS consultation_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS handed_over_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
  ADD COLUMN IF NOT EXISTS is_followup_free BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE medical_records
  ADD COLUMN IF NOT EXISTS chief_complaint TEXT,
  ADD COLUMN IF NOT EXISTS lab_tests TEXT,
  ADD COLUMN IF NOT EXISTS revisit_days INTEGER
    CHECK (revisit_days IS NULL OR (revisit_days BETWEEN 1 AND 365)),
  ADD COLUMN IF NOT EXISTS revisit_date DATE,
  ADD COLUMN IF NOT EXISTS prescription_printed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS print_count INTEGER NOT NULL DEFAULT 0;

-- 2) White-label clinic settings & business rules (singleton row)
CREATE TABLE IF NOT EXISTS clinic_settings (
  setting_id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (setting_id = 1),
  clinic_name TEXT NOT NULL DEFAULT 'City Care Clinic & Diagnostics',
  tagline TEXT NOT NULL DEFAULT 'Outpatient Consultation & Digital Prescription Center',
  address TEXT NOT NULL DEFAULT 'Main Mansehra Road, Abbottabad',
  phone TEXT NOT NULL DEFAULT '+92-992-000000',
  email TEXT NOT NULL DEFAULT 'info@citycareclinic.pk',
  currency TEXT NOT NULL DEFAULT 'PKR',
  slot_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 120),
  followup_free_days INTEGER NOT NULL DEFAULT 7 CHECK (followup_free_days BETWEEN 0 AND 90),
  followup_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00 CHECK (followup_discount_pct BETWEEN 0 AND 100),
  max_receptionist_discount_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00 CHECK (max_receptionist_discount_pct BETWEEN 0 AND 100),
  cancel_free_hours INTEGER NOT NULL DEFAULT 2 CHECK (cancel_free_hours BETWEEN 0 AND 72),
  receipt_footer TEXT NOT NULL DEFAULT 'Please bring this slip and advised reports on your follow-up visit.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO clinic_settings (setting_id) VALUES (1)
ON CONFLICT (setting_id) DO NOTHING;

-- 3) Receptionist check-in vitals
CREATE TABLE IF NOT EXISTS patient_vitals (
  vital_id SERIAL PRIMARY KEY,
  appointment_id INTEGER UNIQUE NOT NULL REFERENCES appointments(appointment_id) ON DELETE CASCADE,
  bp_systolic INTEGER CHECK (bp_systolic IS NULL OR bp_systolic BETWEEN 40 AND 300),
  bp_diastolic INTEGER CHECK (bp_diastolic IS NULL OR bp_diastolic BETWEEN 20 AND 200),
  temperature_f NUMERIC(4,1) CHECK (temperature_f IS NULL OR temperature_f BETWEEN 90.0 AND 110.0),
  pulse_bpm INTEGER CHECK (pulse_bpm IS NULL OR pulse_bpm BETWEEN 30 AND 250),
  spo2_pct INTEGER CHECK (spo2_pct IS NULL OR spo2_pct BETWEEN 50 AND 100),
  weight_kg NUMERIC(5,2) CHECK (weight_kg IS NULL OR weight_kg BETWEEN 0.5 AND 400.0),
  recorded_by INTEGER REFERENCES users(user_id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4) Doctor leave & holiday blocking
CREATE TABLE IF NOT EXISTS doctor_leaves (
  leave_id SERIAL PRIMARY KEY,
  doctor_id INTEGER NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
  leave_date DATE NOT NULL,
  reason TEXT,
  created_by INTEGER REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (doctor_id, leave_date)
);

-- 5) Medicine master catalog for instant Rx autocomplete
CREATE TABLE IF NOT EXISTS medicine_master (
  medicine_id SERIAL PRIMARY KEY,
  brand_name TEXT NOT NULL,
  generic_name TEXT,
  form TEXT NOT NULL DEFAULT 'Tablet',
  default_dosage TEXT NOT NULL DEFAULT '1-0-1 after meal',
  default_days INTEGER NOT NULL DEFAULT 5 CHECK (default_days BETWEEN 1 AND 365),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (brand_name, form)
);

INSERT INTO medicine_master (brand_name, generic_name, form, default_dosage, default_days) VALUES
  ('Panadol 500mg', 'Paracetamol', 'Tablet', '1-1-1 after meal', 3),
  ('Panadol Extra', 'Paracetamol + Caffeine', 'Tablet', '1-0-1 after meal', 3),
  ('Brufen 400mg', 'Ibuprofen', 'Tablet', '1-0-1 after meal', 5),
  ('Augmentin 625mg', 'Amoxicillin + Clavulanate', 'Tablet', '1-0-1 after meal', 5),
  ('Cefixime 400mg', 'Cefixime', 'Capsule', '1-0-0 after breakfast', 5),
  ('Azomax 500mg', 'Azithromycin', 'Tablet', '1-0-0 before meal', 3),
  ('Flagyl 400mg', 'Metronidazole', 'Tablet', '1-1-1 after meal', 5),
  ('Risek 20mg', 'Omeprazole', 'Capsule', '1-0-0 before breakfast', 14),
  ('Risek 40mg', 'Omeprazole', 'Capsule', '1-0-0 before breakfast', 14),
  ('Disprin 300mg', 'Aspirin', 'Tablet', '1 tab dissolved if needed', 1),
  ('Avil 25mg', 'Pheniramine', 'Tablet', '0-0-1 at bedtime', 3),
  ('Rigix 10mg', 'Cetirizine', 'Tablet', '0-0-1 at bedtime', 7),
  ('Arinac Forte', 'Ibuprofen + Pseudoephedrine', 'Tablet', '1-0-1 after meal', 3),
  ('Glucophage 500mg', 'Metformin', 'Tablet', '1-0-1 with meal', 30),
  ('Concor 5mg', 'Bisoprolol', 'Tablet', '1-0-0 morning', 30),
  ('Lipitor 20mg', 'Atorvastatin', 'Tablet', '0-0-1 at bedtime', 30),
  ('Ventolin Inhaler', 'Salbutamol', 'Inhaler', '2 puffs as needed', 30),
  ('ORS Sachet', 'Oral Rehydration Salts', 'Sachet', '1 sachet in 1L water daily', 3),
  ('Surbex Z', 'Multivitamin + Zinc', 'Tablet', '1-0-0 after breakfast', 30),
  ('SunnyD 200,000 IU', 'Cholecalciferol (Vitamin D3)', 'Softgel', '1 cap monthly', 30)
ON CONFLICT (brand_name, form) DO NOTHING;

-- 6) Commercial billing: line items, split payments, refunds & Z-Reports
CREATE TABLE IF NOT EXISTS invoice_items (
  item_id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(invoice_id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('consultation', 'procedure', 'lab_test', 'discount', 'tax', 'misc')),
  description TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(10,2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  created_by INTEGER REFERENCES users(user_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (item_type = 'discount' AND unit_price <= 0)
    OR (item_type <> 'discount' AND unit_price >= 0)
  )
);

CREATE TABLE IF NOT EXISTS payments (
  payment_id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(invoice_id) ON DELETE RESTRICT,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'jazzcash', 'easypaisa', 'bank_transfer')),
  reference_no TEXT,
  received_by INTEGER REFERENCES users(user_id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  refund_id SERIAL PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(invoice_id) ON DELETE RESTRICT,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'jazzcash', 'easypaisa', 'bank_transfer')),
  reason TEXT NOT NULL,
  approved_by INTEGER REFERENCES users(user_id),
  refunded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS daily_cash_closings (
  closing_id SERIAL PRIMARY KEY,
  closing_date DATE NOT NULL,
  closed_by INTEGER REFERENCES users(user_id),
  expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
  counted_cash NUMERIC(12,2) NOT NULL DEFAULT 0,
  cash_variance NUMERIC(12,2) GENERATED ALWAYS AS (counted_cash - expected_cash) STORED,
  card_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  digital_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  refund_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  notes TEXT,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7) Atomic daily token generator (e.g., CAR-001, MED-002)
CREATE TABLE IF NOT EXISTS daily_token_counters (
  token_date DATE NOT NULL,
  doctor_id INTEGER NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
  last_number INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (token_date, doctor_id)
);

CREATE OR REPLACE FUNCTION generate_daily_token(
  p_doctor_id INTEGER,
  p_date DATE DEFAULT (NOW() AT TIME ZONE 'Asia/Karachi')::date
)
RETURNS TEXT
LANGUAGE plpgsql
AS $$
DECLARE
  v_seq INTEGER;
  v_prefix TEXT;
BEGIN
  SELECT UPPER(LEFT(REGEXP_REPLACE(dept.name, '[^A-Za-z]', '', 'g'), 3))
  INTO v_prefix
  FROM doctors doc
  JOIN departments dept ON doc.dept_id = dept.dept_id
  WHERE doc.doctor_id = p_doctor_id;

  v_prefix := COALESCE(NULLIF(v_prefix, ''), 'CLN');

  INSERT INTO daily_token_counters (token_date, doctor_id, last_number)
  VALUES (p_date, p_doctor_id, 1)
  ON CONFLICT (token_date, doctor_id)
  DO UPDATE SET last_number = daily_token_counters.last_number + 1
  RETURNING last_number INTO v_seq;

  RETURN v_prefix || '-' || LPAD(v_seq::TEXT, 3, '0');
END;
$$;

-- 8) Immutable audit log (no FK to appointments/invoices so test cleanups do not fail)
CREATE TABLE IF NOT EXISTS audit_logs (
  log_id BIGSERIAL PRIMARY KEY,
  actor_user_id INTEGER REFERENCES users(user_id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  old_data JSONB,
  new_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_unpaid_issued ON invoices (issued_at DESC) WHERE status = 'unpaid';
CREATE INDEX IF NOT EXISTS idx_payments_received_at ON payments (received_at DESC);
CREATE INDEX IF NOT EXISTS idx_appointments_token_code ON appointments (token_code) WHERE token_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_doctor_leaves_lookup ON doctor_leaves (doctor_id, leave_date);

CREATE OR REPLACE FUNCTION fn_audit_appointments()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_logs (entity_type, entity_id, action, new_data)
    VALUES ('appointment', NEW.appointment_id::TEXT, 'INSERT', jsonb_build_object(
      'status', NEW.status, 'token_code', NEW.token_code, 'visit_type', NEW.visit_type, 'doctor_id', NEW.doctor_id
    ));
  ELSIF TG_OP = 'UPDATE' AND (
    OLD.status IS DISTINCT FROM NEW.status
    OR OLD.checked_in_at IS DISTINCT FROM NEW.checked_in_at
    OR OLD.consultation_started_at IS DISTINCT FROM NEW.consultation_started_at
    OR OLD.handed_over_at IS DISTINCT FROM NEW.handed_over_at
  ) THEN
    INSERT INTO audit_logs (entity_type, entity_id, action, old_data, new_data)
    VALUES (
      'appointment',
      NEW.appointment_id::TEXT,
      'STATUS_CHANGE',
      jsonb_build_object('status', OLD.status, 'checked_in_at', OLD.checked_in_at),
      jsonb_build_object(
        'status', NEW.status,
        'checked_in_at', NEW.checked_in_at,
        'consultation_started_at', NEW.consultation_started_at,
        'handed_over_at', NEW.handed_over_at
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_appointments ON appointments;
CREATE TRIGGER trg_audit_appointments
AFTER INSERT OR UPDATE ON appointments
FOR EACH ROW EXECUTE FUNCTION fn_audit_appointments();

CREATE OR REPLACE FUNCTION fn_audit_invoices()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO audit_logs (entity_type, entity_id, action, new_data)
    VALUES ('invoice', NEW.invoice_id::TEXT, 'INSERT', jsonb_build_object(
      'appointment_id', NEW.appointment_id, 'amount', NEW.amount, 'status', NEW.status
    ));
  ELSIF TG_OP = 'UPDATE' AND (
    OLD.status IS DISTINCT FROM NEW.status OR OLD.amount IS DISTINCT FROM NEW.amount
  ) THEN
    INSERT INTO audit_logs (entity_type, entity_id, action, old_data, new_data)
    VALUES (
      'invoice',
      NEW.invoice_id::TEXT,
      'UPDATE',
      jsonb_build_object('amount', OLD.amount, 'status', OLD.status),
      jsonb_build_object('amount', NEW.amount, 'status', NEW.status)
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_invoices ON invoices;
CREATE TRIGGER trg_audit_invoices
AFTER INSERT OR UPDATE ON invoices
FOR EACH ROW EXECUTE FUNCTION fn_audit_invoices();

-- 9) Leave-aware slot wrapper (preserves original get_available_slots untouched)
CREATE OR REPLACE FUNCTION get_available_slots_v2(
  p_doctor_id INTEGER,
  p_date DATE,
  p_slot_minutes INTEGER DEFAULT 30,
  p_tz TEXT DEFAULT 'Asia/Karachi'
)
RETURNS TABLE (slot_start TIMESTAMPTZ, slot_end TIMESTAMPTZ)
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM doctor_leaves
    WHERE doctor_id = p_doctor_id AND leave_date = p_date
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT g.slot_start, g.slot_end
  FROM get_available_slots(p_doctor_id, p_date, p_slot_minutes, p_tz) AS g;
END;
$$;

-- 10) New commercial & TV-board analytical views
CREATE OR REPLACE VIEW vw_live_queue_board AS
SELECT
  a.appointment_id,
  COALESCE(a.token_code, '#' || a.appointment_id::TEXT) AS token_display,
  a.visit_type,
  a.start_time,
  a.doctor_id,
  du.full_name AS doctor_name,
  dept.name AS department_name,
  CASE
    WHEN a.handed_over_at IS NOT NULL THEN 'handed_over'
    WHEN a.status = 'completed' THEN 'ready_at_reception'
    WHEN a.consultation_started_at IS NOT NULL THEN 'in_consultation'
    WHEN a.checked_in_at IS NOT NULL THEN 'waiting'
    ELSE 'booked'
  END AS queue_stage
FROM appointments a
JOIN doctors doc ON a.doctor_id = doc.doctor_id
JOIN users du ON doc.doctor_id = du.user_id
JOIN departments dept ON doc.dept_id = dept.dept_id
WHERE (a.start_time AT TIME ZONE 'Asia/Karachi')::date = (NOW() AT TIME ZONE 'Asia/Karachi')::date
  AND a.status IN ('scheduled', 'completed')
ORDER BY
  CASE
    WHEN a.consultation_started_at IS NOT NULL AND a.status = 'scheduled' THEN 0
    WHEN a.checked_in_at IS NOT NULL AND a.status = 'scheduled' THEN 1
    WHEN a.status = 'completed' AND a.handed_over_at IS NULL THEN 2
    ELSE 3
  END,
  a.start_time ASC;

CREATE OR REPLACE VIEW vw_daily_cash_summary AS
WITH pay_daily AS (
  SELECT
    (received_at AT TIME ZONE 'Asia/Karachi')::date AS txn_date,
    SUM(CASE WHEN method = 'cash' THEN amount ELSE 0 END) AS cash_received,
    SUM(CASE WHEN method = 'card' THEN amount ELSE 0 END) AS card_received,
    SUM(CASE WHEN method IN ('jazzcash', 'easypaisa', 'bank_transfer') THEN amount ELSE 0 END) AS digital_received,
    SUM(amount) AS gross_received,
    COUNT(*) AS payment_count
  FROM payments
  GROUP BY (received_at AT TIME ZONE 'Asia/Karachi')::date
),
ref_daily AS (
  SELECT
    (refunded_at AT TIME ZONE 'Asia/Karachi')::date AS txn_date,
    SUM(amount) AS total_refunded
  FROM refunds
  GROUP BY (refunded_at AT TIME ZONE 'Asia/Karachi')::date
)
SELECT
  COALESCE(p.txn_date, r.txn_date) AS txn_date,
  COALESCE(p.cash_received, 0) AS cash_received,
  COALESCE(p.card_received, 0) AS card_received,
  COALESCE(p.digital_received, 0) AS digital_received,
  COALESCE(p.gross_received, 0) AS gross_received,
  COALESCE(r.total_refunded, 0) AS total_refunded,
  COALESCE(p.gross_received, 0) - COALESCE(r.total_refunded, 0) AS net_received,
  COALESCE(p.payment_count, 0) AS payment_count
FROM pay_daily p
FULL OUTER JOIN ref_daily r ON p.txn_date = r.txn_date
ORDER BY txn_date DESC;

CREATE OR REPLACE VIEW vw_doctor_payout_monthly AS
SELECT
  DATE_TRUNC('month', inv.issued_at AT TIME ZONE 'Asia/Karachi')::date AS payout_month,
  doc.doctor_id,
  du.full_name AS doctor_name,
  dept.name AS department_name,
  doc.payout_pct,
  COUNT(*) FILTER (WHERE inv.status = 'paid') AS paid_visits,
  COALESCE(SUM(inv.amount) FILTER (WHERE inv.status = 'paid'), 0) AS gross_collected,
  ROUND(COALESCE(SUM(inv.amount) FILTER (WHERE inv.status = 'paid'), 0) * (doc.payout_pct / 100.0), 2) AS doctor_share,
  ROUND(COALESCE(SUM(inv.amount) FILTER (WHERE inv.status = 'paid'), 0) * ((100.0 - doc.payout_pct) / 100.0), 2) AS clinic_share
FROM invoices inv
JOIN appointments a ON inv.appointment_id = a.appointment_id
JOIN doctors doc ON a.doctor_id = doc.doctor_id
JOIN users du ON doc.doctor_id = du.user_id
JOIN departments dept ON doc.dept_id = dept.dept_id
GROUP BY 1, doc.doctor_id, du.full_name, dept.name, doc.payout_pct
ORDER BY 1 DESC, gross_collected DESC;

-- 11) Least-privilege RBAC grants on new objects (medical_records stays denied for receptionist!)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_admin') THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO clinic_admin';
    EXECUTE 'GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO clinic_admin';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_doctor') THEN
    EXECUTE 'GRANT SELECT ON clinic_settings, medicine_master, patient_vitals, doctor_leaves, vw_live_queue_board TO clinic_doctor';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinic_receptionist') THEN
    EXECUTE 'GRANT SELECT ON clinic_settings, medicine_master, doctor_leaves, vw_live_queue_board, vw_daily_cash_summary TO clinic_receptionist';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON patient_vitals, invoice_items, payments, daily_cash_closings, daily_token_counters TO clinic_receptionist';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO clinic_receptionist';
    EXECUTE 'REVOKE ALL ON TABLE medical_records FROM clinic_receptionist';
  END IF;
END $$;

-- 12) Verification query
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;
