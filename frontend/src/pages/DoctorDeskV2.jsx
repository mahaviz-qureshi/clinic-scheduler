import React, { useEffect, useState } from "react";
import {
  UserCheck,
  Plus,
  Trash2,
  FlaskConical,
  CalendarClock,
  CheckCircle2,
  AlertTriangle,
  Printer,
  RefreshCw,
  ShieldCheck,
  History,
  X,
} from "lucide-react";
import { apiFetch, formatDateTimePKT, formatPlainDate, VISIT_TYPE_META } from "../api";
import PrintSlipModal from "../components/PrintSlipModal";

const COMMON_TESTS = [
  "CBC",
  "FBS / RBS",
  "HbA1c",
  "Lipid Profile",
  "Urine R/E",
  "LFTs",
  "RFTs",
  "TSH",
  "Chest X-Ray",
  "ECG",
  "Ultrasound",
];

function previewRevisit(days) {
  const n = Number(days);
  if (!n || n < 1) return null;
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-PK", {
    timeZone: "Asia/Karachi",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function DoctorDeskV2({ currentUser, onDataChanged }) {
  const isDoctor = currentUser?.role === "doctor";
  const [doctors, setDoctors] = useState([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState(
    isDoctor ? String(currentUser.user_id) : ""
  );
  const [queue, setQueue] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [viewMode, setViewMode] = useState("waiting");
  const [loading, setLoading] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [activeAppt, setActiveAppt] = useState(null);
  const [history, setHistory] = useState(null);
  const [showHistory, setShowHistory] = useState(true);
  const [activeMedRow, setActiveMedRow] = useState(null);

  const [allergiesEdit, setAllergiesEdit] = useState("");
  const [chronicEdit, setChronicEdit] = useState("");

  const [chiefComplaint, setChiefComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [labTests, setLabTests] = useState("");
  const [revisitDays, setRevisitDays] = useState("");
  const [notes, setNotes] = useState("");
  const [prescriptions, setPrescriptions] = useState([
    { medicine_name: "", dosage: "", duration_days: 5 },
  ]);

  const [banner, setBanner] = useState(null);
  const [slipData, setSlipData] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch("/api/v2/medicines?limit=200")
      .then((rows) => setMedicines(rows || []))
      .catch(() => {});

    if (isDoctor) {
      setSelectedDoctorId(String(currentUser.user_id));
      return;
    }
    apiFetch("/api/v2/doctors")
      .then((docs) => {
        const list = (docs || []).filter((d) => d.is_active !== false);
        setDoctors(list);
        if (list.length && !selectedDoctorId) setSelectedDoctorId(String(list[0].doctor_id));
      })
      .catch((err) => setBanner({ type: "error", text: err.message }));
  }, [isDoctor, currentUser?.user_id]);

  const loadQueue = async (docId = selectedDoctorId) => {
    if (!docId) return;
    setLoading(true);
    try {
      const rows = await apiFetch(`/api/v2/workflow/doctor/${docId}/queue?limit=80`);
      setQueue(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue(selectedDoctorId);
    setActiveAppt(null);
    setHistory(null);
  }, [selectedDoctorId]);

  const openEditor = async (appt) => {
    setActiveAppt(appt);
    setAllergiesEdit(appt.patient_allergies || "");
    setChronicEdit(appt.patient_chronic_conditions || "");
    setChiefComplaint("");
    setDiagnosis("");
    setLabTests("");
    setRevisitDays("");
    setNotes("");
    setPrescriptions([{ medicine_name: "", dosage: "", duration_days: 5 }]);
    setBanner(null);
    try {
      const hist = await apiFetch(`/api/v2/patients/${appt.patient_id}/history`);
      setHistory(hist);
    } catch {
      setHistory(null);
    }
  };

  const handleConfirmAndStart = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      const updated = await apiFetch(
        `/api/v2/workflow/appointments/${confirmTarget.appointment_id}/start`,
        { method: "PATCH" }
      );
      const merged = { ...confirmTarget, ...updated };
      setConfirmTarget(null);
      await loadQueue();
      await openEditor(merged);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
      setConfirmTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const savePatientAlerts = async () => {
    if (!activeAppt) return;
    try {
      await apiFetch(`/api/v2/patients/${activeAppt.patient_id}`, {
        method: "PATCH",
        body: JSON.stringify({
          allergies: allergiesEdit.trim() || null,
          chronic_conditions: chronicEdit.trim() || null,
        }),
      });
      setActiveAppt((prev) => ({
        ...prev,
        patient_allergies: allergiesEdit.trim(),
        patient_chronic_conditions: chronicEdit.trim(),
      }));
      setBanner({ type: "success", text: "Updated patient allergies & chronic alerts." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const addTestChip = (test) => {
    setLabTests((prev) => {
      const list = prev.split(",").map((s) => s.trim()).filter(Boolean);
      return list.includes(test) ? prev : [...list, test].join(", ");
    });
  };

  const updateRx = (idx, key, val) => {
    setPrescriptions((rows) => rows.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
  };

  const pickMedicine = (idx, med) => {
    setPrescriptions((rows) =>
      rows.map((r, i) =>
        i === idx
          ? {
              medicine_name: `${med.brand_name}`,
              dosage: med.default_dosage || "1-0-1 after meal",
              duration_days: med.default_days || 5,
            }
          : r
      )
    );
    setActiveMedRow(null);
  };

  const handleSubmitConsult = async (e) => {
    e.preventDefault();
    if (!activeAppt) return;
    setBanner(null);

    for (const r of prescriptions) {
      if (Boolean(r.medicine_name.trim()) !== Boolean(r.dosage.trim())) {
        setBanner({
          type: "error",
          text: "Enter both medicine name and dosage for each medication row (or remove the row).",
        });
        return;
      }
    }
    const validRx = prescriptions
      .filter((r) => r.medicine_name.trim() && r.dosage.trim())
      .map((r) => ({
        medicine_name: r.medicine_name.trim(),
        dosage: r.dosage.trim(),
        duration_days: Math.max(1, Number(r.duration_days) || 1),
      }));

    setBusy(true);
    try {
      const slip = await apiFetch(
        `/api/v2/workflow/appointments/${activeAppt.appointment_id}/consult`,
        {
          method: "POST",
          body: JSON.stringify({
            chief_complaint: chiefComplaint.trim(),
            diagnosis: diagnosis.trim(),
            notes: notes.trim(),
            lab_tests: labTests.trim(),
            revisit_days: revisitDays ? Number(revisitDays) : null,
            prescriptions: validRx,
          }),
        }
      );
      setBanner({
        type: "success",
        text: `Consultation saved for ${slip.token_display} (${slip.patient_name}). Sent to Reception Print Queue.`,
      });
      setActiveAppt(null);
      setHistory(null);
      setSlipData(slip);
      await loadQueue();
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const openCompletedSlip = async (apptId) => {
    try {
      const slip = await apiFetch(`/api/v2/workflow/appointments/${apptId}/slip`);
      setSlipData(slip);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const waitingRows = queue.filter((r) => r.status === "scheduled");
  const completedRows = queue.filter((r) => r.status === "completed");
  const rowsToShow = viewMode === "waiting" ? waitingRows : completedRows;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c4dcef]/80 bg-white px-5 py-3.5 shadow-sm">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isDoctor ? `Doctor Consultation Desk — ${currentUser.full_name}` : "Doctor Desk (Admin Preview)"}
          </h2>
          <p className="text-xs text-slate-500">
            Verify patient identity, review allergies/history, prescribe medicines, tests & revisit days.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isDoctor && (
            <select
              value={selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value)}
              className="rounded-lg border border-[#c4dcef] px-3 py-1.5 text-xs"
            >
              {doctors.map((d) => (
                <option key={d.doctor_id} value={d.doctor_id}>
                  {d.full_name} — {d.department_name}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => loadQueue()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#c4dcef] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#eef9ff]/60"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
            banner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {banner.type === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4" /> : <AlertTriangle className="mt-0.5 h-4 w-4" />}
          <span>{banner.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Queue Column */}
        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm lg:col-span-4">
          <div className="border-b border-[#c4dcef]/80 px-4 py-3">
            <div className="inline-flex w-full rounded-lg bg-[#dbeafe]/70 p-0.5 text-xs">
              <button
                onClick={() => setViewMode("waiting")}
                className={`flex-1 rounded-md py-1.5 font-semibold ${
                  viewMode === "waiting" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Waiting ({waitingRows.length})
              </button>
              <button
                onClick={() => setViewMode("completed")}
                className={`flex-1 rounded-md py-1.5 font-semibold ${
                  viewMode === "completed" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Completed ({completedRows.length})
              </button>
            </div>
          </div>

          <div className="max-h-[680px] divide-y divide-[#dbeafe] overflow-y-auto">
            {loading ? (
              <p className="p-4 text-xs text-slate-500">Loading queue…</p>
            ) : rowsToShow.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">No {viewMode} patients.</p>
            ) : (
              rowsToShow.map((appt) => {
                const vt = VISIT_TYPE_META[appt.visit_type] || VISIT_TYPE_META.scheduled;
                const isActive = activeAppt?.appointment_id === appt.appointment_id;
                return (
                  <div
                    key={appt.appointment_id}
                    className={`p-3.5 transition ${isActive ? "bg-[#eef9ff]/90" : "hover:bg-[#eef9ff]/60"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            {appt.token_display}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${vt.cls}`}>
                            {vt.label}
                          </span>
                          {appt.status === "scheduled" && appt.checked_in_at && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              {appt.consultation_started_at ? "In Room" : "Checked In"}
                            </span>
                          )}
                          {appt.invoice_status && (
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${appt.invoice_status === "paid" ? (Number(appt.invoice_amount ?? 0) === 0 ? "bg-[#dbeafe] text-[#1e40af]" : "bg-emerald-50 text-emerald-700") : appt.invoice_status === "void" ? "bg-slate-100 text-slate-500" : "bg-amber-50 text-amber-700"}`}>
                              {appt.invoice_status === "paid" && Number(appt.invoice_amount ?? 0) === 0 ? "Waived" : appt.invoice_status === "unpaid" ? "Due" : appt.invoice_status}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-slate-900">
                          {appt.patient_name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatDateTimePKT(appt.start_time)}
                          {appt.patient_age != null ? ` • ${appt.patient_age}y` : ""}
                          {appt.patient_blood_group ? ` • ${appt.patient_blood_group}` : ""}
                        </div>
                        {appt.bp_systolic && (
                          <div className="mt-0.5 text-[10px] font-medium text-[#0369a1]">
                            BP {appt.bp_systolic}/{appt.bp_diastolic}
                            {appt.temperature_f ? ` • ${appt.temperature_f}°F` : ""}
                            {appt.pulse_bpm ? ` • ${appt.pulse_bpm} bpm` : ""}
                          </div>
                        )}
                        {appt.patient_allergies && (
                          <div className="mt-0.5 text-[10px] font-semibold text-red-700">
                            Allergy: {appt.patient_allergies}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex gap-1.5">
                      {appt.status === "scheduled" ? (
                        appt.consultation_started_at ? (
                          <button
                            onClick={() => openEditor(appt)}
                            className="rounded-lg bg-[#0e7490] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0369a1]"
                          >
                            Continue Consultation
                          </button>
                        ) : (
                          <button
                            onClick={() => setConfirmTarget(appt)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1e40af] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0f172a]"
                          >
                            <UserCheck className="h-3.5 w-3.5" /> Confirm & Start
                          </button>
                        )
                      ) : (
                        <button
                          onClick={() => openCompletedSlip(appt.appointment_id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#dbeafe]/70"
                        >
                          <Printer className="h-3.5 w-3.5" /> View Rx Slip
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Consultation Editor + History */}
        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm lg:col-span-8">
          {!activeAppt ? (
            <div className="flex min-h-[380px] flex-col items-center justify-center text-center text-slate-400">
              <ShieldCheck className="mb-2 h-10 w-10 text-slate-300" />
              <p className="text-sm font-semibold text-slate-600">Select a patient from the queue</p>
              <p className="mt-1 max-w-sm text-xs">
                Click <strong>Confirm & Start</strong> to verify the patient's identity,
                review past visits & allergies, and write the digital prescription.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Patient Header + Alerts */}
              <div className="rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#1e40af] px-2 py-0.5 font-mono text-xs font-bold text-white">
                        {activeAppt.token_display}
                      </span>
                      <h3 className="text-base font-bold text-slate-900">{activeAppt.patient_name}</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      ID #{activeAppt.patient_id}
                      {activeAppt.patient_age != null ? ` • ${activeAppt.patient_age} yrs` : ""}
                      {activeAppt.patient_gender ? ` • ${activeAppt.patient_gender}` : ""}
                      {activeAppt.patient_blood_group ? ` • ${activeAppt.patient_blood_group}` : ""}
                      {activeAppt.patient_phone ? ` • ${activeAppt.patient_phone}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowHistory((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-[#dbeafe]/70"
                  >
                    <History className="h-3.5 w-3.5" /> {showHistory ? "Hide History" : "Show History"}
                  </button>
                </div>

                {/* Editable Allergies & Chronic Conditions */}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <input
                    placeholder="Allergies (e.g., Penicillin)"
                    value={allergiesEdit}
                    onChange={(e) => setAllergiesEdit(e.target.value)}
                    className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                  />
                  <input
                    placeholder="Chronic conditions (e.g., HTN, DM)"
                    value={chronicEdit}
                    onChange={(e) => setChronicEdit(e.target.value)}
                    className="rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                  />
                  <button
                    type="button"
                    onClick={savePatientAlerts}
                    className="rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#dbeafe]/70 sm:col-span-2"
                  >
                    Update Alerts
                  </button>
                </div>
              </div>

              {/* History Panel */}
              {showHistory && history?.visits?.length > 0 && (
                <div className="max-h-40 space-y-2 overflow-y-auto rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/50 p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Previous Visits ({history.visits.length})
                  </div>
                  {history.visits
                    .filter((v) => v.appointment_id !== activeAppt.appointment_id && v.diagnosis)
                    .slice(0, 5)
                    .map((v) => (
                      <div key={v.appointment_id} className="rounded-lg border border-[#c4dcef]/80 bg-white p-2 text-[11px]">
                        <div className="flex justify-between font-semibold text-slate-800">
                          <span>{v.diagnosis}</span>
                          <span className="text-slate-400">{formatDateTimePKT(v.start_time)}</span>
                        </div>
                        {v.prescriptions?.length > 0 && (
                          <div className="mt-0.5 text-slate-600">
                            Rx: {v.prescriptions.map((rx) => `${rx.medicine_name} (${rx.dosage})`).join(", ")}
                          </div>
                        )}
                      </div>
                    ))}
                </div>
              )}

              {/* Consultation Form */}
              <form onSubmit={handleSubmitConsult} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Chief Complaint
                    </label>
                    <input
                      placeholder="e.g., Fever & cough for 3 days"
                      value={chiefComplaint}
                      onChange={(e) => setChiefComplaint(e.target.value)}
                      className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Diagnosis *
                    </label>
                    <input
                      required
                      placeholder="e.g., Acute Viral URTI"
                      value={diagnosis}
                      onChange={(e) => setDiagnosis(e.target.value)}
                      className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Medicines with Medicine Master Autocomplete */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      ℞ Medicines (type to search catalog)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setPrescriptions((rows) => [
                          ...rows,
                          { medicine_name: "", dosage: "", duration_days: 5 },
                        ])
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0369a1] hover:underline"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Row
                    </button>
                  </div>

                  <datalist id="v2-dosage-list">
                    <option value="1-0-1 after meal" />
                    <option value="1-1-1 after meal" />
                    <option value="0-0-1 at bedtime" />
                    <option value="1-0-0 before breakfast" />
                    <option value="1 tab every 8 hours" />
                    <option value="Subah sham khane ke baad" />
                  </datalist>

                  <div className="space-y-2">
                    {prescriptions.map((rx, idx) => {
                      const q = rx.medicine_name.trim().toLowerCase();
                      const matches =
                        activeMedRow === idx && q
                          ? medicines
                              .filter(
                                (m) =>
                                  m.brand_name.toLowerCase().includes(q) ||
                                  (m.generic_name || "").toLowerCase().includes(q)
                              )
                              .slice(0, 6)
                          : [];

                      return (
                        <div key={idx} className="relative grid grid-cols-12 gap-2">
                          <div className="relative col-span-5">
                            <input
                              placeholder="Medicine name..."
                              value={rx.medicine_name}
                              onFocus={() => setActiveMedRow(idx)}
                              onBlur={() => setTimeout(() => setActiveMedRow(null), 150)}
                              onChange={(e) => {
                                updateRx(idx, "medicine_name", e.target.value);
                                setActiveMedRow(idx);
                              }}
                              className="w-full rounded-lg border border-[#c4dcef] px-2.5 py-2 text-xs"
                            />
                            {matches.length > 0 && (
                              <div className="absolute left-0 right-0 top-9 z-20 max-h-48 overflow-y-auto rounded-lg border border-[#c4dcef]/80 bg-white shadow-lg">
                                {matches.map((m) => (
                                  <button
                                    key={m.medicine_id}
                                    type="button"
                                    onMouseDown={() => pickMedicine(idx, m)}
                                    className="block w-full px-3 py-1.5 text-left text-xs hover:bg-[#eef9ff]"
                                  >
                                    <div className="font-semibold text-slate-900">
                                      {m.brand_name} <span className="font-normal text-slate-400">({m.form})</span>
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      {m.generic_name} • {m.default_dosage} • {m.default_days}d
                                    </div>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <input
                            list="v2-dosage-list"
                            placeholder="Dosage / instructions"
                            value={rx.dosage}
                            onChange={(e) => updateRx(idx, "dosage", e.target.value)}
                            className="col-span-4 rounded-lg border border-[#c4dcef] px-2.5 py-2 text-xs"
                          />
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={rx.duration_days}
                            onChange={(e) => updateRx(idx, "duration_days", e.target.value)}
                            className="col-span-2 rounded-lg border border-[#c4dcef] px-2 py-2 text-xs"
                            title="Days"
                          />
                          <button
                            type="button"
                            onClick={() => setPrescriptions((rows) => rows.filter((_, i) => i !== idx))}
                            className="col-span-1 flex items-center justify-center rounded-lg border border-[#c4dcef]/80 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Lab Tests */}
                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <FlaskConical className="h-3.5 w-3.5 text-[#0e7490]" /> Advised Lab / Diagnostic Tests
                  </label>
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {COMMON_TESTS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => addTestChip(t)}
                        className="rounded-full border border-[#c4dcef]/80 bg-[#eef9ff]/60 px-2.5 py-0.5 text-[11px] text-slate-700 hover:border-[#14b8a6] hover:bg-[#eef9ff]"
                      >
                        + {t}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    placeholder="CBC, HbA1c, Chest X-Ray..."
                    value={labTests}
                    onChange={(e) => setLabTests(e.target.value)}
                    className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
                  />
                </div>

                {/* Revisit */}
                <div className="rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-3">
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <CalendarClock className="h-3.5 w-3.5 text-[#0e7490]" /> Revisit / Follow-Up in Days
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      placeholder="Days"
                      value={revisitDays}
                      onChange={(e) => setRevisitDays(e.target.value)}
                      className="w-24 rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1.5 text-xs"
                    />
                    {[3, 5, 7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setRevisitDays(String(d))}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          String(revisitDays) === String(d)
                            ? "border-[#0e7490] bg-[#0e7490] text-white"
                            : "border-[#c4dcef] bg-white text-slate-600 hover:bg-[#dbeafe]/70"
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                    {revisitDays && (
                      <button
                        type="button"
                        onClick={() => setRevisitDays("")}
                        className="text-xs text-slate-500 hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {previewRevisit(revisitDays) && (
                    <p className="mt-1.5 text-xs text-[#1e40af]">
                      Next visit around: <strong>{previewRevisit(revisitDays)}</strong>
                    </p>
                  )}
                </div>

                {/* Private Doctor Notes */}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Private Clinical Notes (hidden from Receptionist printouts)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Internal clinical notes, differential diagnosis..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl bg-[#0e7490] py-2.5 text-sm font-bold text-white hover:bg-[#0369a1] disabled:opacity-60"
                >
                  {busy ? "Completing Visit…" : "Complete Consultation & Send Rx to Reception"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Patient Identity Confirmation Modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#c4dcef]/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2 text-[#0369a1]">
                <ShieldCheck className="h-5 w-5" />
                <h3 className="text-base font-bold text-slate-900">Confirm Patient Identity</h3>
              </div>
              <button onClick={() => setConfirmTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-4 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Token</span>
                <span className="font-mono text-base font-black text-slate-900">
                  {confirmTarget.token_display}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Full Name</span>
                <span className="text-sm font-bold text-slate-900">{confirmTarget.patient_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Age / Gender / Blood</span>
                <span className="font-medium text-slate-800">
                  {confirmTarget.patient_age ?? "—"} yrs • {confirmTarget.patient_gender || "—"} •{" "}
                  {confirmTarget.patient_blood_group || "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Phone (last 4)</span>
                <span className="font-mono font-bold text-slate-900">
                  ••••{String(confirmTarget.patient_phone || "").slice(-4)}
                </span>
              </div>
              {confirmTarget.patient_allergies && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 font-semibold text-red-800">
                  Allergy Alert: {confirmTarget.patient_allergies}
                </div>
              )}
              {confirmTarget.bp_systolic && (
                <div className="rounded-lg border border-[#c4dcef] bg-[#eef9ff] px-2.5 py-1.5 font-medium text-[#0f172a]">
                  Vitals: BP {confirmTarget.bp_systolic}/{confirmTarget.bp_diastolic} mmHg
                  {confirmTarget.temperature_f ? ` • Temp ${confirmTarget.temperature_f}°F` : ""}
                  {confirmTarget.spo2_pct ? ` • SpO₂ ${confirmTarget.spo2_pct}%` : ""}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                className="flex-1 rounded-xl border border-[#c4dcef] py-2 text-xs font-semibold text-slate-700 hover:bg-[#eef9ff]/60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmAndStart}
                className="flex-1 rounded-xl bg-[#0e7490] py-2 text-xs font-bold text-white hover:bg-[#0369a1] disabled:opacity-60"
              >
                {busy ? "Starting…" : "Verified — Start Consultation"}
              </button>
            </div>
          </div>
        </div>
      )}

      {slipData && (
        <PrintSlipModal
          slip={slipData}
          onClose={() => setSlipData(null)}
          onUpdated={() => {
            loadQueue();
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
}