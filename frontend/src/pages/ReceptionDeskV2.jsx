import React, { useEffect, useState } from "react";
import {
  Calendar,
  Clock,
  UserPlus,
  Search,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Printer,
  HeartPulse,
  Ban,
  UserX,
  Zap,
  ShieldAlert,
  History,
  Receipt,
  X,
} from "lucide-react";
import {
  apiFetch,
  DAY_LABELS,
  formatDateTimePKT,
  formatPKR,
  formatPlainDate,
  todayPKT,
  VISIT_TYPE_META,
} from "../api";
import PrintSlipModal from "../components/PrintSlipModal";

const STATUS_BADGE = {
  scheduled: "bg-[#eef9ff] text-[#0369a1] border-[#c4dcef]",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-[#dbeafe]/70 text-slate-600 border-[#c4dcef]/80",
  no_show: "bg-amber-50 text-amber-700 border-amber-200",
};

const CHECKIN_PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "jazzcash", label: "JazzCash" },
  { value: "easypaisa", label: "EasyPaisa" },
  { value: "bank_transfer", label: "Bank Transfer" },
];

const EMPTY_VITALS = {
  bp_systolic: "",
  bp_diastolic: "",
  temperature_f: "",
  pulse_bpm: "",
  spo2_pct: "",
  weight_kg: "",
};

