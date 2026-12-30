import React, { useEffect, useState } from "react";
import {
  Activity,
  LogIn,
  Eye,
  EyeOff,
  Tv,
  ShieldCheck,
  AlertTriangle,
  Clock,
  CalendarCheck2,
  Stethoscope,
  UserCog,
} from "lucide-react";
import { apiFetch } from "../api";

export default function LoginV2({ onAuthSuccess, onOpenTV }) {
  const [branding, setBranding] = useState({
    clinic_name: "City Care Clinic & Diagnostics",
    tagline: "Outpatient Consultation & Digital Prescription Center",
  });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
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
      if (data?.user?.role === "patient") {
        throw new Error("This portal is for clinic staff only (Admin, Receptionist, Doctor).");
      }
      onAuthSuccess(data);
    } catch (err) {
      setError(err.message || "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="clinic-bg-hero min-h-screen text-pink-900">
      <div className="mx-auto grid min-h-screen max-w-6xl grid-cols-1 items-center gap-8 px-4 py-10 lg:grid-cols-12">
        {/* Left brand showcase */}
        <div className="space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-3 rounded-2xl border border-pink-200 bg-white/80 shadow-sm backdrop-blur-sm px-4 py-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-pink-400 to-pink-600 text-white shadow-lg shadow-pink-500/30">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-pink-900">
                {branding.clinic_name}
              </div>
              <div className="text-xs text-pink-700">{branding.tagline}</div>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl font-extrabold tracking-tight text-pink-900 sm:text-4xl">
              Clinic & Appointment Scheduling System
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-pink-800/90">
              Internal staff workspace for receptionists, doctors, and clinic administrators—handling
              walk-in tokens, scheduled slots, vitals, digital prescriptions, billing, and daily Z-reports.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-pink-200/90 bg-white/75 shadow-sm backdrop-blur-sm p-3.5">
              <UserCog className="mb-2 h-4 w-4 text-pink-600" />
              <div className="text-xs font-semibold text-pink-900">Reception Desk</div>
              <div className="mt-0.5 text-[11px] text-pink-700/85">Register, book & print Rx</div>
            </div>
            <div className="rounded-xl border border-pink-200/90 bg-white/75 shadow-sm backdrop-blur-sm p-3.5">
              <Stethoscope className="mb-2 h-4 w-4 text-pink-600" />
              <div className="text-xs font-semibold text-pink-900">Doctor Desk</div>
              <div className="mt-0.5 text-[11px] text-pink-700/85">Diagnosis, meds & revisit</div>
            </div>
            <div className="rounded-xl border border-pink-200/90 bg-white/75 shadow-sm backdrop-blur-sm p-3.5">
              <CalendarCheck2 className="mb-2 h-4 w-4 text-pink-600" />
              <div className="text-xs font-semibold text-pink-900">Zero Double-Book</div>
              <div className="mt-0.5 text-[11px] text-pink-700/85">PostgreSQL btree_gist</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenTV}
            className="inline-flex items-center gap-2 rounded-xl border border-pink-300 bg-white/85 px-4 py-2.5 text-sm font-semibold text-pink-700 shadow-sm backdrop-blur-sm transition hover:bg-white"
          >
            <Tv className="h-4 w-4" /> Open Waiting Room TV Queue Board
          </button>
        </div>

        {/* Right staff login card */}
        <div className="rounded-2xl border border-pink-200 bg-white p-6 text-slate-900 shadow-xl shadow-pink-300/40 sm:p-8 lg:col-span-6">
          <div className="mb-5 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-pink-100 text-pink-600">
              <LogIn className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Clinic Staff Sign In</h2>
              <p className="text-xs text-slate-500">For Admin, Receptionist, and Doctor accounts</p>
            </div>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Staff Email</label>
              <input
                required
                type="email"
                autoComplete="email"
                placeholder="staff@clinic.pk"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-pink-200 px-3.5 py-2.5 text-sm focus:border-pink-500 focus:outline-none"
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
                  className="w-full rounded-xl border border-pink-200 py-2.5 pl-3.5 pr-10 text-sm focus:border-pink-500 focus:outline-none"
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
              className="w-full rounded-xl bg-gradient-to-r from-pink-600 to-pink-500 py-2.5 text-sm font-semibold text-white shadow-md shadow-pink-500/25 transition hover:from-pink-700 hover:to-pink-600 disabled:opacity-60"
            >
              {loading ? "Signing in…" : "Sign In to Clinic System"}
            </button>
          </form>

          <div className="mt-5 space-y-1.5 rounded-xl border border-pink-200 bg-pink-50/70 px-4 py-3 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <ShieldCheck className="h-3.5 w-3.5 text-pink-600" />
              Patients do not need an account
            </div>
            <p>
              Receptionists register walk-in and phone patients directly inside the Reception Desk,
              book their slot or token, and print their slips and prescriptions.
            </p>
            <div className="flex items-center gap-1.5 pt-1 text-slate-500">
              <Clock className="h-3 w-3" />
              New doctors and receptionists are added by the Admin under Staff & Admin.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}