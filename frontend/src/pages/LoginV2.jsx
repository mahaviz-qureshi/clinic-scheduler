import React, { useEffect, useState } from "react";
import {
  Activity,
  LogIn,
  UserPlus,
  Eye,
  EyeOff,
  Tv,
  ShieldCheck,
  AlertTriangle,
  Clock,
  CalendarCheck2,
} from "lucide-react";
import { apiFetch } from "../api";

export default function LoginV2({ onAuthSuccess, onOpenTV }) {
  const [branding, setBranding] = useState({
    clinic_name: "City Care Clinic & Diagnostics",
    tagline: "Outpatient Consultation & Digital Prescription Center",
  });
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);

  const [reg, setReg] = useState({
    full_name: "",
    email: "",
    password: "",
    dob: "2000-01-15",
    phone: "+92-300-1234567",
    gender: "male",
    blood_group: "O+",
    emergency_contact: "",
    allergies: "",
    chronic_conditions: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch("/api/v2/public/branding")
      .then((b) => setBranding((prev) => ({ ...prev, ...b })))
      .catch(() => {});
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch("/api/v2/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
      });
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch("/api/v2/auth/register", {
        method: "POST",
        body: JSON.stringify({
          full_name: reg.full_name.trim(),
          email: reg.email.trim().toLowerCase(),
          password: reg.password,
          dob: reg.dob,
          phone: reg.phone.trim(),
          gender: reg.gender || null,
          blood_group: reg.blood_group || null,
          emergency_contact: reg.emergency_contact.trim() || null,
          allergies: reg.allergies.trim() || null,
          chronic_conditions: reg.chronic_conditions.trim() || null,
        }),
      });
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message || "Registration failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto grid min-h-screen max-w-6xl grid-cols-1 items-center gap-8 px-4 py-10 lg:grid-cols-12">
        {/* Left brand showcase */}
        <div className="space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 px-4 py-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500 text-slate-950 shadow">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-white">
                {branding.clinic_name}
              </div>
              <div className="text-xs text-slate-400">{branding.tagline}</div>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Clinic Operating System for Reception, Doctors & Billing.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-400">
              End-to-end clinical workflow powered by Neon PostgreSQL 18.7 with{" "}
              <code className="text-teal-300">btree_gist</code> double-booking prevention,
              Argon2id/JWT authentication, daily queue tokens, itemized billing, and least-privilege RBAC.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <CalendarCheck2 className="mb-2 h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-white">Zero Double-Booking</div>
              <div className="mt-0.5 text-[11px] text-slate-400">PostgreSQL EXCLUDE constraints</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <Clock className="mb-2 h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-white">Daily Token & Rx Print</div>
              <div className="mt-0.5 text-[11px] text-slate-400">A4/A5 Rx & 80mm thermal slip</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
              <ShieldCheck className="mb-2 h-4 w-4 text-teal-400" />
              <div className="text-xs font-semibold text-white">Argon2id + RBAC</div>
              <div className="mt-0.5 text-[11px] text-slate-400">Server-enforced role guards</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenTV}
            className="inline-flex items-center gap-2 rounded-xl border border-teal-500/40 bg-teal-500/10 px-4 py-2.5 text-sm font-semibold text-teal-300 transition hover:bg-teal-500/20"
          >
            <Tv className="h-4 w-4" /> Open Waiting Room TV Queue Board
          </button>
        </div>

        {/* Right auth card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl sm:p-7 lg:col-span-6">
          <div className="mb-5 inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                mode === "login" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              <LogIn className="h-3.5 w-3.5" /> Staff / Patient Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                mode === "register" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" /> New Patient Sign Up
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {mode === "login" ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  placeholder="name@clinic.pk"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Password</label>
                <div className="relative">
                  <input
                    required
                    type={showPw ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-3.5 pr-10 text-sm focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
              >
                {loading ? "Authenticating…" : "Sign In"}
              </button>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600">
                Your workspace (Admin, Doctor, Receptionist, or Patient) is automatically assigned
                by the server after verifying your Argon2id password hash.
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Full Name</label>
                <input
                  required
                  value={reg.full_name}
                  onChange={(e) => setReg({ ...reg, full_name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
                <input
                  required
                  type="email"
                  value={reg.email}
                  onChange={(e) => setReg({ ...reg, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Password (min 8 chars)
                </label>
                <input
                  required
                  type="password"
                  minLength={8}
                  value={reg.password}
                  onChange={(e) => setReg({ ...reg, password: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Date of Birth</label>
                <input
                  required
                  type="date"
                  value={reg.dob}
                  onChange={(e) => setReg({ ...reg, dob: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                <input
                  required
                  value={reg.phone}
                  onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Gender</label>
                <select
                  value={reg.gender}
                  onChange={(e) => setReg({ ...reg, gender: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Blood Group</label>
                <select
                  value={reg.blood_group}
                  onChange={(e) => setReg({ ...reg, blood_group: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Known Allergies (optional)
                </label>
                <input
                  placeholder="e.g., Penicillin"
                  value={reg.allergies}
                  onChange={(e) => setReg({ ...reg, allergies: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Chronic Conditions (optional)
                </label>
                <input
                  placeholder="e.g., Diabetes, Asthma"
                  value={reg.chronic_conditions}
                  onChange={(e) => setReg({ ...reg, chronic_conditions: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="pt-1 sm:col-span-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
                >
                  {loading ? "Creating account…" : "Create Patient Account"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}