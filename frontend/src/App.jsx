import React, { useEffect, useState } from "react";
import { Activity, CalendarDays, Stethoscope, BarChart2, Database } from "lucide-react";
import { apiFetch } from "./api";
import BookingPortal from "./pages/BookingPortal";
import DoctorBilling from "./pages/DoctorBilling";
import AnalyticsRbac from "./pages/AnalyticsRbac";

const TABS = [
  { id: "booking", label: "Booking & Reception", icon: CalendarDays },
  { id: "clinical", label: "Doctor & Billing", icon: Stethoscope },
  { id: "analytics", label: "Analytics & RBAC Lab", icon: BarChart2 },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("booking");
  const [health, setHealth] = useState(null);

  const refreshHealth = () => {
    apiFetch("/api/health")
      .then(setHealth)
      .catch(() => setHealth({ status: "error" }));
  };

  useEffect(() => {
    refreshHealth();
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">
                Clinic & Appointment Scheduling System
              </h1>
              <p className="text-xs text-slate-500">
                PAF-IAST Database Systems • 3NF • btree_gist Concurrency • PL/pgSQL • RBAC
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
            <Database className="h-3.5 w-3.5 text-teal-600" />
            {health?.status === "ok" ? (
              <span className="font-medium text-emerald-700">
                Neon Connected • {health.appointments_count.toLocaleString()} appointments
              </span>
            ) : health?.status === "error" ? (
              <span className="font-medium text-red-600">API Disconnected</span>
            ) : (
              <span className="text-slate-500">Connecting…</span>
            )}
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl gap-1 px-4 sm:px-6">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "border-teal-600 text-teal-700"
                    : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "booking" && <BookingPortal onDataChanged={refreshHealth} />}
        {activeTab === "clinical" && <DoctorBilling onDataChanged={refreshHealth} />}
        {activeTab === "analytics" && <AnalyticsRbac />}
      </main>
    </div>
  );
}