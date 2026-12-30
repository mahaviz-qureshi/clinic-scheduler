import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  LogIn,
  Eye,
  EyeOff,
  Tv,
  ShieldCheck,
  AlertTriangle,
  CalendarCheck2,
  Stethoscope,
  UserCog,
  Receipt,
  Printer,
  Phone,
  MapPin,
  Mail,
  ArrowRight,
  Clock,
} from "lucide-react";
import { apiFetch } from "../api";

const HERO_IMAGE_SRC = "/clinic-hero.jpg";

export default function LoginV2({ onAuthSuccess, onOpenTV }) {
  const emailInputRef = useRef(null);
  const [branding, setBranding] = useState({
    clinic_name: "DigiHealth",
    tagline: "Modern care, gently delivered",
    address: "",
    phone: "",
    email: "",
  });
  const [imgFailed, setImgFailed] = useState(false);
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

  const scrollToSignIn = () => {
    const el = document.getElementById("staff-login");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => emailInputRef.current?.focus(), 350);
  };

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
    <div className="clinic-bg-hero min-h-screen text-slate-900">
      {/* Top White Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#c4dcef]/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#14b8a6] to-[#0e7490] text-white shadow-md shadow-[#7dd3fc]/60">
              <Activity className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold tracking-tight text-[#0f172a] sm:text-base">
                {branding.clinic_name}
              </div>
              <div className="hidden truncate text-[11px] text-[#0369a1]/80 sm:block">
                {branding.tagline}
              </div>
            </div>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-semibold text-[#0f172a]/80 md:flex">
            <a href="#workflow" className="transition hover:text-[#0e7490]">
              Clinic Workflow
            </a>
            <button
              type="button"
              onClick={onOpenTV}
              className="inline-flex items-center gap-1.5 transition hover:text-[#0e7490]"
            >
              <Tv className="h-3.5 w-3.5" /> TV Queue Board
            </button>
          </nav>

          <button
            type="button"
            onClick={scrollToSignIn}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0e7490] to-[#0284c7] px-4 py-2 text-xs font-semibold text-white shadow-md shadow-[#14b8a6]/40 transition hover:from-[#0369a1] hover:to-[#0e7490] sm:px-5"
          >
            <LogIn className="h-3.5 w-3.5" /> Staff Sign In
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-12 px-4 py-8 sm:px-6 sm:py-12">
        {/* Editorial Hero Section */}
        <section className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="space-y-5 lg:col-span-5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c4dcef] bg-white/90 px-3 py-1 text-[11px] font-semibold text-[#0369a1] shadow-sm">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0e7490]" />
              Outpatient Clinic Management System
            </span>

            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-[#0f172a] sm:text-4xl lg:text-[2.65rem]">
              Warm care at the desk. Organized visits for every patient.
            </h1>

            <p className="text-sm leading-relaxed text-[#0f172a]/75 sm:text-[15px]">
              One calm, unified workspace for receptionists, doctors, and clinic owners—handling
              scheduled appointments, walk-in tokens, vitals, digital prescriptions, billing, and
              daily cash closings.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={scrollToSignIn}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0e7490] to-[#0284c7] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#7dd3fc]/60 transition hover:from-[#0369a1] hover:to-[#0e7490]"
              >
                Open Staff Portal <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onOpenTV}
                className="inline-flex items-center gap-2 rounded-full border border-[#7dd3fc] bg-white/90 px-5 py-3 text-sm font-semibold text-[#0369a1] shadow-sm transition hover:bg-white"
              >
                <Tv className="h-4 w-4" /> Waiting Room TV
              </button>
            </div>

            {(branding.phone || branding.address) && (
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 pt-2 text-xs text-[#1e40af]/80">
                {branding.phone && (
                  <span className="inline-flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[#0e7490]" /> {branding.phone}
                  </span>
                )}
                {branding.address && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-[#0e7490]" /> {branding.address}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Right Framed Hero Photograph */}
          <div className="relative lg:col-span-7">
            <div className="overflow-hidden rounded-3xl border border-white/90 bg-gradient-to-br from-sky-200 via-white to-violet-200 p-2 shadow-2xl shadow-sky-300/40">
              {!imgFailed ? (
                <img
                  src={HERO_IMAGE_SRC}
                  alt="Smiling doctor speaking with a mother and young daughter in a sunlit modern clinic"
                  onError={() => setImgFailed(true)}
                  className="h-[300px] w-full rounded-2xl object-cover object-center sm:h-[400px] lg:h-[430px]"
                />
              ) : (
                <div className="flex h-[300px] w-full flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-[#eef9ff] to-[#c4dcef]/70 px-6 text-center sm:h-[400px]">
                  <Activity className="mb-3 h-10 w-10 text-[#0284c7]" />
                  <p className="text-sm font-semibold text-[#0f172a]">
                    Add your clinic banner at <code>frontend/public/clinic-hero.jpg</code>
                  </p>
                </div>
              )}
            </div>

            {/* Subtle floating pills anchored near bottom edges */}
            <div className="mt-3 flex flex-wrap gap-2.5 sm:mt-0 sm:pointer-events-none sm:absolute sm:bottom-5 sm:left-5 sm:right-5 sm:justify-between">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-[#dbeafe] bg-white/95 px-3.5 py-2 shadow-md backdrop-blur">
                <CalendarCheck2 className="h-4 w-4 text-teal-600" />
                <div className="leading-tight">
                  <div className="text-[11px] font-bold text-slate-900">Conflict-Free Slots</div>
                  <div className="text-[10px] text-slate-500">PostgreSQL btree_gist</div>
                </div>
              </div>
              <div className="inline-flex items-center gap-2 rounded-2xl border border-[#dbeafe] bg-white/95 px-3.5 py-2 shadow-md backdrop-blur">
                <Printer className="h-4 w-4 text-indigo-600" />
                <div className="leading-tight">
                  <div className="text-[11px] font-bold text-slate-900">A4/A5 Rx &amp; Thermal</div>
                  <div className="text-[10px] text-slate-500">Instant desk handover</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Desk Clinic Workflow Strip */}
        <section id="workflow" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            {
              icon: UserCog,
              title: "1. Reception & Check-In Pay",
              desc: "Register walk-ins or phone callers, record vitals, collect fees inline at check-in, and print combined 80mm token & receipt slips.",
              border: "border-sky-200/90",
              chip: "bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-md shadow-sky-300/50",
            },
            {
              icon: Stethoscope,
              title: "2. Doctor Consultation",
              desc: "Verify patient identity, review payment badges, allergies and past visits, autocomplete medicines, advise labs, and set follow-up dates.",
              border: "border-violet-200/90",
              chip: "bg-gradient-to-br from-violet-500 to-indigo-500 text-white shadow-md shadow-violet-300/50",
            },
            {
              icon: Receipt,
              title: "3. Rx Handover & Z-Report",
              desc: "Collect Cash, Card, JazzCash, or Easypaisa payments, hand over A4/A5 prescriptions with duplicate tracking, and close daily cash.",
              border: "border-emerald-200/90",
              chip: "bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-md shadow-emerald-300/50",
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className={`dg-card-hover rounded-2xl border ${card.border} bg-white/90 p-5 shadow-sm backdrop-blur-sm`}
              >
                <div className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${card.chip}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-bold text-[#0f172a]">{card.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{card.desc}</p>
              </div>
            );
          })}
        </section>

        {/* Integrated Staff-Only Sign In Card */}
        <section
          id="staff-login"
          className="overflow-hidden rounded-3xl border border-[#c4dcef] bg-white shadow-xl shadow-[#c4dcef]/50"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="flex flex-col justify-between bg-gradient-to-br from-sky-50 via-cyan-50/70 to-indigo-50/80 p-6 sm:p-8 lg:col-span-5">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#0369a1] shadow-sm">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#0e7490]" /> Role-Protected Staff Portal
                </span>
                <h2 className="text-2xl font-extrabold tracking-tight text-[#0f172a]">
                  Clinic Staff Sign In
                </h2>
                <p className="text-xs leading-relaxed text-[#0f172a]/75">
                  Sign in with your Admin, Receptionist, or Doctor credentials. Each role opens its
                  own dedicated workspace backed by Argon2id hashing and PostgreSQL RBAC.
                </p>
              </div>

              <div className="mt-6 space-y-2 rounded-2xl border border-[#c4dcef]/80 bg-white/80 p-4 text-[11px] text-slate-600">
                <div className="font-semibold text-[#0f172a]">Patients do not need accounts</div>
                <p>
                  Walk-in and scheduled patients are registered directly by the receptionist at the
                  front desk.
                </p>
                <div className="flex items-center gap-1.5 pt-1 text-[#0369a1]/80">
                  <Clock className="h-3.5 w-3.5" />
                  New staff accounts are managed under Staff &amp; Admin.
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-8 lg:col-span-7">
              {error && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Staff Email
                  </label>
                  <input
                    ref={emailInputRef}
                    required
                    type="email"
                    autoComplete="email"
                    placeholder="hello@digihealth.pk"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-[#c4dcef] bg-[#eef9ff]/30 px-4 py-2.5 text-sm text-slate-900 transition focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      required
                      type={showPw ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#c4dcef] bg-[#eef9ff]/30 py-2.5 pl-4 pr-10 text-sm text-slate-900 transition focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-3 top-2.5 text-[#14b8a6] hover:text-[#0369a1]"
                      aria-label="Toggle password visibility"
                    >
                      {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-gradient-to-r from-[#0e7490] to-[#0284c7] py-3 text-sm font-semibold text-white shadow-md shadow-[#7dd3fc]/60 transition hover:from-[#0369a1] hover:to-[#0e7490] disabled:opacity-60"
                >
                  {loading ? "Signing in…" : "Sign In to Clinic System"}
                </button>
              </form>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-[#c4dcef]/80 bg-white/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-[11px] text-[#1e40af]/80 sm:px-6">
          <div className="font-semibold text-[#0f172a]">{branding.clinic_name}</div>
          <div className="flex flex-wrap items-center gap-4">
            {branding.email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="h-3 w-3 text-[#0e7490]" /> {branding.email}
              </span>
            )}
            {branding.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3 text-[#0e7490]" /> {branding.phone}
              </span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}