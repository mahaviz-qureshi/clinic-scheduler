# Clinic & Appointment Scheduling System

Full-stack, database-first clinic scheduling and billing platform built for **PAF-IAST Database Systems**. Core business invariants—overlap prevention, slot generation, automated invoicing, analytics, and role-based access control—live directly inside **Neon PostgreSQL 18.7** rather than application memory.

- **Repository:** https://github.com/mahaviz-qureshi/clinic-scheduler
- **Live Demo:** [https://digihealthsystemi.vercel.app](https://digihealthsystemi.vercel.app) (Vercel Services - FastAPI + Vite)

## Tech Stack
- **Database:** Neon PostgreSQL **18.7** (`btree_gist` exclusion constraint, PL/pgSQL procedures & triggers, views, window functions, RBAC) — *Note: Neon provisioned 18.7, backward-compatible with the PostgreSQL 16 scripts proposed earlier.*
- **Backend:** Python 3.12, FastAPI, Uvicorn, Pydantic, `psycopg2-binary`
- **Frontend:** React 18, Vite 6, Tailwind CSS 3, Lucide Icons
- **Deployment:** Vercel Services (`app` FastAPI + `frontend` Vite on one shared domain)
- **Testing:** `pytest` (concurrency, trigger, and RBAC verification)

## Seeded Dataset Scale (21,506 Total Rows)
| Table | Rows |
| :--- | ---: |
| `users` | 523 |
| `departments` | 6 |
| `doctors` | 20 |
| `patients` | 500 |
| `doctor_schedules` | 110 |
| `appointments` | 5,200 |
| `medical_records` | 3,795 |
| `prescriptions` | 7,557 |
| `invoices` | 3,795 |

## Query Performance (`EXPLAIN ANALYZE`)
| Query | Before (ms) | After (ms) | Speedup | After Plan |
| :--- | ---: | ---: | ---: | :--- |
| Q1: Doctor 45-Day Schedule Lookup | 0.401 | 0.134 | 2.99x | Bitmap Heap Scan + `idx_appointments_doctor_start` |
| Q2: Patient Completed Visit History | 0.364 | 0.083 | 4.39x | Bitmap Heap Scan + `idx_appointments_patient_status` |
| Q3: Unpaid Invoices Queue (Top 50) | 1.429 | 1.307 | 1.09x | Bitmap Heap Scan + `idx_invoices_status` (join on `appointments` Seq Scan) |

*Optimization note:* A partial index (`CREATE INDEX idx_invoices_unpaid_issued ON invoices (issued_at DESC) WHERE status = 'unpaid';`) targets Q3 further for large queues.

## Key Database Features
- **Zero Double-Booking:** `btree_gist` `EXCLUDE` constraint raises PostgreSQL `23P01` (`409 Conflict` in FastAPI) when overlapping scheduled slots target the same doctor.
- **Dynamic Slot Discovery:** `get_available_slots(doctor_id, date, minutes, tz)` generates open 30-minute windows in `Asia/Karachi` (PKT).
- **Automated Billing:** Transitioning an appointment to `completed` fires `trg_auto_invoice`, inserting an `unpaid` invoice matching the department's `consultation_fee`.
- **Analytics Views:** `vw_department_analytics`, `vw_peak_booking_hours`, and `vw_doctor_monthly_revenue` (`RANK() OVER (...)`).
- **Least-Privilege RBAC:** Verified via `SET LOCAL ROLE`: `clinic_receptionist` is denied `SELECT` on `medical_records` (`42501`), while `clinic_doctor` is permitted.

## Local Setup (Windows PowerShell)
```powershell
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
# Add DATABASE_URL=postgresql://...sslmode=require to .env
.\venv\Scripts\python.exe -m uvicorn backend.main:app --reload --port 8000
```
In a second terminal:
```powershell
cd frontend
npm install
npm run dev
```
Run automated database tests:
```powershell
.\venv\Scripts\python.exe -m pytest -v
```
