import React, { useEffect, useState } from "react";
import { Printer, RefreshCw, Search, CheckCircle2, AlertTriangle } from "lucide-react";
import { apiFetch, formatDateTimePKT, formatPKR } from "../api";
import PrintSlipModal from "../components/PrintSlipModal";

export default function PrintQueueV2({ currentUser, branding, onDataChanged }) {
  const canCollectPayment = currentUser?.role === "receptionist" || currentUser?.role === "admin";
  const canMarkPrinted = canCollectPayment;
  const currency = branding?.currency || "PKR";

  const [rows, setRows] = useState([]);
  const [onlyUnprinted, setOnlyUnprinted] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeSlip, setActiveSlip] = useState(null);

  const loadQueue = async (unprinted = onlyUnprinted, query = search) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        only_unprinted: String(unprinted),
        search: query.trim(),
        limit: "80",
      });
      const data = await apiFetch(`/api/v2/workflow/print-queue?${qs.toString()}`);
      setRows(data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue(onlyUnprinted, search);
  }, [onlyUnprinted]);

  const openFullSlip = async (apptId) => {
    try {
      const slip = await apiFetch(`/api/v2/workflow/appointments/${apptId}/slip`);
      setActiveSlip(slip);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c4dcef]/80 bg-white p-4 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">Prescription Print & Handover Queue</h2>
          <p className="text-xs text-slate-500">
            Collect pending dues, print A4/A5 prescription (or 80mm thermal receipt), and track duplicate reprints.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadQueue(onlyUnprinted, search);
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              placeholder="Patient, doctor, or Token"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-lg border border-[#c4dcef] py-1.5 pl-8 pr-3 text-xs"
            />
          </form>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#c4dcef]/80 bg-[#eef9ff]/60 px-3 py-1.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={onlyUnprinted}
              onChange={(e) => setOnlyUnprinted(e.target.checked)}
            />
            Pending handover only
          </label>

          <button
            onClick={() => loadQueue()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#c4dcef] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#eef9ff]/60"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#eef9ff]/60 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Token</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Doctor / Dept</th>
                <th className="px-4 py-2.5">Prescription Summary</th>
                <th className="px-4 py-2.5">Fee Status</th>
                <th className="px-4 py-2.5">Handover</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbeafe]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Loading prescriptions…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No prescriptions match this filter.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.record_id} className="hover:bg-[#eef9ff]/60">
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                      {row.token_display}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{row.patient_name}</div>
                      <div className="text-[11px] text-slate-500">{formatDateTimePKT(row.start_time)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{row.doctor_name}</div>
                      <div className="text-[11px] text-slate-500">{row.department_name}</div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      <div>
                        <strong>{row.prescriptions?.length || 0}</strong> med(s)
                        {row.lab_tests ? " • Lab tests" : ""}
                        {row.revisit_days ? ` • Revisit ${row.revisit_days}d` : ""}
                      </div>
                      <div className="max-w-xs truncate text-[11px] text-slate-500">
                        Dx: {row.diagnosis}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      {row.invoice_id ? (
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 font-semibold capitalize tabular-nums ${
                            row.invoice_status === "paid"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : row.invoice_status === "void"
                              ? "border-[#c4dcef]/80 bg-[#dbeafe]/70 text-slate-500"
                              : "border-amber-200 bg-amber-50 text-amber-700"
                          }`}
                        >
                          {formatPKR(row.invoice_amount, currency)} • {row.invoice_status}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {row.prescription_printed_at ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Handed Over ({row.print_count}x)
                        </span>
                      ) : (
                        <span className="rounded-full border border-[#c4dcef] bg-[#eef9ff] px-2 py-0.5 font-semibold text-[#0369a1]">
                          Ready to Print
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => openFullSlip(row.appointment_id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e40af] px-3 py-1.5 font-semibold text-white hover:bg-[#0f172a]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        {row.prescription_printed_at ? "Reprint" : "Print Rx"}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {activeSlip && (
        <PrintSlipModal
          slip={activeSlip}
          allowMarkPrinted={canMarkPrinted}
          allowPayment={canCollectPayment}
          onClose={() => setActiveSlip(null)}
          onUpdated={() => {
            loadQueue();
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
}