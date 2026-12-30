import React, { useEffect, useState } from "react";
import {
  Users,
  Stethoscope,
  UserCog,
  CalendarOff,
  Pill,
  Settings,
  ShieldCheck,
  KeyRound,
  Power,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  X,
  Search,
} from "lucide-react";
import { apiFetch, DAY_LABELS, formatDateTimePKT, formatPKR, todayPKT } from "../api";

const TAB_META = [
  { id: "staff", label: "Doctors & Staff", icon: Users },
  { id: "leaves", label: "Doctor Leaves", icon: CalendarOff },
  { id: "medicines", label: "Medicine Catalog", icon: Pill },
  { id: "settings", label: "Clinic Settings", icon: Settings },
  { id: "audit", label: "Audit Logs", icon: ShieldCheck },
];

export default function AdminSuiteV2({
  currentUser,
  allowedTabs = ["staff", "leaves", "medicines", "settings", "audit"],
  initialTab,
  onBrandingUpdated,
}) {
  const isAdmin = currentUser?.role === "admin";
  const isDoctor = currentUser?.role === "doctor";
  const visibleTabs = TAB_META.filter((t) => allowedTabs.includes(t.id));
  const [tab, setTab] = useState(
    allowedTabs.includes(initialTab) ? initialTab : allowedTabs[0]
  );
  const [banner, setBanner] = useState(null);

  // Shared lookup
  const [departments, setDepartments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [staffUsers, setStaffUsers] = useState([]);

  // Add Doctor / Receptionist
  const [docForm, setDocForm] = useState({
    full_name: "",
    email: "",
    password: "",
    dept_id: "",
    license_no: "",
    qualification: "",
    payout_pct: "70",
    bio: "",
    days: [1, 2, 3, 4, 5],
    start_time: "09:00",
    end_time: "17:00",
  });
  const [recForm, setRecForm] = useState({ full_name: "", email: "", password: "" });
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState("");

  // Leaves
  const [leaves, setLeaves] = useState([]);
  const [leaveForm, setLeaveForm] = useState({
    doctor_id: isDoctor ? String(currentUser.user_id) : "",
    leave_date: todayPKT(),
    reason: "",
  });

  // Medicines
  const [medicines, setMedicines] = useState([]);
  const [medSearch, setMedSearch] = useState("");
  const [medForm, setMedForm] = useState({
    brand_name: "",
    generic_name: "",
    form: "Tablet",
    default_dosage: "1-0-1 after meal",
    default_days: "5",
  });

  // Settings
  const [settings, setSettings] = useState(null);

  // Audit logs
  const [logs, setLogs] = useState([]);
  const [entityFilter, setEntityFilter] = useState("");

  const loadCore = async () => {
    try {
      const reqs = [apiFetch("/api/v2/departments"), apiFetch("/api/v2/doctors")];
      if (isAdmin) reqs.push(apiFetch("/api/v2/staff/users"));
      const [depts, docs, users] = await Promise.all(reqs);
      setDepartments(depts || []);
      setDoctors(docs || []);
      if (users) setStaffUsers(users);
      if (depts?.length && !docForm.dept_id) {
        setDocForm((p) => ({ ...p, dept_id: String(depts[0].dept_id) }));
      }
      if (!isDoctor && docs?.length && !leaveForm.doctor_id) {
        setLeaveForm((p) => ({ ...p, doctor_id: String(docs[0].doctor_id) }));
      }
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadLeaves = async () => {
    try {
      const qs = isDoctor ? `?doctor_id=${currentUser.user_id}` : "";
      const rows = await apiFetch(`/api/v2/leaves${qs}`);
      setLeaves(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadMedicines = async (q = medSearch) => {
    try {
      const rows = await apiFetch(`/api/v2/medicines?q=${encodeURIComponent(q.trim())}&limit=100`);
      setMedicines(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadSettings = async () => {
    try {
      const s = await apiFetch("/api/v2/settings");
      setSettings(s);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const loadAuditLogs = async (ent = entityFilter) => {
    try {
      const qs = ent ? `?entity_type=${encodeURIComponent(ent)}&limit=120` : "?limit=120";
      const rows = await apiFetch(`/api/v2/audit-logs${qs}`);
      setLogs(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  useEffect(() => {
    loadCore();
  }, []);

  useEffect(() => {
    if (tab === "leaves") loadLeaves();
    if (tab === "medicines") loadMedicines();
    if (tab === "settings" && isAdmin) loadSettings();
    if (tab === "audit" && isAdmin) loadAuditLogs(entityFilter);
  }, [tab, entityFilter]);

  const toggleDay = (d) => {
    setDocForm((prev) => ({
      ...prev,
      days: prev.days.includes(d)
        ? prev.days.filter((x) => x !== d)
        : [...prev.days, d].sort((a, b) => a - b),
    }));
  };

  const handleAddDoctor = async (e) => {
    e.preventDefault();
    setBanner(null);
    if (!docForm.days.length) {
      setBanner({ type: "error", text: "Select at least one shift day." });
      return;
    }
    try {
      const res = await apiFetch("/api/v2/staff/doctors", {
        method: "POST",
        body: JSON.stringify({
          full_name: docForm.full_name.trim(),
          email: docForm.email.trim().toLowerCase(),
          password: docForm.password,
          dept_id: Number(docForm.dept_id),
          license_no: docForm.license_no.trim(),
          qualification: docForm.qualification.trim(),
          payout_pct: Number(docForm.payout_pct),
          bio: docForm.bio.trim(),
          schedules: docForm.days.map((day_of_week) => ({
            day_of_week,
            start_time: docForm.start_time,
            end_time: docForm.end_time,
          })),
        }),
      });
      setBanner({
        type: "success",
        text: `Added doctor ${res.full_name} (ID #${res.doctor_id}, ${res.license_no}) with Argon2id login.`,
      });
      setDocForm((p) => ({
        ...p,
        full_name: "",
        email: "",
        password: "",
        license_no: "",
        qualification: "",
        bio: "",
      }));
      await loadCore();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleAddReceptionist = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch("/api/v2/staff/receptionists", {
        method: "POST",
        body: JSON.stringify({
          full_name: recForm.full_name.trim(),
          email: recForm.email.trim().toLowerCase(),
          password: recForm.password,
        }),
      });
      setBanner({ type: "success", text: `Added receptionist ${res.full_name} (User #${res.user_id}).` });
      setRecForm({ full_name: "", email: "", password: "" });
      await loadCore();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleToggleUser = async (u) => {
    setBanner(null);
    try {
      await apiFetch(`/api/v2/staff/users/${u.user_id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      await loadCore();
      setBanner({
        type: "success",
        text: `${u.full_name} is now ${!u.is_active ? "active" : "deactivated"}.`,
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBanner(null);
    try {
      await apiFetch(`/api/v2/staff/users/${resetTarget.user_id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ new_password: newPassword }),
      });
      setBanner({ type: "success", text: `Password reset for ${resetTarget.email}.` });
      setResetTarget(null);
      setNewPassword("");
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleAddLeave = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch("/api/v2/leaves", {
        method: "POST",
        body: JSON.stringify({
          doctor_id: isDoctor ? currentUser.user_id : Number(leaveForm.doctor_id),
          leave_date: leaveForm.leave_date,
          reason: leaveForm.reason.trim(),
        }),
      });
      setLeaveForm((p) => ({ ...p, reason: "" }));
      await loadLeaves();
      setBanner({ type: "success", text: "Leave date blocked. Slots are automatically hidden for that day." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleDeleteLeave = async (leaveId) => {
    try {
      await apiFetch(`/api/v2/leaves/${leaveId}`, { method: "DELETE" });
      await loadLeaves();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleAddMedicine = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      await apiFetch("/api/v2/medicines", {
        method: "POST",
        body: JSON.stringify({
          brand_name: medForm.brand_name.trim(),
          generic_name: medForm.generic_name.trim(),
          form: medForm.form.trim(),
          default_dosage: medForm.default_dosage.trim(),
          default_days: Number(medForm.default_days) || 5,
        }),
      });
      setMedForm({
        brand_name: "",
        generic_name: "",
        form: "Tablet",
        default_dosage: "1-0-1 after meal",
        default_days: "5",
      });
      await loadMedicines();
      setBanner({ type: "success", text: "Medicine added to autocomplete master catalog." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setBanner(null);
    try {
      const updated = await apiFetch("/api/v2/settings", {
        method: "PUT",
        body: JSON.stringify({
          clinic_name: settings.clinic_name,
          tagline: settings.tagline || "",
          address: settings.address || "",
          phone: settings.phone || "",
          email: settings.email || "",
          currency: settings.currency || "PKR",
          slot_minutes: Number(settings.slot_minutes),
          followup_free_days: Number(settings.followup_free_days),
          followup_discount_pct: Number(settings.followup_discount_pct),
          max_receptionist_discount_pct: Number(settings.max_receptionist_discount_pct),
          cancel_free_hours: Number(settings.cancel_free_hours),
          receipt_footer: settings.receipt_footer || "",
        }),
      });
      setSettings(updated);
      onBrandingUpdated?.(updated);
      setBanner({ type: "success", text: "Clinic branding & business rules updated live." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      {visibleTabs.length > 1 && (
        <div className="flex flex-wrap gap-1.5 rounded-2xl border border-[#cfe0d8]/80 bg-white p-2 shadow-sm">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setTab(t.id);
                  setBanner(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  tab === t.id
                    ? "bg-[#26453c] text-white"
                    : "text-slate-600 hover:bg-[#e4ede8]/70"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      )}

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
          <button onClick={() => setBanner(null)} className="ml-auto opacity-60 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* STAFF TAB */}
      {tab === "staff" && isAdmin && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <form
              onSubmit={handleAddDoctor}
              className="space-y-3 rounded-2xl border border-[#cfe0d8]/80 bg-white p-5 shadow-sm lg:col-span-2"
            >
              <div className="flex items-center gap-2">
                <Stethoscope className="h-5 w-5 text-[#3d6b5e]" />
                <h3 className="text-sm font-bold text-slate-900">Add Doctor Account & Weekly Shifts</h3>
              </div>
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <input
                  required
                  placeholder="Full Name (e.g., Dr. Ayesha Khan)"
                  value={docForm.full_name}
                  onChange={(e) => setDocForm({ ...docForm, full_name: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <input
                  required
                  type="email"
                  placeholder="Email Address"
                  value={docForm.email}
                  onChange={(e) => setDocForm({ ...docForm, email: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Password (min 8 chars)"
                  value={docForm.password}
                  onChange={(e) => setDocForm({ ...docForm, password: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <select
                  value={docForm.dept_id}
                  onChange={(e) => setDocForm({ ...docForm, dept_id: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                >
                  {departments.map((d) => (
                    <option key={d.dept_id} value={d.dept_id}>
                      {d.name} ({formatPKR(d.consultation_fee)})
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="License No (e.g., PMC-90421-P)"
                  value={docForm.license_no}
                  onChange={(e) => setDocForm({ ...docForm, license_no: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <input
                  placeholder="Qualification (e.g., MBBS, FCPS)"
                  value={docForm.qualification}
                  onChange={(e) => setDocForm({ ...docForm, qualification: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  placeholder="Doctor Payout %"
                  value={docForm.payout_pct}
                  onChange={(e) => setDocForm({ ...docForm, payout_pct: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
                <input
                  placeholder="Short Bio (optional)"
                  value={docForm.bio}
                  onChange={(e) => setDocForm({ ...docForm, bio: e.target.value })}
                  className="rounded-lg border border-[#cfe0d8] px-3 py-2"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#cfe0d8]/80 bg-[#f2f6f4]/60 p-3 text-xs">
                {DAY_LABELS.map((l, idx) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => toggleDay(idx)}
                    className={`rounded-md border px-2.5 py-1 font-medium ${
                      docForm.days.includes(idx)
                        ? "border-[#3d6b5e] bg-[#3d6b5e] text-white"
                        : "border-[#cfe0d8] bg-white text-slate-600"
                    }`}
                  >
                    {l}
                  </button>
                ))}
                <input
                  type="time"
                  value={docForm.start_time}
                  onChange={(e) => setDocForm({ ...docForm, start_time: e.target.value })}
                  className="rounded-md border border-[#cfe0d8] bg-white px-2 py-1"
                />
                <span>to</span>
                <input
                  type="time"
                  value={docForm.end_time}
                  onChange={(e) => setDocForm({ ...docForm, end_time: e.target.value })}
                  className="rounded-md border border-[#cfe0d8] bg-white px-2 py-1"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-[#3d6b5e] px-4 py-2 text-xs font-bold text-white hover:bg-[#2f564b]"
              >
                Save Doctor & Shifts
              </button>
            </form>

            <form
              onSubmit={handleAddReceptionist}
              className="space-y-3 rounded-2xl border border-[#cfe0d8]/80 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center gap-2">
                <UserCog className="h-5 w-5 text-slate-800" />
                <h3 className="text-sm font-bold text-slate-900">Add Receptionist</h3>
              </div>
              <input
                required
                placeholder="Full Name"
                value={recForm.full_name}
                onChange={(e) => setRecForm({ ...recForm, full_name: e.target.value })}
                className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
              />
              <input
                required
                type="email"
                placeholder="Email Address"
                value={recForm.email}
                onChange={(e) => setRecForm({ ...recForm, email: e.target.value })}
                className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
              />
              <input
                required
                type="password"
                minLength={8}
                placeholder="Password (min 8 chars)"
                value={recForm.password}
                onChange={(e) => setRecForm({ ...recForm, password: e.target.value })}
                className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-[#26453c] py-2 text-xs font-bold text-white hover:bg-[#1f352e]"
              >
                Save Receptionist
              </button>
            </form>
          </div>

          <div className="rounded-2xl border border-[#cfe0d8]/80 bg-white shadow-sm">
            <div className="border-b border-[#cfe0d8]/80 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                All Staff Accounts ({staffUsers.length})
              </h3>
            </div>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#f2f6f4]/60 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Name / Email</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e4ede8]">
                  {staffUsers.map((u) => (
                    <tr key={u.user_id} className="hover:bg-[#f2f6f4]/60">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{u.full_name}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-2.5 capitalize text-slate-700">{u.role}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            u.is_active
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-red-200 bg-red-50 text-red-700"
                          }`}
                        >
                          {u.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          <button
                            onClick={() => {
                              setResetTarget(u);
                              setNewPassword("");
                            }}
                            className="inline-flex items-center gap-1 rounded border border-[#cfe0d8] px-2 py-1 text-slate-700 hover:bg-[#e4ede8]/70"
                          >
                            <KeyRound className="h-3 w-3" /> Reset PW
                          </button>
                          <button
                            onClick={() => handleToggleUser(u)}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 ${
                              u.is_active
                                ? "border-red-200 text-red-700 hover:bg-red-50"
                                : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                            }`}
                          >
                            <Power className="h-3 w-3" /> {u.is_active ? "Disable" : "Enable"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* LEAVES TAB */}
      {tab === "leaves" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={handleAddLeave}
            className="space-y-3 rounded-2xl border border-[#cfe0d8]/80 bg-white p-5 shadow-sm lg:col-span-4"
          >
            <h3 className="text-sm font-bold text-slate-900">Block Leave / Holiday Date</h3>
            {!isDoctor && (
              <select
                required
                value={leaveForm.doctor_id}
                onChange={(e) => setLeaveForm({ ...leaveForm, doctor_id: e.target.value })}
                className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
              >
                {doctors.map((d) => (
                  <option key={d.doctor_id} value={d.doctor_id}>
                    {d.full_name} — {d.department_name}
                  </option>
                ))}
              </select>
            )}
            <input
              required
              type="date"
              value={leaveForm.leave_date}
              onChange={(e) => setLeaveForm({ ...leaveForm, leave_date: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <input
              placeholder="Reason (e.g., Conference, Eid Holiday)"
              value={leaveForm.reason}
              onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-[#3d6b5e] py-2 text-xs font-bold text-white hover:bg-[#2f564b]"
            >
              Block Date
            </button>
          </form>

          <div className="rounded-2xl border border-[#cfe0d8]/80 bg-white shadow-sm lg:col-span-8">
            <div className="border-b border-[#cfe0d8]/80 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">Scheduled Leaves ({leaves.length})</h3>
            </div>
            <div className="divide-y divide-[#e4ede8] text-xs">
              {leaves.map((l) => (
                <div key={l.leave_id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {l.doctor_name} — <span className="font-mono text-[#2f564b]">{l.leave_date}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">{l.reason || "Unavailable"}</div>
                  </div>
                  <button
                    onClick={() => handleDeleteLeave(l.leave_id)}
                    className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              {!leaves.length && (
                <p className="p-6 text-center text-slate-400">No leave dates blocked.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MEDICINES TAB */}
      {tab === "medicines" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={handleAddMedicine}
            className="space-y-3 rounded-2xl border border-[#cfe0d8]/80 bg-white p-5 shadow-sm lg:col-span-4"
          >
            <h3 className="text-sm font-bold text-slate-900">Add Medicine to Catalog</h3>
            <input
              required
              placeholder="Brand Name (e.g., Augmentin 625mg)"
              value={medForm.brand_name}
              onChange={(e) => setMedForm({ ...medForm, brand_name: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <input
              placeholder="Generic Name (optional)"
              value={medForm.generic_name}
              onChange={(e) => setMedForm({ ...medForm, generic_name: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <select
              value={medForm.form}
              onChange={(e) => setMedForm({ ...medForm, form: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            >
              {["Tablet", "Capsule", "Syrup", "Injection", "Inhaler", "Drops", "Cream", "Sachet", "Softgel"].map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
            <input
              required
              placeholder="Default Dosage (e.g., 1-0-1 after meal)"
              value={medForm.default_dosage}
              onChange={(e) => setMedForm({ ...medForm, default_dosage: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <input
              required
              type="number"
              min="1"
              max="365"
              placeholder="Default Days"
              value={medForm.default_days}
              onChange={(e) => setMedForm({ ...medForm, default_days: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[#3d6b5e] py-2 text-xs font-bold text-white hover:bg-[#2f564b]"
            >
              <Plus className="h-3.5 w-3.5" /> Add Medicine
            </button>
          </form>

          <div className="rounded-2xl border border-[#cfe0d8]/80 bg-white shadow-sm lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cfe0d8]/80 px-5 py-3">
              <h3 className="text-sm font-bold text-slate-900">
                Medicine Master ({medicines.length})
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadMedicines(medSearch);
                }}
                className="relative"
              >
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  placeholder="Search brand or generic..."
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                  className="rounded-lg border border-[#cfe0d8] py-1.5 pl-8 pr-3 text-xs"
                />
              </form>
            </div>
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[#f2f6f4]/60 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Brand</th>
                    <th className="px-4 py-2.5">Generic</th>
                    <th className="px-4 py-2.5">Form</th>
                    <th className="px-4 py-2.5">Default Rx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e4ede8]">
                  {medicines.map((m) => (
                    <tr key={m.medicine_id} className="hover:bg-[#f2f6f4]/60">
                      <td className="px-4 py-2 font-semibold text-slate-900">{m.brand_name}</td>
                      <td className="px-4 py-2 text-slate-600">{m.generic_name || "—"}</td>
                      <td className="px-4 py-2 text-slate-600">{m.form}</td>
                      <td className="px-4 py-2 text-slate-600">
                        {m.default_dosage} • {m.default_days}d
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {tab === "settings" && isAdmin && settings && (
        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 gap-4 rounded-2xl border border-[#cfe0d8]/80 bg-white p-6 shadow-sm sm:grid-cols-2"
        >
          <div className="sm:col-span-2">
            <h3 className="text-base font-bold text-slate-900">
              White-Label Clinic Branding & Business Rules
            </h3>
            <p className="text-xs text-slate-500">
              Changes apply instantly to Login, TV Board, Thermal Slips, A4 Prescriptions, and discount/follow-up rules.
            </p>
          </div>
          {[
            { k: "clinic_name", label: "Clinic Name" },
            { k: "tagline", label: "Tagline" },
            { k: "address", label: "Address" },
            { k: "phone", label: "Phone" },
            { k: "email", label: "Email" },
            { k: "currency", label: "Currency Code" },
            { k: "slot_minutes", label: "Default Slot Minutes", type: "number" },
            { k: "followup_free_days", label: "Follow-Up Window (Days)", type: "number" },
            { k: "followup_discount_pct", label: "Follow-Up Discount (%)", type: "number" },
            { k: "max_receptionist_discount_pct", label: "Max Receptionist Discount (%)", type: "number" },
            { k: "cancel_free_hours", label: "Free Cancel Window (Hours)", type: "number" },
          ].map((f) => (
            <div key={f.k}>
              <label className="mb-1 block text-xs font-semibold text-slate-700">{f.label}</label>
              <input
                type={f.type || "text"}
                value={settings[f.k] ?? ""}
                onChange={(e) => setSettings({ ...settings, [f.k]: e.target.value })}
                className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
              />
            </div>
          ))}
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-700">Receipt / Prescription Footer</label>
            <textarea
              rows={2}
              value={settings.receipt_footer ?? ""}
              onChange={(e) => setSettings({ ...settings, receipt_footer: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="rounded-xl bg-[#3d6b5e] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#2f564b]"
            >
              Save Clinic Settings
            </button>
          </div>
        </form>
      )}

      {/* AUDIT LOGS TAB */}
      {tab === "audit" && isAdmin && (
        <div className="rounded-2xl border border-[#cfe0d8]/80 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#cfe0d8]/80 px-5 py-3.5">
            <h3 className="text-sm font-bold text-slate-900">Immutable Audit Trail ({logs.length})</h3>
            <div className="flex items-center gap-2">
              <select
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                className="rounded-lg border border-[#cfe0d8] px-2.5 py-1.5 text-xs"
              >
                <option value="">All Entities</option>
                {["appointment", "invoice", "invoice_item", "payment", "refund", "medical_record", "user", "doctor", "patient", "clinic_settings", "z_report"].map((e) => (
                  <option key={e} value={e}>{e}</option>
                ))}
              </select>
              <button
                onClick={() => loadAuditLogs(entityFilter)}
                className="rounded-lg border border-[#cfe0d8] p-1.5 text-slate-700 hover:bg-[#f2f6f4]/60"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#f2f6f4]/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Payload</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e4ede8]">
                {logs.map((l) => (
                  <tr key={l.log_id} className="hover:bg-[#f2f6f4]/60">
                    <td className="px-4 py-2 whitespace-nowrap tabular-nums text-slate-500">
                      {formatDateTimePKT(l.created_at)}
                    </td>
                    <td className="px-4 py-2">
                      {l.actor_name ? (
                        <span className="font-medium text-slate-900">
                          {l.actor_name} <span className="text-[10px] text-slate-400">({l.actor_role})</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">DB Trigger</span>
                      )}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-slate-700">
                      {l.entity_type} #{l.entity_id || "—"}
                    </td>
                    <td className="px-4 py-2">
                      <span className="rounded bg-[#e4ede8]/70 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-800">
                        {l.action}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-2 font-mono text-[10px] text-slate-500">
                      {l.new_data ? JSON.stringify(l.new_data) : l.old_data ? JSON.stringify(l.old_data) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Admin Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#cfe0d8]/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Reset Password</h3>
              <button type="button" onClick={() => setResetTarget(null)} className="text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">{resetTarget.full_name} ({resetTarget.email})</p>
            <input
              required
              type="password"
              minLength={8}
              placeholder="New Password (min 8 chars)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-xs"
            />
            <button
              type="submit"
              className="w-full rounded-xl bg-[#26453c] py-2 text-xs font-bold text-white hover:bg-[#1f352e]"
            >
              Update Argon2id Password
            </button>
          </form>
        </div>
      )}
    </div>
  );
}