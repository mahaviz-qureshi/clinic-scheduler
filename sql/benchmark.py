"""
Phase 3: PostgreSQL EXPLAIN ANALYZE Indexing Benchmark
Measures server-side query execution times before and after composite indexes.
Always restores indexes in a finally block.
"""

import os
import statistics
import psycopg2
from dotenv import load_dotenv

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL not found in .env file.")

INDEXES = [
    ("idx_appointments_doctor_start", "CREATE INDEX idx_appointments_doctor_start ON appointments (doctor_id, start_time);"),
    ("idx_appointments_patient_status", "CREATE INDEX idx_appointments_patient_status ON appointments (patient_id, status);"),
    ("idx_invoices_status", "CREATE INDEX idx_invoices_status ON invoices (status);"),
]


def extract_scan_types(plan_node, found=None):
    if found is None:
        found = []
    node_type = plan_node.get("Node Type", "")
    if "Scan" in node_type:
        rel = plan_node.get("Relation Name", "")
        idx = plan_node.get("Index Name", "")
        label = f"{node_type}({idx or rel})"
        if label not in found:
            found.append(label)
    for child in plan_node.get("Plans", []):
        extract_scan_types(child, found)
    return found


def measure_query(cur, sql, params, runs=5):
    times = []
    scans = []
    for _ in range(runs):
        cur.execute(f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {sql}", params)
        plan_json = cur.fetchone()[0][0]
        times.append(plan_json["Execution Time"])
        scans = extract_scan_types(plan_json["Plan"])
    return round(statistics.median(times), 3), ", ".join(scans)


def run_benchmarks():
    conn = psycopg2.connect(DATABASE_URL)
    conn.autocommit = True
    cur = conn.cursor()

    # Pick a real doctor_id and patient_id from seeded data
    cur.execute("SELECT doctor_id FROM doctors ORDER BY doctor_id LIMIT 1;")
    sample_doctor = cur.fetchone()[0]
    cur.execute("SELECT patient_id FROM patients ORDER BY patient_id LIMIT 1;")
    sample_patient = cur.fetchone()[0]

    queries = [
        (
            "Q1: Doctor 45-Day Schedule Lookup",
            """
            SELECT appointment_id, patient_id, start_time, end_time, status
            FROM appointments
            WHERE doctor_id = %s
              AND start_time >= NOW() - INTERVAL '30 days'
              AND start_time <= NOW() + INTERVAL '14 days'
            ORDER BY start_time
            """,
            (sample_doctor,),
        ),
        (
            "Q2: Patient Completed Visit History",
            """
            SELECT appointment_id, doctor_id, start_time, status
            FROM appointments
            WHERE patient_id = %s AND status = 'completed'
            ORDER BY start_time DESC
            """,
            (sample_patient,),
        ),
        (
            "Q3: Unpaid Invoices Queue (Top 50)",
            """
            SELECT i.invoice_id, i.amount, i.issued_at, a.patient_id, a.doctor_id
            FROM invoices i
            JOIN appointments a ON i.appointment_id = a.appointment_id
            WHERE i.status = 'unpaid'
            ORDER BY i.issued_at DESC
            LIMIT 50
            """,
            (),
        ),
    ]

    try:
        print("Dropping target indexes for BEFORE baseline...")
        for name, _ in INDEXES:
            cur.execute(f"DROP INDEX IF EXISTS {name};")
        cur.execute("ANALYZE appointments; ANALYZE invoices;")

        before_results = {}
        for title, sql, params in queries:
            before_results[title] = measure_query(cur, sql, params)

    finally:
        print("Recreating target indexes for AFTER benchmark...")
        for name, ddl in INDEXES:
            cur.execute(f"DROP INDEX IF EXISTS {name};")
            cur.execute(ddl)
        cur.execute("ANALYZE appointments; ANALYZE invoices;")

    after_results = {}
    for title, sql, params in queries:
        after_results[title] = measure_query(cur, sql, params)

    print("\n" + "=" * 95)
    print(f"{'Query':<38} | {'Before (ms)':>11} | {'After (ms)':>10} | {'Speedup':>8} | {'After Plan'}")
    print("-" * 95)
    for title, _, _ in queries:
        b_ms, b_scan = before_results[title]
        a_ms, a_scan = after_results[title]
        speedup = f"{b_ms / a_ms:.2f}x" if a_ms > 0 else "N/A"
        print(f"{title:<38} | {b_ms:>11.3f} | {a_ms:>10.3f} | {speedup:>8} | {a_scan}")
        print(f"   Before Plan: {b_scan}")
    print("=" * 95)

    cur.close()
    conn.close()


if __name__ == "__main__":
    run_benchmarks()
