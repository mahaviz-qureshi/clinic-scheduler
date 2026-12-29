-- ============================================================================
-- Stored Procedures, Functions, Triggers & Analytical Views
-- ============================================================================

-- 1. Atomic Appointment Booking Stored Procedure
CREATE OR REPLACE PROCEDURE book_appointment(
    p_patient_id      INT,
    p_doctor_id       INT,
    p_start_time      TIMESTAMPTZ,
    p_end_time        TIMESTAMPTZ,
    p_tz              TEXT DEFAULT 'Asia/Karachi',
    INOUT p_appointment_id INT DEFAULT NULL
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_local_start TIMESTAMP;
    v_local_end   TIMESTAMP;
    v_dow         SMALLINT;
    v_in_schedule BOOLEAN;
BEGIN
    IF p_end_time <= p_start_time THEN
        RAISE EXCEPTION 'Invalid time range: end_time must be strictly after start_time.'
            USING ERRCODE = '22007';
    END IF;

    v_local_start := p_start_time AT TIME ZONE p_tz;
    v_local_end   := p_end_time AT TIME ZONE p_tz;

    IF v_local_start::DATE <> v_local_end::DATE THEN
        RAISE EXCEPTION 'Appointments cannot span across multiple calendar days.'
            USING ERRCODE = '22007';
    END IF;

    v_dow := EXTRACT(DOW FROM v_local_start)::SMALLINT;

    -- Verify the requested interval falls inside the doctor's recurring weekly shift
    SELECT EXISTS (
        SELECT 1
        FROM doctor_schedules ds
        WHERE ds.doctor_id = p_doctor_id
          AND ds.day_of_week = v_dow
          AND v_local_start::TIME >= ds.start_time
          AND v_local_end::TIME   <= ds.end_time
    ) INTO v_in_schedule;

    IF NOT v_in_schedule THEN
        RAISE EXCEPTION 'Doctor % is not scheduled to work during this time window.', p_doctor_id
            USING ERRCODE = 'P0001';
    END IF;

    -- Insert atomically; PostgreSQL's no_doctor_overlap EXCLUDE constraint blocks race conditions
    INSERT INTO appointments (patient_id, doctor_id, start_time, end_time, status)
    VALUES (p_patient_id, p_doctor_id, p_start_time, p_end_time, 'scheduled')
    RETURNING appointment_id INTO p_appointment_id;

EXCEPTION
    WHEN exclusion_violation THEN
        RAISE EXCEPTION 'Time slot conflict: Doctor % already has a scheduled appointment overlapping this interval.', p_doctor_id
            USING ERRCODE = '23P01';
END;
$$;


-- 2. Dynamic Open Time-Slot Discovery (for Booking Portal)
CREATE OR REPLACE FUNCTION get_available_slots(
    p_doctor_id    INT,
    p_date         DATE,
    p_slot_minutes INT DEFAULT 30,
    p_tz           TEXT DEFAULT 'Asia/Karachi'
)
RETURNS TABLE (
    slot_start TIMESTAMPTZ,
    slot_end   TIMESTAMPTZ
)
LANGUAGE sql
STABLE
AS $$
    WITH shifts AS (
        SELECT
            (p_date + ds.start_time) AT TIME ZONE p_tz AS shift_start,
            (p_date + ds.end_time)   AT TIME ZONE p_tz AS shift_end
        FROM doctor_schedules ds
        WHERE ds.doctor_id = p_doctor_id
          AND ds.day_of_week = EXTRACT(DOW FROM p_date)::SMALLINT
    ),
    candidate_slots AS (
        SELECT
            gs AS slot_start,
            gs + make_interval(mins => p_slot_minutes) AS slot_end
        FROM shifts s,
             LATERAL generate_series(
                 s.shift_start,
                 s.shift_end - make_interval(mins => p_slot_minutes),
                 make_interval(mins => p_slot_minutes)
             ) AS gs
    )
    SELECT c.slot_start, c.slot_end
    FROM candidate_slots c
    WHERE NOT EXISTS (
        SELECT 1
        FROM appointments a
        WHERE a.doctor_id = p_doctor_id
          AND a.status = 'scheduled'
          AND tstzrange(a.start_time, a.end_time, '[)') &&
              tstzrange(c.slot_start, c.slot_end, '[)')
    )
    ORDER BY c.slot_start;
$$;


-- 3. Auto-Invoice Trigger on Appointment Completion
CREATE OR REPLACE FUNCTION generate_invoice_on_completion()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_fee NUMERIC(10, 2);
BEGIN
    IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
        SELECT d.consultation_fee INTO v_fee
        FROM doctors doc
        JOIN departments d ON doc.dept_id = d.dept_id
        WHERE doc.doctor_id = NEW.doctor_id;

        INSERT INTO invoices (appointment_id, amount, status)
        VALUES (NEW.appointment_id, v_fee, 'unpaid')
        ON CONFLICT (appointment_id) DO NOTHING;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_invoice ON appointments;
CREATE TRIGGER trg_auto_invoice
AFTER UPDATE OF status ON appointments
FOR EACH ROW
EXECUTE FUNCTION generate_invoice_on_completion();


-- 4. Analytical Views (Admin Dashboard & Reporting)

-- 4A. Monthly Doctor Revenue & Rank using Window Functions
CREATE OR REPLACE VIEW vw_doctor_monthly_revenue AS
WITH monthly_stats AS (
    SELECT
        DATE_TRUNC('month', a.start_time)::DATE AS revenue_month,
        doc.doctor_id,
        u.full_name AS doctor_name,
        d.name AS department_name,
        COUNT(a.appointment_id) AS completed_visits,
        COALESCE(SUM(i.amount), 0) AS total_billed,
        COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'paid'), 0) AS total_collected
    FROM appointments a
    JOIN doctors doc ON a.doctor_id = doc.doctor_id
    JOIN users u ON doc.doctor_id = u.user_id
    JOIN departments d ON doc.dept_id = d.dept_id
    LEFT JOIN invoices i ON a.appointment_id = i.appointment_id
    WHERE a.status = 'completed'
    GROUP BY 1, 2, 3, 4
)
SELECT
    *,
    RANK() OVER (
        PARTITION BY revenue_month
        ORDER BY total_billed DESC
    ) AS monthly_revenue_rank