function toNumOrNull(val) {
  if (val === "" || val === null || val === undefined) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export default function ReceptionDeskV2({ currentUser, branding, onDataChanged }) {
  const isPatient = currentUser?.role === "patient";
  const canStaffOps = currentUser?.role === "receptionist" || currentUser?.role === "admin";
  const currency = branding?.currency || "PKR";

  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [patients, setPatients] = useState([]);
  const [appointments, setAppointments] = useState([]);

  const [selectedDept, setSelectedDept] = useState("");
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [selectedPatient, setSelectedPatient] = useState(
    isPatient ? String(currentUser.user_id) : ""
  );
  const [patientSearch, setPatientSearch] = useState("");
  const [visitType, setVisitType] = useState("scheduled");
  const [selectedDate, setSelectedDate] = useState(todayPKT());
  const [slots, setSlots] = useState([]);
  const [leaveInfo, setLeaveInfo] = useState(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [followup, setFollowup] = useState(null);

  const [statusFilter, setStatusFilter] = useState("scheduled");
  const [apptSearch, setApptSearch] = useState("");
  const [banner, setBanner] = useState(null);
  const [busy, setBusy] = useState(false);

  const [showNewPatient, setShowNewPatient] = useState(false);
  const [newPatient, setNewPatient] = useState({
    full_name: "",
    email: "",
    dob: "2000-01-15",
    phone: "+92-300-1234567",
    gender: "male",
    blood_group: "O+",
    emergency_contact: "",
    allergies: "",
    chronic_conditions: "",
  });

  const [slipData, setSlipData] = useState(null);
  const [checkinTarget, setCheckinTarget] = useState(null);
  const [vitals, setVitals] = useState(EMPTY_VITALS);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [myHistory, setMyHistory] = useState(null);
  const [clinicSettings, setClinicSettings] = useState(null);
  const [payMode, setPayMode] = useState("now");
  const [payMethod, setPayMethod] = useState("cash");
  const [payRef, setPayRef] = useState("");
  const [showDiscount, setShowDiscount] = useState(false);
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");

  const loadBase = async () => {
    try {
      const reqs = [apiFetch("/api/v2/departments"), apiFetch("/api/v2/doctors")];
      if (!isPatient) reqs.push(apiFetch("/api/v2/patients?limit=60"));
      const [depts, docs, pats] = await Promise.all(reqs);
      if (canStaffOps) {
        apiFetch("/api/v2/settings")
          .then(setClinicSettings)
          .catch(() => {});
      }
      const activeDocs = (docs || []).filter((d) => d.is_active !== false);
      setDepartments(depts || []);
      setDoctors(activeDocs);
      if (!selectedDoctor && activeDocs.length) setSelectedDoctor(String(activeDocs[0].doctor_id));
      if (!isPatient && pats) {
        setPatients(pats);
        if (!selectedPatient && pats.length) setSelectedPatient(String(pats[0].patient_id));
      }
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const searchPatients = async (query = patientSearch) => {
    if (isPatient) return;
    try {
      const pats = await apiFetch(
        `/api/v2/patients?q=${encodeURIComponent(query.trim())}&limit=60`
      );
      setPatients(pats || []);
      if (pats?.length) setSelectedPatient(String(pats[0].patient_id));
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadAppointments = async (st = statusFilter, q = apptSearch) => {
    try {
      const params = new URLSearchParams({ limit: "60" });
      if (st) params.set("status", st);
      if (q.trim()) params.set("search", q.trim());
      const rows = await apiFetch(`/api/v2/appointments?${params.toString()}`);
      setAppointments(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadSlots = async (docId = selectedDoctor, dateVal = selectedDate) => {
    if (!docId || !dateVal) return;
    setSlotsLoading(true);
    setLeaveInfo(null);
    try {
      const res = await apiFetch(`/api/v2/doctors/${docId}/slots?date=${dateVal}`);
      setSlots(res.available_slots || []);
      if (res.on_leave) {
        setLeaveInfo(res.leave_reason || "Doctor is on leave on this date.");
      }
    } catch (err) {
      setSlots([]);
      setBanner({ type: "error", text: err.message });
    } finally {
      setSlotsLoading(false);
    }
  };

  useEffect(() => {
    loadBase();
  }, []);

  useEffect(() => {
    loadAppointments(statusFilter, apptSearch);
  }, [statusFilter]);

  useEffect(() => {
    if (visitType === "scheduled" || visitType === "follow_up") {
      loadSlots(selectedDoctor, selectedDate);
    }
  }, [selectedDoctor, selectedDate, visitType]);

  useEffect(() => {
    const pid = isPatient ? String(currentUser.user_id) : selectedPatient;
    if (!pid || !selectedDoctor) {
      setFollowup(null);
      return;
    }
    apiFetch(
      `/api/v2/appointments/followup-eligibility?patient_id=${pid}&doctor_id=${selectedDoctor}`
    )
      .then(setFollowup)
      .catch(() => setFollowup(null));
  }, [selectedPatient, selectedDoctor, isPatient, currentUser?.user_id]);

  const filteredDoctors = selectedDept
    ? doctors.filter((d) => String(d.dept_id) === String(selectedDept))
    : doctors;
  const activeDoc = doctors.find((d) => String(d.doctor_id) === String(selectedDoctor));
  const baseFee = Number(activeDoc?.consultation_fee || 0);
  const isFollowupApplied = Boolean(followup?.eligible && visitType !== "emergency");
  const followupDiscount =
    isFollowupApplied && baseFee > 0
      ? Math.max(
          0,
          Math.min(
            baseFee,
            followup.suggested_fee != null
              ? baseFee - Number(followup.suggested_fee)
              : (baseFee * Number(followup.discount_pct || 0)) / 100
          )
        )
      : 0;
  const afterFollowupFee = Math.max(0, baseFee - followupDiscount);
  const isFreeAfterFollowup = afterFollowupFee <= 0;
  const parsedDiscount =
    payMode === "waive"
      ? afterFollowupFee
      : Math.max(0, Number(discountAmount) || 0);
  const clampedManualDiscount = Math.min(afterFollowupFee, parsedDiscount);
  const netPayable = Math.max(0, afterFollowupFee - clampedManualDiscount);
  const maxRecPct =
    clinicSettings?.max_receptionist_discount_pct != null
      ? Number(clinicSettings.max_receptionist_discount_pct)
      : null;
  const maxRecAllowed =
    maxRecPct != null ? Math.round(afterFollowupFee * maxRecPct) / 100 : null;
  const isReceptionistCapped =
    currentUser?.role === "receptionist" &&
    maxRecAllowed != null &&
    clampedManualDiscount > maxRecAllowed + 0.001;
  const needsWaiverReason =
    canStaffOps &&
    !isFreeAfterFollowup &&
    payMode === "waive" &&
    discountReason.trim().length < 2;
  const checkoutBlocked = canStaffOps && (isReceptionistCapped || needsWaiverReason);

  const methodLabel =
    CHECKIN_PAYMENT_METHODS.find((m) => m.value === payMethod)?.label || payMethod;

  const instantBtnLabel = (() => {
    const prefix = visitType === "emergency" ? "Emergency Token" : "Token";
    if (!canStaffOps) return `Issue ${visitType === "emergency" ? "Emergency" : "Walk-In"} Token Now`;
    if (isFreeAfterFollowup) return `Issue Free ${prefix}`;
    if (payMode === "waive") return `Issue Waived ${prefix}`;
    if (payMode === "later") return `Issue ${prefix} (Pay Later)`;
    if (netPayable <= 0) return `Issue Free ${prefix}`;
    return `Issue ${prefix} & Collect ${formatPKR(netPayable, currency)}`;
  })();

  const slotHelperText = (() => {
    if (!canStaffOps) return "";
    if (isFreeAfterFollowup) return "Clicking a slot books as Free Follow-Up (PKR 0).";
    if (payMode === "waive") return "Clicking a slot books with fee waived.";
    if (payMode === "later") return `Clicking a slot books as Pay Later (${formatPKR(netPayable, currency)} due).`;
    if (netPayable <= 0) return "Clicking a slot books at PKR 0.";
    return `Clicking a slot books & collects ${formatPKR(netPayable, currency)} via ${methodLabel}.`;
  })();

  const handleBook = async (slot = null) => {
    const pid = isPatient ? currentUser.user_id : Number(selectedPatient);
    if (!pid || !selectedDoctor) {
      setBanner({ type: "error", text: "Please select both a patient and a doctor." });
      return;
    }
    if (canStaffOps) {
      if (isReceptionistCapped) {
        setBanner({
          type: "error",
          text: `Discount exceeds receptionist limit (${maxRecPct}% / ${formatPKR(maxRecAllowed, currency)}). Ask Admin to apply it.`,
        });
        return;
      }
      if (needsWaiverReason) {
        setShowDiscount(true);
        setBanner({
          type: "error",
          text: "Please enter a brief reason before waiving the consultation fee.",
        });
        return;
      }
    }
    setBusy(true);
    setBanner(null);
    try {
      const body = {
        patient_id: pid,
        doctor_id: Number(selectedDoctor),
        visit_type: visitType,
      };
      if (slot) {
        body.start_time = slot.slot_start;
        body.end_time = slot.slot_end;
      }
      if (canStaffOps) {
        body.payment_mode = isFreeAfterFollowup ? "now" : payMode;
        body.payment_method = payMethod;
        body.reference_no = payRef.trim();
        body.discount_amount = payMode === "waive" ? 0 : clampedManualDiscount;
        body.discount_reason = discountReason.trim();
      }
      const slip = await apiFetch("/api/v2/appointments", {
        method: "POST",
        body: JSON.stringify(body),
      });
      let paySummary = "";
      if (canStaffOps && slip.invoice_id) {
        const invAmt = Number(slip.invoice_amount ?? 0);
        if (slip.invoice_status === "paid" && invAmt <= 0) {
          paySummary = " ? Free / Waived";
        } else if (slip.invoice_status === "paid") {
          paySummary = ` ? Paid ${formatPKR(invAmt, currency)} (${methodLabel})`;
        } else {
          paySummary = ` ? Due ${formatPKR(slip.balance_due ?? invAmt, currency)}`;
        }
      }
      setBanner({
        type: "success",
        text: `Token ${slip.token_display} issued (${slip.visit_type.replace("_", " ")}) for ${slip.patient_name}${paySummary}.`,
      });
      setDiscountAmount("");
      setDiscountReason("");
      setPayRef("");
      setShowDiscount(false);
      if (payMode === "waive") setPayMode("now");
      setSlipData(slip);
      await Promise.all([loadAppointments(), loadSlots()]);
      onDataChanged?.();
    } catch (err) {
      setBanner({
        type: "error",
        text: `${err.status === 409 ? "Conflict: " : ""}${err.message}`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePatient = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      const created = await apiFetch("/api/v2/patients", {
        method: "POST",
        body: JSON.stringify({
          ...newPatient,
          full_name: newPatient.full_name.trim(),
          email: newPatient.email.trim().toLowerCase() || null,
          phone: newPatient.phone.trim(),
          emergency_contact: newPatient.emergency_contact.trim() || null,
          allergies: newPatient.allergies.trim() || null,
          chronic_conditions: newPatient.chronic_conditions.trim() || null,
        }),
      });
      setBanner({
        type: "success",
        text: `Registered patient ${created.full_name} (ID #${created.patient_id}).`,
      });
      setShowNewPatient(false);
      setNewPatient({
        ...newPatient,
        full_name: "",
        email: "",
        emergency_contact: "",
        allergies: "",
        chronic_conditions: "",
      });
      setPatients((prev) => [created, ...prev]);
      setSelectedPatient(String(created.patient_id));
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleCheckInSubmit = async (e) => {
    e.preventDefault();
    if (!checkinTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const cleanVitals = {
        bp_systolic: toNumOrNull(vitals.bp_systolic),
        bp_diastolic: toNumOrNull(vitals.bp_diastolic),
        temperature_f: toNumOrNull(vitals.temperature_f),
        pulse_bpm: toNumOrNull(vitals.pulse_bpm),
        spo2_pct: toNumOrNull(vitals.spo2_pct),
        weight_kg: toNumOrNull(vitals.weight_kg),
      };
      const hasAny = Object.values(cleanVitals).some((v) => v !== null);
      await apiFetch(`/api/v2/appointments/${checkinTarget.appointment_id}/checkin`, {
        method: "PATCH",
        body: JSON.stringify({ vitals: hasAny ? cleanVitals : null }),
      });
      setBanner({
        type: "success",
        text: `Checked in ${checkinTarget.token_display} (${checkinTarget.patient_name})${hasAny ? " with vitals" : ""}. Sent to doctor queue.`,
      });
      setCheckinTarget(null);
      setVitals(EMPTY_VITALS);
      await loadAppointments();
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleTestConflict = async (appt) => {
    setBanner(null);
    try {
      const res = await apiFetch("/api/v2/appointments/test-conflict", {
        method: "POST",
        body: JSON.stringify({ appointment_id: appt.appointment_id }),
      });
      setBanner({
        type: res.blocked ? "success" : "error",
        text: res.blocked
          ? `Double-booking blocked by PostgreSQL (${res.pgcode}): ${res.message}`
          : res.message,
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setBusy(true);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/v2/appointments/${cancelTarget.appointment_id}/cancel`, {
        method: "PATCH",
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const policyNote = res.within_free_window
        ? `Within ${res.free_cancel_policy_hours}h free-cancel window.`
        : `Cancelled inside ${res.free_cancel_policy_hours}h policy window (review refund policy).`;
      setBanner({
        type: "success",
        text: `Appointment ${cancelTarget.token_display} cancelled. ${policyNote}`,
      });
      setCancelTarget(null);
      setCancelReason("");
      await Promise.all([loadAppointments(), loadSlots()]);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleNoShow = async (appt) => {
    setBanner(null);
    try {
      await apiFetch(`/api/v2/appointments/${appt.appointment_id}/no-show`, { method: "PATCH" });
      setBanner({ type: "success", text: `Marked ${appt.token_display} as No-Show.` });
      await loadAppointments();
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const openSlip = async (apptId) => {
    try {
      const slip = await apiFetch(`/api/v2/workflow/appointments/${apptId}/slip`);
      setSlipData(slip);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const openMyHistory = async () => {
    try {
      const data = await apiFetch(`/api/v2/patients/${currentUser.user_id}/history`);
      setMyHistory(data);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const visitOptions = canStaffOps
    ? [
        { id: "scheduled", label: "Scheduled Slot" },
        { id: "follow_up", label: "Follow-Up" },
        { id: "walk_in", label: "Walk-In Token" },
        { id: "emergency", label: "Emergency" },
      ]
    : [
        { id: "scheduled", label: "Scheduled Slot" },
        { id: "follow_up", label: "Follow-Up" },
      ];

  const isInstantToken = visitType === "walk_in" || visitType === "emergency";

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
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
          <button onClick={() => setBanner(null)} className="ml-auto text-current opacity-60 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Booking Card */}
      <div className="rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isPatient ? "Book an Appointment" : "New Appointment / Walk-In Token"}
            </h2>
            <p className="text-xs text-slate-500">
              Leave-aware slots via PostgreSQL <code>get_available_slots_v2()</code> & atomic daily tokens
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isPatient && (
              <button
                onClick={openMyHistory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4dcef] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#eef9ff]/60"
              >
                <History className="h-3.5 w-3.5" /> My Visit History
              </button>
            )}
            {canStaffOps && (
              <button
                onClick={() => setShowNewPatient((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e40af] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0f172a]"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {showNewPatient ? "Close Form" : "Register Patient"}
              </button>
            )}
          </div>
        </div>

        {/* Register Patient Inline Form */}
        {canStaffOps && showNewPatient && (
          <form
            onSubmit={handleCreatePatient}
            className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-4 md:grid-cols-3"
          >
            <input
              required
              placeholder="Full Name *"
              value={newPatient.full_name}
              onChange={(e) => setNewPatient({ ...newPatient, full_name: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <input
              type="email"
              placeholder="Email (optional ? auto-generated)"
              value={newPatient.email}
              onChange={(e) => setNewPatient({ ...newPatient, email: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Phone (+92-300-...) *"
              value={newPatient.phone}
              onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <input
              required
              type="date"
              value={newPatient.dob}
              onChange={(e) => setNewPatient({ ...newPatient, dob: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <select
              value={newPatient.gender}
              onChange={(e) => setNewPatient({ ...newPatient, gender: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            >
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
            <select
              value={newPatient.blood_group}
              onChange={(e) => setNewPatient({ ...newPatient, blood_group: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            >
              {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bg) => (
                <option key={bg} value={bg}>
                  Blood Group: {bg}
                </option>
              ))}
            </select>
            <input
              placeholder="Emergency Contact (optional)"
              value={newPatient.emergency_contact}
              onChange={(e) => setNewPatient({ ...newPatient, emergency_contact: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <input
              placeholder="Allergies (e.g., Penicillin)"
              value={newPatient.allergies}
              onChange={(e) => setNewPatient({ ...newPatient, allergies: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <input
              placeholder="Chronic Conditions (e.g., Diabetes)"
              value={newPatient.chronic_conditions}
              onChange={(e) => setNewPatient({ ...newPatient, chronic_conditions: e.target.value })}
              className="rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs"
            />
            <div className="md:col-span-3">
              <button
                type="submit"
                className="rounded-lg bg-[#0e7490] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369a1]"
              >
                Save Patient to Database
              </button>
            </div>
          </form>
        )}

        {/* Visit Type Switcher */}
        <div className="mb-4 flex flex-wrap gap-2">
          {visitOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setVisitType(opt.id)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                visitType === opt.id
                  ? opt.id === "emergency"
                    ? "border-red-600 bg-red-600 text-white"
                    : "border-[#0e7490] bg-[#0e7490] text-white"
                  : "border-[#c4dcef]/80 bg-[#eef9ff]/60 text-slate-700 hover:bg-[#dbeafe]/70"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Selectors */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          {!isPatient && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Find Patient</label>
              <div className="flex gap-1.5">
                <input
                  placeholder="Name, phone or ID"
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && searchPatients()}
                  className="w-full rounded-lg border border-[#c4dcef] px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  onClick={() => searchPatients()}
                  className="rounded-lg border border-[#c4dcef] bg-[#eef9ff]/60 px-2.5 text-slate-600 hover:bg-[#dbeafe]/70"
                  title="Search patients"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </div>
              <select
                value={selectedPatient}
                onChange={(e) => setSelectedPatient(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#c4dcef] px-2.5 py-2 text-xs"
              >
                {patients.map((p) => (
                  <option key={p.patient_id} value={p.patient_id}>
                    #{p.patient_id} — {p.full_name} ({p.phone})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Department</label>
            <select
              value={selectedDept}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedDept(id);
                const first = id ? doctors.find((d) => String(d.dept_id) === String(id)) : doctors[0];
                if (first) setSelectedDoctor(String(first.doctor_id));
              }}
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.dept_id} value={d.dept_id}>
                  {d.name} ({formatPKR(d.consultation_fee, currency)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Doctor</label>
            <select
              value={selectedDoctor}
              onChange={(e) => setSelectedDoctor(e.target.value)}
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
            >
              {filteredDoctors.map((doc) => (
                <option key={doc.doctor_id} value={doc.doctor_id}>
                  {doc.full_name} — {doc.department_name}
                </option>
              ))}
            </select>
          </div>

          {!isInstantToken && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Date (PKT)</label>
              <div className="relative">
                <Calendar className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full rounded-lg border border-[#c4dcef] py-2 pl-8 pr-3 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Doctor info + Follow-Up banner */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {activeDoc && (
            <span className="text-slate-600">
              <strong className="text-slate-800">{activeDoc.license_no}</strong> • Fee:{" "}
              {formatPKR(activeDoc.consultation_fee, currency)} • Shifts:{" "}
              {activeDoc.schedules
                ?.map((s) => `${DAY_LABELS[s.day_of_week]} ${s.start_time}-${s.end_time}`)
                .join(", ") || "—"}
            </span>
          )}
          {followup?.eligible && (
            <span className="rounded-full border border-[#7dd3fc] bg-[#eef9ff] px-2.5 py-0.5 font-semibold text-[#1e40af]">
              Follow-Up Eligible ({followup.days_since_last}d ago • {followup.discount_pct}% off →{" "}
              {formatPKR(followup.suggested_fee, currency)})
            </span>
          )}
        </div>

        {/* Inline Checkout Strip (Staff Only) */}
        {canStaffOps && activeDoc && (
          <div className="mt-4 space-y-3 rounded-xl border border-[#c4dcef] bg-[#eef9ff] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Receipt className="h-4 w-4 text-[#0e7490]" />
                <span className="text-xs font-bold text-[#0f172a]">Payment at Check-In</span>
                {followupDiscount > 0 && <span className="rounded-full border border-[#7dd3fc] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#1e40af]">−{formatPKR(followupDiscount, currency)} follow-up</span>}
                {clampedManualDiscount > 0 && <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">−{formatPKR(clampedManualDiscount, currency)} {payMode === "waive" ? "waived" : "discount"}</span>}
              </div>
              <div className="text-right"><span className="text-[11px] text-slate-500">Net Payable: </span><span className="text-sm font-extrabold text-[#0f172a] tabular-nums">{formatPKR(netPayable, currency)}</span></div>
            </div>
            {isFreeAfterFollowup ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">Eligible free follow-up - PKR 0 due. Receipt will be marked <strong>FREE / WAIVED</strong>.</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-[#c4dcef] bg-white p-0.5">
                    {[{ id: "now", label: "Pay Now" }, { id: "later", label: "Pay Later" }, { id: "waive", label: "Free / Waive" }].map((opt) => (
                      <button key={opt.id} type="button" onClick={() => { setPayMode(opt.id); if (opt.id === "waive") setShowDiscount(true); }} className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${payMode === opt.id ? "bg-[#0e7490] text-white shadow-sm" : "text-[#0f172a] hover:bg-[#dbeafe]/70"}`}>{opt.label}</button>
                    ))}
                  </div>
                  {payMode !== "waive" && <button type="button" onClick={() => setShowDiscount((v) => !v)} className="text-xs font-semibold text-[#0369a1] hover:underline">{showDiscount ? "Hide Discount" : "+ Discount / Reason"}</button>}
                </div>
                {payMode === "now" && netPayable > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CHECKIN_PAYMENT_METHODS.map((m) => (
                      <button key={m.value} type="button" onClick={() => { setPayMethod(m.value); if (m.value === "cash") setPayRef(""); }} className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${payMethod === m.value ? "border-[#0369a1] bg-[#0369a1] text-white" : "border-[#c4dcef] bg-white text-[#0f172a] hover:bg-[#dbeafe]"}`}>{m.label}</button>
                    ))}
                    {payMethod !== "cash" && <input type="text" placeholder="Ref / Txn # (optional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="ml-1 w-44 rounded-lg border border-[#c4dcef] bg-white px-2.5 py-1 text-xs" />}
                  </div>
                )}
                {(showDiscount || payMode === "waive") && (
                  <div className="grid gap-2 rounded-lg border border-[#c4dcef]/80 bg-white p-3 sm:grid-cols-2">
                    {payMode !== "waive" && (
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-600">Discount ({currency}){currentUser?.role === "receptionist" && maxRecPct != null && <span className="ml-1 text-slate-400"> (Max {maxRecPct}% / {formatPKR(maxRecAllowed, currency)})</span>}</label>
                        <input type="number" min="0" max={afterFollowupFee} step="1" placeholder="0" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} className="w-full rounded-lg border border-[#c4dcef] px-2.5 py-1.5 text-xs" />
                      </div>
                    )}
                    <div className={payMode === "waive" ? "sm:col-span-2" : ""}>
                      <label className="mb-1 block text-[11px] font-medium text-slate-600">{payMode === "waive" ? "Waiver Reason (required)" : "Reason (optional)"}</label>
                      <input type="text" placeholder={payMode === "waive" ? "e.g., Staff courtesy, welfare waiver" : "e.g., Senior citizen discount"} value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} className="w-full rounded-lg border border-[#c4dcef] px-2.5 py-1.5 text-xs" />
                    </div>
                    {isReceptionistCapped && <div className="sm:col-span-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800">Exceeds receptionist limit ({maxRecPct}% / {formatPKR(maxRecAllowed, currency)}). Lower the discount or use an Admin account.</div>}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Walk-in/Emergency Action OR Slot Grid */}
        {isInstantToken ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-4">
            <div className="text-xs text-slate-700"><strong>{visitType === "emergency" ? "Emergency Priority Token" : "Walk-In Token"}:</strong> Assigns the next open slot today, checks the patient in immediately, and opens a combined 80mm token & receipt slip.</div>
            <button type="button" disabled={busy || checkoutBlocked} onClick={() => handleBook(null)} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60 ${visitType === "emergency" ? "bg-red-600 hover:bg-red-700" : "bg-[#0e7490] hover:bg-[#0369a1]"}`}><Zap className="h-4 w-4" />{busy ? "Issuing Token…" : instantBtnLabel}</button>
          </div>
        ) : (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"><Clock className="h-4 w-4 text-[#0e7490]" />Open Slots ({slots.length})</span>
                {slotHelperText && <span className="text-[11px] font-medium text-[#0369a1]">{slotHelperText}</span>}
              </div>
              <button
                type="button"
                onClick={() => loadSlots()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0369a1] hover:underline"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            {leaveInfo ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center text-xs font-medium text-amber-800">
                Doctor Unavailable on {selectedDate}: {leaveInfo}
              </div>
            ) : slotsLoading ? (
              <p className="text-xs text-slate-500">Checking available slots…</p>
            ) : slots.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#c4dcef] bg-[#eef9ff]/60 p-4 text-center text-xs text-slate-500">
                No open slots on this date. Try a weekday shift or another doctor.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {slots.map((slot) => (
                  <button
                    key={slot.slot_start}
                    type="button"
                    disabled={busy || checkoutBlocked}
                    onClick={() => handleBook(slot)}
                    className="rounded-lg border border-[#c4dcef] bg-[#eef9ff] px-2 py-2 text-xs font-semibold text-[#1e40af] transition hover:bg-[#0e7490] hover:text-white disabled:opacity-50"
                  >
                    {slot.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Appointments Table */}
      <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#c4dcef]/80 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            {isPatient ? "My Appointments" : "Appointments & Check-In Queue"}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {!isPatient && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadAppointments(statusFilter, apptSearch);
                }}
                className="relative"
              >
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  placeholder="Token, patient, doctor..."
                  value={apptSearch}
                  onChange={(e) => setApptSearch(e.target.value)}
                  className="rounded-lg border border-[#c4dcef] py-1.5 pl-8 pr-2.5 text-xs"
                />
              </form>
            )}
            <div className="flex flex-wrap gap-1">
              {["scheduled", "completed", "cancelled", "no_show", ""].map((st) => (
                <button
                  key={st || "all"}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                    statusFilter === st
                      ? "bg-[#1e40af] text-white"
                      : "bg-[#dbeafe]/70 text-slate-600 hover:bg-[#c4dcef]/70"
                  }`}
                >
                  {st ? st.replace("_", " ") : "All"}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#eef9ff]/60 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Token</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Doctor / Dept</th>
                <th className="px-4 py-2.5">Time (PKT)</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Invoice</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dbeafe]">
              {appointments.map((a) => {
                const vt = VISIT_TYPE_META[a.visit_type] || VISIT_TYPE_META.scheduled;
                return (
                  <tr key={a.appointment_id} className="hover:bg-[#eef9ff]/60">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-bold text-slate-900">{a.token_display}</div>
                      <span className={`mt-0.5 inline-block rounded border px-1.5 py-0.5 text-[10px] font-medium ${vt.cls}`}>
                        {vt.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-900">{a.patient_name}</div>
                      <div className="text-[11px] text-slate-500">{a.patient_phone}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{a.doctor_name}</div>
                      <div className="text-[11px] text-slate-500">{a.department_name}</div>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-600">
                      {formatDateTimePKT(a.start_time)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 font-medium capitalize ${
                          STATUS_BADGE[a.status] || ""
                        }`}
                      >
                        {a.status.replace("_", " ")}
                      </span>
                      {a.status === "scheduled" && a.checked_in_at && (
                        <div className="mt-0.5 text-[10px] font-semibold text-emerald-700">
                          {a.consultation_started_at ? "In Room" : "Checked In"}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-600">
                      {a.invoice_id
                        ? `#${a.invoice_id} • ${formatPKR(a.invoice_amount, currency)} (${a.invoice_status})`
                        : a.is_followup_free
                        ? "Follow-Up Disc."
                        : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button
                          onClick={() => openSlip(a.appointment_id)}
                          className="inline-flex items-center gap-1 rounded border border-[#c4dcef] bg-white px-2 py-1 font-medium text-slate-700 hover:bg-[#dbeafe]/70"
                        >
                          <Printer className="h-3 w-3" /> Slip
                        </button>
                        {a.status === "scheduled" && canStaffOps && (
                          <>
                            <button
                              onClick={() => {
                                setCheckinTarget(a);
                                setVitals(EMPTY_VITALS);
                              }}
                              className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 font-medium text-white hover:bg-emerald-700"
                            >
                              <HeartPulse className="h-3 w-3" />
                              {a.checked_in_at ? "Vitals" : "Check-In"}
                            </button>
                            <button
                              onClick={() => handleTestConflict(a)}
                              title="Verify PostgreSQL btree_gist EXCLUDE constraint"
                              className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 font-medium text-amber-800 hover:bg-amber-100"
                            >
                              <ShieldAlert className="h-3 w-3" /> Conflict
                            </button>
                            <button
                              onClick={() => handleNoShow(a)}
                              className="inline-flex items-center gap-1 rounded border border-[#c4dcef]/80 px-2 py-1 text-slate-600 hover:bg-[#dbeafe]/70"
                              title="Mark No-Show"
                            >
                              <UserX className="h-3 w-3" />
                            </button>
                          </>
                        )}
                        {a.status === "scheduled" && (
                          <button
                            onClick={() => {
                              setCancelTarget(a);
                              setCancelReason("");
                            }}
                            className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 font-medium text-red-700 hover:bg-rose-100"
                          >
                            <Ban className="h-3 w-3" /> Cancel
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {appointments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    No appointments found for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Check-In & Vitals Modal */}
      {checkinTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#c4dcef]/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCheckInSubmit}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Check-In & Vitals — {checkinTarget.token_display}
                </h3>
                <p className="text-xs text-slate-500">
                  {checkinTarget.patient_name} (all vitals fields optional)
                </p>
              </div>
              <button type="button" onClick={() => setCheckinTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <input
                type="number"
                placeholder="BP Systolic (e.g., 120)"
                value={vitals.bp_systolic}
                onChange={(e) => setVitals({ ...vitals, bp_systolic: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
              <input
                type="number"
                placeholder="BP Diastolic (e.g., 80)"
                value={vitals.bp_diastolic}
                onChange={(e) => setVitals({ ...vitals, bp_diastolic: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
              <input
                type="number"
                step="0.1"
                placeholder="Temp °F (e.g., 98.6)"
                value={vitals.temperature_f}
                onChange={(e) => setVitals({ ...vitals, temperature_f: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
              <input
                type="number"
                placeholder="Pulse bpm (e.g., 76)"
                value={vitals.pulse_bpm}
                onChange={(e) => setVitals({ ...vitals, pulse_bpm: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
              <input
                type="number"
                placeholder="SpO₂ % (e.g., 98)"
                value={vitals.spo2_pct}
                onChange={(e) => setVitals({ ...vitals, spo2_pct: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
              <input
                type="number"
                step="0.1"
                placeholder="Weight kg (e.g., 70.5)"
                value={vitals.weight_kg}
                onChange={(e) => setVitals({ ...vitals, weight_kg: e.target.value })}
                className="rounded-lg border border-[#c4dcef] px-3 py-2"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Confirm Check-In & Send to Doctor"}
            </button>
          </form>
        </div>
      )}

      {/* Cancel Appointment Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#c4dcef]/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleCancelSubmit}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Cancel {cancelTarget.token_display}
                </h3>
                <p className="text-xs text-slate-500">{cancelTarget.patient_name}</p>
              </div>
              <button type="button" onClick={() => setCancelTarget(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              required
              minLength={2}
              rows={3}
              placeholder="Cancellation reason (recorded in audit logs)..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {busy ? "Cancelling…" : "Confirm Cancellation"}
            </button>
          </form>
        </div>
      )}

      {/* Patient Self-History Modal */}
      {myHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#c4dcef]/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#c4dcef]/80 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">My Visit History</h3>
                <p className="text-xs text-slate-500">{myHistory.patient?.full_name}</p>
              </div>
              <button onClick={() => setMyHistory(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-96 space-y-3 overflow-y-auto pr-1">
              {myHistory.visits?.length === 0 ? (
                <p className="text-center text-xs text-slate-400">No visits recorded yet.</p>
              ) : (
                myHistory.visits.map((v) => (
                  <div key={v.appointment_id} className="rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-3 text-xs">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span>{v.doctor_name} ({v.department_name})</span>
                      <span className="font-mono text-slate-500">{v.token_display}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">{formatDateTimePKT(v.start_time)} • {v.status}</div>
                    {v.diagnosis && <div className="mt-1 font-medium text-[#1e40af]">Dx: {v.diagnosis}</div>}
                    {v.prescriptions?.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {v.prescriptions.map((rx) => (
                          <span key={rx.prescription_id} className="rounded border border-[#c4dcef] bg-white px-2 py-0.5 text-[10px]">
                            {rx.medicine_name} • {rx.dosage} ({rx.duration_days}d)
                          </span>
                        ))}
                      </div>
                    )}
                    {v.revisit_date && (
                      <div className="mt-1 text-[11px] text-slate-700">
                        Revisit around: <strong>{formatPlainDate(v.revisit_date)}</strong>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {slipData && (
        <PrintSlipModal
          slip={slipData}
          allowPayment={canStaffOps}
          onClose={() => setSlipData(null)}
          onUpdated={() => {
            loadAppointments();
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
}