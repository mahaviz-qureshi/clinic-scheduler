import React, { useState } from "react";
import {
  Printer,
  X,
  CheckCircle2,
  Receipt,
  FileText,
  ScrollText,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";
import {
  apiFetch,
  formatDateTimePKT,
  formatPKR,
  formatPlainDate,
  PAYMENT_METHODS,
} from "../api";

function makeVerificationCode(slip) {
  const seed = `${slip.appointment_id}-${slip.record_id || 0}-${slip.token_display || ""}`;
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return `V2-${String(slip.appointment_id).padStart(4, "0")}-${h.toString(16).toUpperCase().slice(0, 4)}`;
}

export default function PrintSlipModal({
  slip,
  onClose,
  onUpdated,
  allowMarkPrinted = false,
  allowPayment = false,
}) {
  const [currentSlip, setCurrentSlip] = useState(slip);
  const isPrescription = Boolean(currentSlip?.record_id);
  const [printFormat, setPrintFormat] = useState(isPrescription ? "a4" : "thermal");
  const [showPayBox, setShowPayBox] = useState(false);
  const [payAmount, setPayAmount] = useState(String(slip?.balance_due || ""));
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!currentSlip) return null;

  const clinic = currentSlip.clinic || {
    clinic_name: "DigiHealth",
    tagline: "Outpatient Consultation & Digital Prescription Center",
    address: "",
    phone: "",
    email: "",
    currency: "PKR",
    receipt_footer: "Please bring this slip on your follow-up visit.",
  };

  const currency = clinic.currency || "PKR";
  const alreadyPrintedOnce = Number(currentSlip.print_count || 0) >= 1;
  const hasVitals =
    currentSlip.bp_systolic ||
    currentSlip.bp_diastolic ||
    currentSlip.temperature_f ||
    currentSlip.pulse_bpm ||
    currentSlip.spo2_pct ||
    currentSlip.weight_kg;

  const reloadSlip = async () => {
    const fresh = await apiFetch(`/api/v2/workflow/appointments/${currentSlip.appointment_id}/slip`);
    setCurrentSlip(fresh);
    setPayAmount(String(fresh.balance_due || ""));
    onUpdated?.(fresh);
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!currentSlip.invoice_id) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${currentSlip.invoice_id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(payAmount),
          method: payMethod,
          reference_no: payRef.trim(),
        }),
      });
      await reloadSlip();
      setPayRef("");
      setShowPayBox(false);
      setFeedback({ type: "success", text: "Payment recorded successfully." });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleMarkPrintedOnly = async () => {
    if (!currentSlip.record_id) return;
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await apiFetch(`/api/v2/workflow/records/${currentSlip.record_id}/mark-printed`, {
        method: "PATCH",
      });
      setCurrentSlip(updated);
      onUpdated?.(updated);
      setFeedback({
        type: "success",
        text: `Marked handed over (print count: ${updated.print_count}).`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handlePrint = async () => {
    window.print();
    if (allowMarkPrinted && isPrescription && printFormat === "a4") {
      try {
        const updated = await apiFetch(
          `/api/v2/workflow/records/${currentSlip.record_id}/mark-printed`,
          { method: "PATCH" }
        );
        setCurrentSlip(updated);
        onUpdated?.(updated);
      } catch (err) {
        setFeedback({ type: "error", text: err.message });
      }
    }
  };

  const canPay =
    allowPayment &&
    currentSlip.invoice_id &&
    currentSlip.invoice_status !== "void" &&
    Number(currentSlip.balance_due || 0) > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#cfe0d8]/60 backdrop-blur-sm p-4 sm:items-center">
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Toolbar (hidden when printing) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#cfe0d8] bg-[#f2f6f4]/70 px-5 py-3">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#cfe0d8] bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPrintFormat("a4")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  printFormat === "a4"
                    ? "bg-[#2f564b] text-white"
                    : "text-slate-600 hover:bg-[#e4ede8]/70"
                }`}
              >
                <FileText className="h-3.5 w-3.5" /> A4 / A5 Rx
              </button>
              <button
                type="button"
                onClick={() => setPrintFormat("thermal")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  printFormat === "thermal"
                    ? "bg-[#2f564b] text-white"
                    : "text-slate-600 hover:bg-[#e4ede8]/70"
                }`}
              >
                <ScrollText className="h-3.5 w-3.5" /> 80mm Thermal
              </button>
            </div>
            {isPrescription && alreadyPrintedOnce && (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                Printed {currentSlip.print_count}x
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canPay && (
              <button
                type="button"
                onClick={() => setShowPayBox((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-600 hover:text-white"
              >
                <Receipt className="h-3.5 w-3.5" />
                Collect {formatPKR(currentSlip.balance_due, currency)}
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#3d6b5e] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2f564b]"
            >
              <Printer className="h-3.5 w-3.5" />
              {allowMarkPrinted && isPrescription && printFormat === "a4"
                ? alreadyPrintedOnce
                  ? "Reprint Duplicate"
                  : "Print & Hand Over"
                : "Print"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#cfe0d8] bg-white p-1.5 text-slate-500 hover:bg-[#e4ede8]/70"
              aria-label="Close print preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Payment Form */}
        {showPayBox && canPay && (
          <form
            onSubmit={handleRecordPayment}
            className="no-print grid grid-cols-1 gap-2 border-b border-emerald-200 bg-emerald-50/70 px-5 py-3 sm:grid-cols-12"
          >
            <input
              required
              type="number"
              min="1"
              step="0.01"
              max={currentSlip.balance_due}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              placeholder="Amount"
              className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
            />
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Ref # (optional for card/wallet)"
              className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 sm:col-span-2"
            >
              Save Pay
            </button>
          </form>
        )}

        {feedback && (
          <div
            className={`no-print flex items-center gap-2 border-b px-5 py-2 text-xs ${
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Printable Document */}
        <div className="max-h-[75vh] overflow-y-auto bg-[#f2f6f4]/60 p-4 sm:p-6">
          <div
            id="printable-slip"
            className={`relative mx-auto overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 shadow-sm ${
              printFormat === "thermal" ? "slip-thermal max-w-[300px] p-4 font-mono text-xs" : "slip-a4 p-7"
            }`}
          >
            {/* Duplicate watermark on reprints */}
            {isPrescription && printFormat === "a4" && alreadyPrintedOnce && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="-rotate-12 select-none border-4 border-slate-300/60 px-6 py-2 text-4xl font-black tracking-[0.25em] text-slate-300/50">
                  DUPLICATE COPY
                </div>
              </div>
            )}

            {printFormat === "thermal" ? (
              <div className="relative space-y-2.5 text-center">
                <div>
                  <div className="text-sm font-bold uppercase">{clinic.clinic_name}</div>
                  {clinic.address && <div className="text-[10px] text-slate-600">{clinic.address}</div>}
                  {clinic.phone && <div className="text-[10px] text-slate-600">{clinic.phone}</div>}
                </div>

                <div className="border-y border-dashed border-slate-400 py-2">
                  <div className="text-[10px] uppercase text-slate-500">Queue Token</div>
                  <div className="text-2xl font-black tracking-wider">{currentSlip.token_display}</div>
                  <div className="text-[10px] uppercase text-slate-600">
                    {String(currentSlip.visit_type || "scheduled").replace("_", " ")} • Appt #{currentSlip.appointment_id}
                  </div>
                </div>

                <div className="space-y-1 text-left text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Patient:</span>
                    <span className="font-bold text-right">{currentSlip.patient_name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Doctor:</span>
                    <span className="text-right">{currentSlip.doctor_name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Dept:</span>
                    <span className="text-right">{currentSlip.department_name}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Time:</span>
                    <span className="text-right">{formatDateTimePKT(currentSlip.start_time)}</span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-dashed border-slate-300 pt-1">
                    <span className="text-slate-500">Fee{currentSlip.invoice_id ? ` (Inv #${currentSlip.invoice_id})` : ""}:</span>
                    <span className="font-bold">{formatPKR(currentSlip.invoice_amount ?? currentSlip.consultation_fee, currency)}</span>
                  </div>
                  {currentSlip.payments?.length > 0 && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Method:</span>
                      <span className="text-right capitalize">{[...new Set(currentSlip.payments.map((x) => String(x.method || "").replace("_", " ")))].filter(Boolean).join(", ")}</span>
                    </div>
                  )}
                  {currentSlip.invoice_status && (
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Status:</span>
                      <span className="font-bold uppercase">
                        {currentSlip.invoice_status === "paid" && Number(currentSlip.invoice_amount ?? 0) === 0 ? "FREE / WAIVED" : currentSlip.invoice_status}
                        {Number(currentSlip.balance_due || 0) > 0 ? ` (Due ${formatPKR(currentSlip.balance_due, currency)})` : ""}
                      </span>
                    </div>
                  )}
                </div>

                <div className="border-t border-dashed border-slate-400 pt-2 text-[10px] text-slate-600">
                  <div>Code: {makeVerificationCode(currentSlip)}</div>
                  <div className="mt-1">{clinic.receipt_footer}</div>
                </div>
              </div>
            ) : (
              <div className="relative space-y-5">
                {/* Clinic Letterhead */}
                <div className="flex items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
                  <div>
                    <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
                      {clinic.clinic_name}
                    </h2>
                    {clinic.tagline && (
                      <p className="text-xs font-medium text-[#2f564b]">{clinic.tagline}</p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">
                      {[clinic.address, clinic.phone, clinic.email].filter(Boolean).join(" • ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                      {isPrescription ? "Digital Prescription" : "Appointment Slip"}
                    </div>
                    <div className="mt-0.5 rounded bg-slate-900 px-2.5 py-1 font-mono text-base font-black text-white">
                      {currentSlip.token_display}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-slate-500">
                      Appt #{currentSlip.appointment_id} • {String(currentSlip.visit_type || "scheduled").replace("_", " ").toUpperCase()}
                    </div>
                  </div>
                </div>

                {/* Patient & Doctor Grid */}
                <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-300 bg-slate-50/70 p-3.5 text-xs">
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Patient Details
                    </div>
                    <div className="text-sm font-bold text-slate-900">{currentSlip.patient_name}</div>
                    <div className="text-slate-700">
                      ID #{currentSlip.patient_id}
                      {currentSlip.patient_age != null ? ` • ${currentSlip.patient_age} yrs` : ""}
                      {currentSlip.patient_gender ? ` • ${currentSlip.patient_gender}` : ""}
                      {currentSlip.patient_blood_group ? ` • ${currentSlip.patient_blood_group}` : ""}
                    </div>
                    <div className="text-slate-600">Phone: {currentSlip.patient_phone || "—"}</div>
                  </div>
                  <div className="space-y-1 text-right">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Attending Physician
                    </div>
                    <div className="text-sm font-bold text-slate-900">{currentSlip.doctor_name}</div>
                    {currentSlip.doctor_qualification && (
                      <div className="text-slate-700">{currentSlip.doctor_qualification}</div>
                    )}
                    <div className="text-slate-600">{currentSlip.department_name}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      License: {currentSlip.doctor_license}
                    </div>
                  </div>
                </div>

                {/* Allergy alert + Vitals */}
                {(currentSlip.patient_allergies || hasVitals) && (
                  <div className="flex flex-wrap gap-3 text-[11px]">
                    {currentSlip.patient_allergies && (
                      <div className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 font-semibold text-red-800">
                        Allergies: {currentSlip.patient_allergies}
                      </div>
                    )}
                    {hasVitals && (
                      <div className="flex flex-wrap gap-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-slate-700">
                        {(currentSlip.bp_systolic || currentSlip.bp_diastolic) && (
                          <span>
                            <strong>BP:</strong> {currentSlip.bp_systolic || "—"}/{currentSlip.bp_diastolic || "—"} mmHg
                          </span>
                        )}
                        {currentSlip.temperature_f && (
                          <span>
                            <strong>Temp:</strong> {currentSlip.temperature_f} °F
                          </span>
                        )}
                        {currentSlip.pulse_bpm && (
                          <span>
                            <strong>Pulse:</strong> {currentSlip.pulse_bpm} bpm
                          </span>
                        )}
                        {currentSlip.spo2_pct && (
                          <span>
                            <strong>SpO₂:</strong> {currentSlip.spo2_pct}%
                          </span>
                        )}
                        {currentSlip.weight_kg && (
                          <span>
                            <strong>Weight:</strong> {currentSlip.weight_kg} kg
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Visit timestamp & clinical body */}
                {!isPrescription ? (
                  <div className="space-y-3 rounded-lg border border-dashed border-slate-300 p-5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-500">Scheduled Time (PKT): </span>
                      <span className="text-sm font-bold text-slate-900">
                        {formatDateTimePKT(currentSlip.start_time)}
                      </span>
                    </div>
                    <p className="text-slate-700">
                      Please arrive <strong>10 minutes prior</strong> and present Token{" "}
                      <strong>{currentSlip.token_display}</strong> at reception for vitals and check-in.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {currentSlip.chief_complaint && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Chief Complaint
                          </div>
                          <div className="text-xs text-slate-800">{currentSlip.chief_complaint}</div>
                        </div>
                      )}
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Diagnosis
                        </div>
                        <div className="text-sm font-bold text-slate-900">{currentSlip.diagnosis}</div>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 text-sm font-extrabold text-slate-900">
                        ℞ Prescribed Medications
                      </div>
                      {currentSlip.prescriptions?.length > 0 ? (
                        <table className="w-full border-collapse border border-slate-300 text-xs">
                          <thead className="bg-slate-100">
                            <tr>
                              <th className="border border-slate-300 px-2.5 py-1.5 text-left w-8">#</th>
                              <th className="border border-slate-300 px-2.5 py-1.5 text-left">Medicine</th>
                              <th className="border border-slate-300 px-2.5 py-1.5 text-left">Dosage / Instructions</th>
                              <th className="border border-slate-300 px-2.5 py-1.5 text-left w-24">Duration</th>
                            </tr>
                          </thead>
                          <tbody>
                            {currentSlip.prescriptions.map((rx, idx) => (
                              <tr key={rx.prescription_id || idx}>
                                <td className="border border-slate-300 px-2.5 py-1.5">{idx + 1}</td>
                                <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">
                                  {rx.medicine_name}
                                </td>
                                <td className="border border-slate-300 px-2.5 py-1.5">{rx.dosage}</td>
                                <td className="border border-slate-300 px-2.5 py-1.5">
                                  {rx.duration_days} {rx.duration_days === 1 ? "day" : "days"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        <p className="text-xs italic text-slate-500">No medications prescribed.</p>
                      )}
                    </div>

                    {currentSlip.lab_tests && (
                      <div className="rounded-lg border border-slate-300 p-3">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Advised Lab / Diagnostic Tests
                        </div>
                        <div className="mt-1 whitespace-pre-line text-xs font-medium text-slate-800">
                          {currentSlip.lab_tests}
                        </div>
                      </div>
                    )}

                    {currentSlip.revisit_days && (
                      <div className="rounded-lg border-2 border-slate-900 bg-slate-50 px-3.5 py-2.5 text-xs">
                        <span className="font-bold uppercase">Follow-Up / Revisit: </span>
                        Please return after <strong>{currentSlip.revisit_days} days</strong> (around{" "}
                        <strong>{formatPlainDate(currentSlip.revisit_date)}</strong>) with reports.
                      </div>
                    )}
                  </div>
                )}

                {/* Billing Summary */}
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-bold uppercase tracking-wider text-slate-500">
                      Billing Summary {currentSlip.invoice_id ? `(Invoice #${currentSlip.invoice_id})` : ""}
                    </span>
                    {currentSlip.invoice_status && (
                      <span className="rounded border border-slate-400 bg-white px-2 py-0.5 text-[10px] font-bold uppercase">
                        {currentSlip.invoice_status}
                      </span>
                    )}
                  </div>
                  {currentSlip.invoice_items?.length > 0 && (
                    <div className="mb-2 space-y-0.5 border-b border-slate-200 pb-2 text-[11px]">
                      {currentSlip.invoice_items.map((item) => (
                        <div key={item.item_id} className="flex justify-between gap-2">
                          <span className="text-slate-700">
                            {item.description} {item.quantity > 1 ? `× ${item.quantity}` : ""}
                          </span>
                          <span className="tabular-nums font-medium">
                            {formatPKR(item.line_total, currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap justify-between gap-2 font-semibold">
                    <span>
                      Total: {formatPKR(currentSlip.invoice_amount ?? currentSlip.consultation_fee, currency)}
                    </span>
                    <span className="text-emerald-700">
                      Paid: {formatPKR(currentSlip.paid_total || 0, currency)}
                    </span>
                    <span className={Number(currentSlip.balance_due || 0) > 0 ? "text-amber-700" : "text-slate-600"}>
                      Balance: {formatPKR(currentSlip.balance_due || 0, currency)}
                    </span>
                  </div>
                </div>

                {/* Signatures & Offline Verification Code */}
                <div className="grid grid-cols-3 items-end gap-4 pt-6 text-[11px] text-slate-600">
                  <div className="border-t border-slate-400 pt-1.5">
                    {currentSlip.doctor_name}
                    <div className="text-[10px] text-slate-400">Physician Signature</div>
                  </div>
                  <div className="flex flex-col items-center justify-center rounded border border-dashed border-slate-300 px-2 py-1.5 text-center">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#2f564b]" />
                    <span className="font-mono text-[10px] font-bold text-slate-800">
                      {makeVerificationCode(currentSlip)}
                    </span>
                    <span className="text-[9px] text-slate-400">Verify Code</span>
                  </div>
                  <div className="border-t border-slate-400 pt-1.5 text-right">
                    Reception Desk
                    <div className="text-[10px] text-slate-400">Handover / Stamp</div>
                  </div>
                </div>

                {clinic.receipt_footer && (
                  <p className="border-t border-slate-200 pt-2 text-center text-[10px] text-slate-500">
                    {clinic.receipt_footer}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom handover action (screen only) */}
        {allowMarkPrinted && isPrescription && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-[#cfe0d8] bg-[#f2f6f4]/40 px-5 py-3 text-xs text-slate-500">
            <span>
              {currentSlip.prescription_printed_at
                ? `First printed: ${formatDateTimePKT(currentSlip.prescription_printed_at)} • Total prints: ${currentSlip.print_count}`
                : "Not handed over yet"}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleMarkPrintedOnly}
              className="inline-flex items-center gap-1 font-semibold text-[#2f564b] hover:underline disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {alreadyPrintedOnce ? "Log Reprint" : "Mark Handed Over (no print)"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}