import React, { useEffect, useState } from "react";
import { Calendar, Clock, UserPlus, AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { apiFetch, DAY_LABELS, formatDateTimePKT, formatPKR, todayPKT } from "../api";

const STATUS_BADGE = {
  scheduled: "bg-blue-50 text-blue-700 border-blue-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  cancelled: "bg-slate-100 text-slate-600 border-slate-200",
  no_show: "bg-amber-50 text-amber-700 border-amber-200",
};

export default function BookingPortal({ onDataChanged }) {
  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [patients, setPatients] = useState([]);
  const [appointments, setAppointments] = useState([]);

  const [selectedDept, setSelectedDept] = useState("");
  const [selectedDoctor, setSelectedDoctor] = useState("");
  const [selectedPatient, setSelectedPatient] = useState("");
  const [selectedDate, setSelectedDate] = useState(todayPKT());
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  const [banner, setBanner] = useState(null);
  const [statusFilter, setStatusFilter] = useState("scheduled");
  const [showNewPatient, setShowNewPatient] = useState(false);
  const [newPatient, setNewPatient] = useState({
    full_name: "",
    email: "",
    dob: "2000-01-15",
    blood_group: "O+",
    phone: "+92-300-1234567",
    emergency_contact: "",
  });

  const loadBaseData = async () => {
    try {
      const [depts, docs, pats] = await Promise.all([
        apiFetch("/api/departments"),
        apiFetch("/api/doctors"),
        apiFetch("/api/patients?limit=80"),
      ]);
      setDepartments(depts);
      setDoctors(docs);
      setPatients(pats);
      if (!selectedDoctor && docs.length) setSelectedDoctor(String(docs[0].doctor_id));
      if (!selectedPatient && pats.length) setSelectedPatient(String(pats[0].patient_id));
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadAppointments = async (filterVal = statusFilter) => {
    const query = filterVal ? `?status=${filterVal}&limit=40` : "?limit=40";
    try {
      const rows = await apiFetch(`/api/appointments${query}`);
      setAppointments(rows);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadSlots = async (docId = selectedDoctor, dateVal = selectedDate) => {
    if (!docId || !dateVal) return;
    setSlotsLoading(true);
    try {
      const res = await apiFetch(`/api/doctors/${docId}/slots?date=${dateVal}&slot_minutes=30`);
      setSlots(res.available_slots || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
      setSlots([]);
    } finally {
      setSlotsLoading(false);
    }
  };

  useEffect(() => {
    loadBaseData();
  }, []);

  useEffect(() => {
    loadAppointments(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    loadSlots(selectedDoctor, selectedDate);
  }, [selectedDoctor, selectedDate]);

  const filteredDoctors = selectedDept
    ? doctors.filter((d) => String(d.dept_id) === String(selectedDept))
    : doctors;

  const activeDoctorObj = doctors.find((d) => String(d.doctor_id) === String(selectedDoctor));

  const handleBookSlot = async (slot) => {
    if (!selectedPatient) {
      setBanner({ type: "error", text: "Please select a patient first." });
      return;
    }
    setBanner(null);
    try {
      const res = await apiFetch("/api/appointments", {
        method: "POST",
        body: JSON.stringify({
          patient_id: Number(selectedPatient),
          doctor_id: Number(selectedDoctor),
          start_time: slot.slot_start,
          end_time: slot.slot_end,
          timezone: "Asia/Karachi",
        }),
      });
      setBanner({
        type: "success",
        text: `Appointment #${res.appointment_id} booked for ${slot.label} via CALL book_appointment().`,
      });
      await Promise.all([loadSlots(), loadAppointments()]);
      onDataChanged?.();
    } catch (err) {
      setBanner({
        type: "error",
        text: `${err.status === 409 ? "409 Conflict (btree_gist EXCLUDE): " : ""}${err.message}`,
      });
    }
  };

  const handleTestDoubleBook = async (appt) => {
    setBanner(null);
    try {
      await apiFetch("/api/appointments", {
        method: "POST",
        body: JSON.stringify({
          patient_id: appt.patient_id,
          doctor_id: appt.doctor_id,
          start_time: appt.start_time,
          end_time: appt.end_time,
          timezone: "Asia/Karachi",
        }),
      });
      setBanner({ type: "error", text: "Unexpected: duplicate booking succeeded!" });
    } catch (err) {
      setBanner({
        type: "success",
        text: `Double-booking blocked by PostgreSQL (${err.status}): ${err.message}`,
      });
    }
  };

  const handleStatusUpdate = async (apptId, newStatus) => {
    setBanner(null);
    try {
      const res = await apiFetch(`/api/appointments/${apptId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: newStatus }),
      });
      const invMsg = res.auto_generated_invoice
        ? ` Auto-invoice #${res.auto_generated_invoice.invoice_id} created for ${formatPKR(res.auto_generated_invoice.amount)}.`
        : "";
      setBanner({
        type: "success",
        text: `Appointment #${apptId} marked '${newStatus}'.${invMsg}`,
      });
      await Promise.all([loadAppointments(), loadSlots()]);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleCreatePatient = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      const created = await apiFetch("/api/patients", {
        method: "POST",
        body: JSON.stringify({
          full_name: newPatient.full_name,
          email: newPatient.email,
          dob: newPatient.dob,
          blood_group: newPatient.blood_group || null,
          phone: newPatient.phone,
          emergency_contact: newPatient.emergency_contact.trim() || null,
        }),
      });
      setBanner({
        type: "success",
        text: `Registered patient ${created.full_name} (ID #${created.patient_id}).`,
      });
      setShowNewPatient(false);
      setNewPatient({ ...newPatient, full_name: "", email: "", emergency_contact: "" });
      const pats = await apiFetch("/api/patients?limit=80");
      setPatients(pats);
      setSelectedPatient(String(created.patient_id));
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  return (
    <div className="space-y-6">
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

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Book an Appointment</h2>
            <p className="text-xs text-slate-500">
              Live 30-minute slots computed by PostgreSQL <code>get_available_slots()</code>
            </p>
          </div>
          <button
            onClick={() => setShowNewPatient((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <UserPlus className="h-4 w-4" />
            {showNewPatient ? "Close Form" : "Register Patient"}
          </button>
        </div>

        {showNewPatient && (
          <form
            onSubmit={handleCreatePatient}
            className="mb-5 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-3"
          >
            <input
              required
              placeholder="Full Name"
              value={newPatient.full_name}
              onChange={(e) => setNewPatient({ ...newPatient, full_name: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="email"
              placeholder="Email Address"
              value={newPatient.email}
              onChange={(e) => setNewPatient({ ...newPatient, email: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Phone (+92-300-...)"
              value={newPatient.phone}
              onChange={(e) => setNewPatient({ ...newPatient, phone: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              required
              type="date"
              value={newPatient.dob}
              onChange={(e) => setNewPatient({ ...newPatient, dob: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={newPatient.blood_group}
              onChange={(e) => setNewPatient({ ...newPatient, blood_group: e.target.value })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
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
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="md:col-span-3">
              <button
                type="submit"
                className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-medium text-white hover:bg-teal-700"
              >
                Save Patient to Database
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Department</label>
            <select
              value={selectedDept}
              onChange={(e) => {
                const deptId = e.target.value;
                setSelectedDept(deptId);
                const firstDoc = deptId
                  ? doctors.find((d) => String(d.dept_id) === String(deptId))
                  : doctors[0];
                if (firstDoc) setSelectedDoctor(String(firstDoc.doctor_id));
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.dept_id} value={d.dept_id}>
                  {d.name} ({formatPKR(d.consultation_fee)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Doctor</label>
            <select
              value={selectedDoctor}
              onChange={(e) => setSelectedDoctor(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {filteredDoctors.map((doc) => (
                <option key={doc.doctor_id} value={doc.doctor_id}>
                  {doc.full_name} — {doc.department_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Patient</label>
            <select
              value={selectedPatient}
              onChange={(e) => setSelectedPatient(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  #{p.patient_id} — {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Date (PKT)</label>
            <div className="relative">
              <Calendar className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>

        {activeDoctorObj && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-800">{activeDoctorObj.license_no}</span>
            <span>• Fee: {formatPKR(activeDoctorObj.consultation_fee)}</span>
            <span>
              • Shifts:{" "}
              {activeDoctorObj.schedules
                .map((s) => `${DAY_LABELS[s.day_of_week]} ${s.start_time}-${s.end_time}`)
                .join(", ")}
            </span>
          </div>
        )}

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Clock className="h-4 w-4 text-teal-600" />
              Open 30-Minute Slots ({slots.length})
            </span>
            <button
              onClick={() => loadSlots()}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          {slotsLoading ? (
            <p className="text-sm text-slate-500">Checking available schedule windows…</p>
          ) : slots.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-sm text-slate-500">
              No open slots for this date (the doctor may be off duty—try Monday–Friday).
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {slots.map((slot) => (
                <button
                  key={slot.slot_start}
                  onClick={() => handleBookSlot(slot)}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-2 py-2 text-xs font-medium text-teal-800 transition hover:bg-teal-600 hover:text-white"
                >
                  {slot.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-base font-semibold text-slate-900">Recent Appointments</h3>
          <div className="flex gap-1.5">
            {["scheduled", "completed", "cancelled", "no_show", ""].map((st) => (
              <button
                key={st || "all"}
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                  statusFilter === st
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
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Patient</th>
                <th className="px-4 py-2.5">Doctor / Dept</th>
                <th className="px-4 py-2.5">Time (PKT)</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Invoice</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appointments.map((a) => (
                <tr key={a.appointment_id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                    #{a.appointment_id}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{a.patient_name}</td>
                  <td className="px-4 py-2.5">
                    <div className="text-slate-900">{a.doctor_name}</div>
                    <div className="text-xs text-slate-500">{a.department_name}</div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {formatDateTimePKT(a.start_time)}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${
                        STATUS_BADGE[a.status] || ""
                      }`}
                    >
                      {a.status.replace("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    {a.invoice_id
                      ? `#${a.invoice_id} • ${formatPKR(a.invoice_amount)} (${a.invoice_status})`
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {a.status === "scheduled" ? (
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          onClick={() => handleTestDoubleBook(a)}
                          title="Attempt duplicate booking to verify btree_gist EXCLUDE constraint"
                          className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
                        >
                          Test Conflict
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(a.appointment_id, "completed")}
                          className="rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          Complete
                        </button>
                        <button
                          onClick={() => handleStatusUpdate(a.appointment_id, "cancelled")}
                          className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">Closed</span>
                    )}
                  </td>
                </tr>
              ))}
              {appointments.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-sm text-slate-400">
                    No appointments match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}