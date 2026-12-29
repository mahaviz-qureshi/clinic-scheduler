import React, { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck, BarChart3, Lock } from "lucide-react";
import { apiFetch, formatPKR } from "../api";

export default function AnalyticsRbac() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  const [rbacResult, setRbacResult] = useState(null);
  const [rbacLoading, setRbacLoading] = useState(false);

  useEffect(() => {
    apiFetch("/api/analytics/summary")
      .then(setSummary)
      .catch((err) => setError(err.message));
  }, []);

  const testRbac = async (role) => {
    setRbacLoading(true);
    try {
      const res = await apiFetch(`/api/rbac-demo?role=${role}`);
      setRbacResult(res);
    } catch (err) {
      setRbacResult({ role, access_granted: false, message: err.message });
    } finally {
      setRbacLoading(false);
    }
  };

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }
  if (!summary) {
    return <p className="text-sm text-slate-500">Loading analytics from PostgreSQL views…</p>;
  }

  const { kpis, department_analytics, top_doctors_latest_month, peak_booking_hours } = summary;
  const maxRevenue = Math.max(1, ...department_analytics.map((d) => d.collected_revenue));
  const maxHourCount = Math.max(1, ...peak_booking_hours.map((h) => h.total_bookings));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Total Patients" value={kpis.total_patients.toLocaleString()} sub={`${kpis.total_doctors} active doctors`} />
        <KpiCard label="Total Appointments" value={kpis.total_appointments.toLocaleString()} sub={`${kpis.scheduled_appointments} upcoming scheduled`} />
        <KpiCard label="Collected Revenue" value={formatPKR(kpis.total_collected_revenue)} sub="Paid invoices" accent="text-emerald-700" />
        <KpiCard label="Pending Revenue" value={formatPKR(kpis.total_pending_revenue)} sub="Unpaid invoices" accent="text-amber-700" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-1 flex items-center gap-2 text-base font-semibold text-slate-900">
            <BarChart3 className="h-4 w-4 text-teal-600" /> Department Revenue & No-Show Rate
          </h3>
          <p className="mb-4 text-xs text-slate-500">
            Source: <code>vw_department_analytics</code>
          </p>
          <div className="space-y-3">
            {department_analytics.map((d) => (
              <div key={d.dept_id}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-slate-800">
                    {d.department_name} ({d.completed_count}/{d.total_appointments} visits)
                  </span>
                  <span className="text-slate-600">
                    {formatPKR(d.collected_revenue)} • {d.no_show_rate_pct}% no-show
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-600"
                    style={{ width: `${(d.collected_revenue / maxRevenue) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-1 text-base font-semibold text-slate-900">Peak Booking Hours (PKT)</h3>
          <p className="mb-4 text-xs text-slate-500">
            Source: <code>vw_peak_booking_hours</code>
          </p>
          <div className="flex h-48 items-end gap-2 pt-4">
            {peak_booking_hours.map((h) => (
              <div key={h.booking_hour} className="flex flex-1 flex-col items-center gap-1">
                <span className="text-[10px] font-medium text-slate-500">{h.total_bookings}</span>
                <div
                  className="w-full rounded-t bg-slate-800 transition-all hover:bg-teal-600"
                  style={{ height: `${Math.max(8, (h.total_bookings / maxHourCount) * 130)}px` }}
                  title={`${h.booking_hour}:00 — ${h.total_bookings} total (${h.completed_bookings} completed)`}
                />
                <span className="text-[10px] text-slate-500">
                  {String(h.booking_hour).padStart(2, "0")}:00
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-base font-semibold text-slate-900">
            Top Doctors (Latest Month Revenue Rank)
          </h3>
          <p className="text-xs text-slate-500">
            Source: <code>vw_doctor_monthly_revenue</code> using SQL{" "}
            <code>RANK() OVER (PARTITION BY revenue_month ORDER BY total_billed DESC)</code>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Rank</th>
                <th className="px-4 py-2.5">Doctor</th>
                <th className="px-4 py-2.5">Department</th>
                <th className="px-4 py-2.5">Completed Visits</th>
                <th className="px-4 py-2.5">Total Billed</th>
                <th className="px-4 py-2.5">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {top_doctors_latest_month.map((doc) => (
                <tr key={doc.doctor_id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-900">
                    #{doc.monthly_revenue_rank}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{doc.doctor_name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{doc.department_name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{doc.completed_visits}</td>
                  <td className="px-4 py-2.5 text-slate-900">{formatPKR(doc.total_billed)}</td>
                  <td className="px-4 py-2.5 font-medium text-emerald-700">
                    {formatPKR(doc.total_collected)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Lock className="h-4 w-4 text-teal-600" /> Live PostgreSQL RBAC Security Test
            </h3>
            <p className="text-xs text-slate-500">
              Executes <code>SET LOCAL ROLE</code> and attempts{" "}
              <code>SELECT ... FROM medical_records LIMIT 3</code>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {["clinic_receptionist", "clinic_doctor", "clinic_admin"].map((role) => (
              <button
                key={role}
                disabled={rbacLoading}
                onClick={() => testRbac(role)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono font-medium text-slate-800 hover:bg-slate-900 hover:text-white disabled:opacity-50"
              >
                Test {role}
              </button>
            ))}
          </div>
        </div>

        {rbacResult && (
          <div
            className={`rounded-lg border p-4 text-sm ${
              rbacResult.access_granted
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            <div className="mb-1 flex items-center gap-2 font-semibold">
              {rbacResult.access_granted ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <ShieldAlert className="h-4 w-4" />
              )}
              <span>
                {rbacResult.role}:{" "}
                {rbacResult.access_granted ? "ACCESS GRANTED" : "ACCESS DENIED"}
                {rbacResult.pgcode ? ` (PostgreSQL ${rbacResult.pgcode})` : ""}
              </span>
            </div>
            <p className="text-xs">{rbacResult.message}</p>
            {rbacResult.sample_records?.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs">
                {rbacResult.sample_records.map((rec) => (
                  <li key={rec.record_id} className="font-mono">
                    Record #{rec.record_id} (Appt #{rec.appointment_id}): {rec.diagnosis}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function KpiCard({ label, value, sub, accent = "text-slate-900" }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${accent}`}>{value}</div>
      <div className="mt-0.5 text-xs text-slate-400">{sub}</div>
    </div>
  );
}