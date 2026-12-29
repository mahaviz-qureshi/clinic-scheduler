import React, { useEffect, useState } from "react";
import { Plus, Trash2, CheckCircle2, AlertTriangle, FileText, Receipt } from "lucide-react";
import { apiFetch, formatDateTimePKT, formatPKR } from "../api";

export default function DoctorBilling({ onDataChanged }) {
  const [subTab, setSubTab] = useState("clinical");
  const [appointments, setAppointments] = useState([]);
  const [records, setRecords] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [invoiceFilter, setInvoiceFilter] = useState("unpaid");

  const [selectedApptId, setSelectedApptId] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [notes, setNotes] = useState("");
  const [prescriptions, setPrescriptions] = useState([
    { medicine_name: "Paracetamol 500mg", dosage: "1 tablet every 8 hours", duration_days: 5 },
  ]);
  const [banner, setBanner] = useState(null);

  const loadClinicalData = async () => {
    try {
      const [appts, recs] = await Promise.all([
        apiFetch("/api/appointments?status=scheduled&limit=50"),
        apiFetch("/api/medical-records?limit=20"),
      ]);
      setAppointments(appts);
      setRecords(recs);
      if (!selectedApptId && appts.length) {
        setSelectedApptId(String(appts[0].appointment_id));
      }
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadInvoices = async (filterVal = invoiceFilter) => {
    const query = filterVal ? `?status=${filterVal}&limit=50` : "?limit=50";
    try {
      const data = await apiFetch(`/api/invoices${query}`);
      setInvoices(data);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  useEffect(() => {
    loadClinicalData();
  }, []);

  useEffect(() => {
    if (subTab === "invoices") loadInvoices(invoiceFilter);
  }, [subTab, invoiceFilter]);

  const updateRxRow = (idx, key, val) => {
    setPrescriptions((rows) =>
      rows.map((r, i) => (i === idx ? { ...r, [key]: val } : r))
    );
  };

  const handleSaveRecord = async (e) => {
    e.preventDefault();
    if (!selectedApptId) return;
    setBanner(null);

    const validRx = prescriptions
      .filter((r) => r.medicine_name.trim() && r.dosage.trim())
      .map((r) => ({
        medicine_name: r.medicine_name.trim(),
        dosage: r.dosage.trim(),
        duration_days: Number(r.duration_days) || 1,
      }));

    try {
      const res = await apiFetch(`/api/appointments/${selectedApptId}/record`, {
        method: "POST",
        body: JSON.stringify({
          diagnosis: diagnosis.trim(),
          notes: notes.trim(),
          prescriptions: validRx,
        }),
      });
      setBanner({
        type: "success",
        text: `Saved record #${res.record_id} (${res.prescriptions_saved} prescriptions). Auto-invoice #${res.invoice?.invoice_id} generated for ${formatPKR(res.invoice?.amount)} (${res.invoice?.status}).`,
      });
      setDiagnosis("");
      setNotes("");
      setSelectedApptId("");
      await Promise.all([loadClinicalData(), loadInvoices(invoiceFilter)]);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleMarkPaid = async (invoiceId) => {
    setBanner(null);
    try {
      const res = await apiFetch(`/api/invoices/${invoiceId}/pay`, { method: "PATCH" });
      setBanner({
        type: "success",
        text: `Invoice #${res.invoice_id} marked paid (${formatPKR(res.amount)}).`,
      });
      await loadInvoices(invoiceFilter);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-sm">
        <button
          onClick={() => setSubTab("clinical")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium ${
            subTab === "clinical" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <FileText className="h-4 w-4" /> Clinical Workspace
        </button>
        <button
          onClick={() => setSubTab("invoices")}
          className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-sm font-medium ${
            subTab === "invoices" ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <Receipt className="h-4 w-4" /> Automated Invoices
        </button>
      </div>

      {banner && (
        <div
          className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${
            banner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {banner.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {subTab === "clinical" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSaveRecord}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="mb-1 text-lg font-semibold text-slate-900">Complete Visit & Prescribe</h2>
            <p className="mb-4 text-xs text-slate-500">
              Submitting updates status to <code>completed</code>, fires{" "}
              <code>trg_auto_invoice</code>, and saves prescriptions atomically.
            </p>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Scheduled Appointment
                </label>
                <select
                  required
                  value={selectedApptId}
                  onChange={(e) => setSelectedApptId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select scheduled appointment…</option>
                  {appointments.map((a) => (
                    <option key={a.appointment_id} value={a.appointment_id}>
                      #{a.appointment_id} — {a.patient_name} with {a.doctor_name} (
                      {formatDateTimePKT(a.start_time)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Diagnosis</label>
                <input
                  required
                  placeholder="e.g., Acute Viral Upper Respiratory Infection"
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Consultation Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Vitals, follow-up advice..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600">Prescriptions</label>
                  <button
                    type="button"
                    onClick={() =>
                      setPrescriptions((rows) => [
                        ...rows,
                        { medicine_name: "", dosage: "", duration_days: 7 },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Medication
                  </button>
                </div>

                <div className="space-y-2">
                  {prescriptions.map((rx, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        placeholder="Medicine"
                        value={rx.medicine_name}
                        onChange={(e) => updateRxRow(idx, "medicine_name", e.target.value)}
                        className="col-span-5 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        placeholder="Dosage"
                        value={rx.dosage}
                        onChange={(e) => updateRxRow(idx, "dosage", e.target.value)}
                        className="col-span-4 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={rx.duration_days}
                        onChange={(e) => updateRxRow(idx, "duration_days", e.target.value)}
                        className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPrescriptions((rows) => rows.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 flex items-center justify-center rounded-md border border-slate-200 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                className="w-full rounded-lg bg-teal-600 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Save Record & Trigger Invoice
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h3 className="mb-3 text-base font-semibold text-slate-900">Recent Medical Records</h3>
            <div className="max-h-[460px] space-y-3 overflow-y-auto pr-1">
              {records.map((r) => (
                <div key={r.record_id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{r.diagnosis}</div>
                      <div className="text-xs text-slate-500">
                        {r.patient_name} • {r.doctor_name} ({r.department_name})
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      Appt #{r.appointment_id}
                    </span>
                  </div>
                  {r.notes && <p className="mt-1.5 text-xs text-slate-600">{r.notes}</p>}
                  {r.prescriptions?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {r.prescriptions.map((rx) => (
                        <span
                          key={rx.prescription_id}
                          className="rounded border border-teal-200 bg-white px-2 py-0.5 text-[11px] text-teal-800"
                        >
                          {rx.medicine_name} • {rx.dosage} ({rx.duration_days}d)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-base font-semibold text-slate-900">Invoices Queue</h3>
            <div className="flex gap-1.5">
              {["unpaid", "paid", "void", ""].map((st) => (
                <button
                  key={st || "all"}
                  onClick={() => setInvoiceFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                    invoiceFilter === st
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {st || "All"}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Doctor / Dept</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Issued</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.invoice_id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                      #{inv.invoice_id} (Appt #{inv.appointment_id})
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{inv.patient_name}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {inv.doctor_name} • {inv.department_name}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {formatPKR(inv.amount)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${
                          inv.status === "paid"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-amber-200 bg-amber-50 text-amber-700"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">
                      {formatDateTimePKT(inv.issued_at)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {inv.status === "unpaid" ? (
                        <button
                          onClick={() => handleMarkPaid(inv.invoice_id)}
                          className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-700"
                        >
                          Mark Paid
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {inv.paid_at ? "Settled" : "—"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}