FROM monthly_stats;

-- 4B. Department Performance & No-Show Rates
CREATE OR REPLACE VIEW vw_department_analytics AS
SELECT
    d.dept_id,
    d.name AS department_name,
    COUNT(a.appointment_id) AS total_appointments,
    COUNT(a.appointment_id) FILTER (WHERE a.status = 'completed') AS completed_count,
    COUNT(a.appointment_id) FILTER (WHERE a.status = 'no_show') AS no_show_count,
    ROUND(
        100.0 * COUNT(a.appointment_id) FILTER (WHERE a.status = 'no_show')
        / NULLIF(COUNT(a.appointment_id), 0),
        2
    ) AS no_show_rate_pct,
    COALESCE(SUM(i.amount) FILTER (WHERE i.status = 'paid'), 0) AS collected_revenue
FROM departments d
LEFT JOIN doctors doc ON d.dept_id = doc.dept_id
LEFT JOIN appointments a ON doc.doctor_id = a.doctor_id
LEFT JOIN invoices i ON a.appointment_id = i.appointment_id
GROUP BY d.dept_id, d.name;

-- 4C. Peak Booking Hours (Clinic Local Time)
CREATE OR REPLACE VIEW vw_peak_booking_hours AS
SELECT
    EXTRACT(HOUR FROM (start_time AT TIME ZONE 'Asia/Karachi'))::INT AS booking_hour,
    COUNT(*) AS total_bookings,
    COUNT(*) FILTER (WHERE status = 'completed') AS completed_bookings
FROM appointments
GROUP BY 1
ORDER BY 1;
