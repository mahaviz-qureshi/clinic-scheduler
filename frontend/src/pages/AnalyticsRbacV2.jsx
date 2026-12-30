import React, { useEffect, useState } from "react";
import {
  Users,
  Stethoscope,
  CalendarDays,
  Banknote,
  Clock,
  Award,
  ShieldCheck,
  Lock,
  Unlock,
  RefreshCw,
  AlertTriangle,
  TrendingUp,
} from "lucide-react";
import { apiFetch, formatPKR } from "../api";

export default function AnalyticsRbacV2({ currentUser, branding }) {
  const isAdmin = currentUser?.role === "admin";
  const currency = branding?.currency || "PKR";

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [rbacResult, setRbacResult] = useState(null);
  const [rbacBusy, setRbacBusy] = useState(false);

  const loadAnalytics = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch("/api/v2/analytics/summary");
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, []);

  const runRbacTest = async (role) => {
    setRbacBusy(true);
    setRbacResult(null);
    try {
      const res = await apiFetch(`/api/v2/rbac-demo?role=${encodeURIComponent(role)}`);
      setRbacResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setRbacBusy(false);
    }
  };

  if (loading && !data) {
    return <p className="text-sm text-slate-500">Loading analytics from Neon PostgreSQL…</p>;
  }

  const kpis = data?.kpis || {};
  const depts = data?.department_analytics || [];
  const hours = data?.peak_booking_hours || [];
  const leaders = data?.top_doctors_latest_month || [];
  const payouts = data?.doctor_payouts_latest_month || [];

  const getDeptName = (d) => d.department_name || d.name || "Dept";
  const getDeptRev = (d) => Number(d.collected_revenue ?? d.total_revenue ?? 0);
  const getHourCount = (h) => Number(h.total_bookings ?? h.booking_count ?? h.total_appointments ?? 0);
  const maxDeptRev = Math.max(1, ...depts.map(getDeptRev));
  const maxHourCnt = Math.max(1, ...hours.map(getHourCount));

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        {[
          { label: "Patients", val: Number(kpis.total_patients || 0).toLocaleString(), icon: Users, cls: "text-[#0e7490]" },
          { label: "Doctors", val: Number(kpis.total_doctors || 0).toLocaleString(), icon: Stethoscope, cls: "text-[#0e7490]" },
          { label: "Total Appts", val: Number(kpis.total_appointments || 0).toLocaleString(), icon: CalendarDays, cls: "text-[#4f46e5]" },
          { label: "Scheduled", val: Number(kpis.scheduled_appointments || 0).toLocaleString(), icon: Clock, cls: "text-amber-600" },
          { label: "Collected", val: formatPKR(kpis.total_collected_revenue, currency), icon: Banknote, cls: "text-emerald-700" },
          { label: "Pending", val: formatPKR(kpis.total_pending_revenue, currency), icon: TrendingUp, cls: "text-red-700" },
        ].map((k) => {
          const Icon = k.icon;
          return (
            <div key={k.label} className="rounded-2xl border border-[#c4dcef]/80 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase text-slate-500">{k.label}</span>
                <Icon className={`h-4 w-4 ${k.cls}`} />
              </div>
              <div className="mt-2 text-lg font-extrabold tabular-nums text-slate-900">{k.val}</div>
            </div>
          );
        })}
      </div>

      {/* Department Revenue & Peak Hours */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Department Performance</h3>
            <button onClick={loadAnalytics} className="text-xs font-semibold text-[#0369a1] hover:underline inline-flex items-center gap-1">
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>
          <div className="space-y-3">
            {depts.map((d, i) => {
              const rev = getDeptRev(d);
              const pct = Math.max(4, Math.round((rev / maxDeptRev) * 100));
              return (
                <div key={i} className="space-y-1 text-xs">
                  <div className="flex justify-between font-medium">
                    <span className="text-slate-800">{getDeptName(d)}</span>
                    <span className="tabular-nums text-slate-600">{formatPKR(rev, currency)}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#dbeafe]/70">
                    <div className="h-full rounded-full bg-[#0e7490]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm">
          <h3 className="mb-4 text-sm font-bold text-slate-900">Peak Booking Hours (PKT)</h3>
          <div className="flex h-48 items-end gap-2 pt-4">
            {hours.map((h, i) => {
              const cnt = getHourCount(h);
              const pct = Math.max(8, Math.round((cnt / maxHourCnt) * 100));
              return (
                <div key={i} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-[10px] font-semibold tabular-nums text-slate-500">{cnt}</span>
                  <div className="flex h-36 w-full items-end">
                    <div
                      className="w-full rounded-t-md bg-[#1e40af] transition-all hover:bg-[#0e7490]"
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">{h.booking_hour}:00</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Window Function Leaderboard */}
      <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-[#c4dcef]/80 px-5 py-3.5">
          <Award className="h-4 w-4 text-amber-500" />
          <h3 className="text-sm font-bold text-slate-900">
            Top Doctors — Latest Month (SQL <code>RANK() OVER</code>)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#eef9ff]/60 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Rank</th>
                <th className="px-4 py-2.5">Doctor</th>
                <th className="px-4 py-2.5">Department</th>
                <th className="px-4 py-2.5">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbeafe]">
              {leaders.map((row, idx) => (
                <tr key={idx} className="hover:bg-[#eef9ff]/60">
                  <td className="px-4 py-2 font-mono font-bold text-[#0369a1]">
                    #{row.monthly_revenue_rank ?? idx + 1}
                  </td>
                  <td className="px-4 py-2 font-semibold text-slate-900">{row.doctor_name}</td>
                  <td className="px-4 py-2 text-slate-600">{row.department_name || row.department || "—"}</td>
                  <td className="px-4 py-2 font-bold tabular-nums text-emerald-700">
                    {formatPKR(row.collected_revenue ?? row.total_revenue ?? row.monthly_revenue ?? 0, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin-Only Doctor Payout Split */}
      {isAdmin && payouts.length > 0 && (
        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm">
          <div className="border-b border-[#c4dcef]/80 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">
              Monthly Doctor Payout Split (<code>vw_doctor_payout_monthly</code>)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#eef9ff]/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Doctor</th>
                  <th className="px-4 py-2.5">Paid Visits</th>
                  <th className="px-4 py-2.5">Gross Collected</th>
                  <th className="px-4 py-2.5">Split %</th>
                  <th className="px-4 py-2.5">Doctor Share</th>
                  <th className="px-4 py-2.5">Clinic Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dbeafe]">
                {payouts.map((p) => (
                  <tr key={p.doctor_id} className="hover:bg-[#eef9ff]/60">
                    <td className="px-4 py-2">
                      <div className="font-semibold text-slate-900">{p.doctor_name}</div>
                      <div className="text-[10px] text-slate-500">{p.department_name}</div>
                    </td>
                    <td className="px-4 py-2 tabular-nums">{p.paid_visits}</td>
                    <td className="px-4 py-2 tabular-nums">{formatPKR(p.gross_collected, currency)}</td>
                    <td className="px-4 py-2 tabular-nums">{p.payout_pct}%</td>
                    <td className="px-4 py-2 font-bold tabular-nums text-[#0369a1]">
                      {formatPKR(p.doctor_share, currency)}
                    </td>
                    <td className="px-4 py-2 font-bold tabular-nums text-slate-800">
                      {formatPKR(p.clinic_share, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Live PostgreSQL RBAC Security Lab */}
      <div className="rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ShieldCheck className="h-4 w-4 text-[#0e7490]" />
              Live PostgreSQL Least-Privilege RBAC Lab (<code>SET LOCAL ROLE</code>)
            </h3>
            <p className="text-xs text-slate-500">
              Executes <code>SELECT record_id, diagnosis FROM medical_records LIMIT 3</code> inside Neon under each database role.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              disabled={rbacBusy}
              onClick={() => runRbacTest("clinic_receptionist")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <Lock className="h-3.5 w-3.5" /> Test clinic_receptionist
            </button>
            <button
              disabled={rbacBusy}
              onClick={() => runRbacTest("clinic_doctor")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <Unlock className="h-3.5 w-3.5" /> Test clinic_doctor
            </button>
            <button
              disabled={rbacBusy}
              onClick={() => runRbacTest("clinic_admin")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4dcef] bg-[#dbeafe]/70 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-[#c4dcef]/70"
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Test clinic_admin
            </button>
          </div>
        </div>

        {rbacResult && (
          <div
            className={`rounded-xl border p-4 text-xs ${
              rbacResult.access_granted
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            <div className="font-bold">
              {rbacResult.access_granted
                ? `ACCESS GRANTED — ${rbacResult.role}`
                : `ACCESS DENIED (PostgreSQL ${rbacResult.pgcode || "ERROR"}) — ${rbacResult.role}`}
            </div>
            <p className="mt-1">{rbacResult.message}</p>
            {rbacResult.sample_records?.length > 0 && (
              <div className="mt-2 space-y-1 rounded-lg border border-emerald-200 bg-white p-2.5 font-mono text-[11px]">
                {rbacResult.sample_records.map((r) => (
                  <div key={r.record_id}>
                    record #{r.record_id} (appt #{r.appointment_id}): {r.diagnosis}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}