import React, { useState } from "react";
import {
  Activity,
  Menu,
  X,
  LogOut,
  Tv,
  KeyRound,
  Database,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import { apiFetch, ROLE_META } from "../api";

export default function SidebarLayout({
  branding,
  user,
  health,
  navItems,
  activeId,
  onSelect,
  onLogout,
  onOpenTV,
  children,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ current_password: "", new_password: "", confirm: "" });
  const [pwMsg, setPwMsg] = useState(null);
  const [pwBusy, setPwBusy] = useState(false);

  const activeNav = navItems.find((n) => n.id === activeId) || navItems[0];
  const roleMeta = ROLE_META[user?.role] || ROLE_META.patient;
  const initials = (user?.full_name || "U")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwMsg(null);
    if (pwForm.new_password !== pwForm.confirm) {
      setPwMsg({ type: "error", text: "New passwords do not match." });
      return;
    }
    setPwBusy(true);
    try {
      await apiFetch("/api/v2/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: pwForm.current_password,
          new_password: pwForm.new_password,
        }),
      });
      setPwForm({ current_password: "", new_password: "", confirm: "" });
      setPwMsg({ type: "success", text: "Password updated successfully." });
    } catch (err) {
      setPwMsg({ type: "error", text: err.message });
    } finally {
      setPwBusy(false);
    }
  };

  const renderSidebarContent = (isMobile = false) => (
    <div className="clinic-bg-sidebar flex h-full flex-col border-r border-[#cfe0d8] text-[#1f352e]">
      <div className="flex items-center justify-between border-b border-[#adc7bb]/60 px-4 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#7aa393] to-[#3d6b5e] text-white shadow-md shadow-[#4e7d6f]/30">
            <Activity className="h-5 w-5" />
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-[#1f352e]">
                {branding?.clinic_name || "Clinic OS"}
              </div>
              <div className="truncate text-[10px] text-[#2f564b]">PostgreSQL 18.7 • v2.0</div>
            </div>
          )}
        </div>
        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-[#2f564b] hover:bg-white/60 hover:text-[#1f352e]"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-lg p-1 text-[#2f564b] hover:bg-white/60 hover:text-[#1f352e] lg:inline-flex"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          return (
            <a
              key={item.id}
              href={item.path || "#"}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSelect(item.id);
                setMobileOpen(false);
              }}
              title={collapsed && !isMobile ? item.label : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-[#3d6b5e] text-white shadow-md shadow-[#7aa393]/35"
                  : "text-[#1f352e]/80 hover:bg-white/65 hover:text-[#2f564b]"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {(!collapsed || isMobile) && (
                <>
                  <span className="truncate">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#2f564b] shadow-sm">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </a>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-[#adc7bb]/60 p-3">
        <button
          onClick={onOpenTV}
          className="flex w-full items-center gap-2.5 rounded-xl border border-[#adc7bb]/80 bg-white/80 px-3 py-2 text-xs font-semibold text-[#2f564b] shadow-sm hover:bg-white"
        >
          <Tv className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>TV Queue Board</span>}
        </button>

        <button
          onClick={() => {
            setPwMsg(null);
            setPwOpen(true);
            setMobileOpen(false);
          }}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[#1f352e]/80 hover:bg-white/65 hover:text-[#2f564b]"
        >
          <KeyRound className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Change Password</span>}
        </button>

        <div className="flex items-center gap-2.5 rounded-xl border border-[#cfe0d8]/80 bg-white/75 px-2.5 py-2 shadow-sm">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#3d6b5e] text-xs font-bold text-white">
            {initials}
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-[#1f352e]">{user?.full_name}</div>
              <div className="truncate text-[10px] text-[#2f564b]">{roleMeta.label}</div>
            </div>
          )}
          <button
            onClick={onLogout}
            title="Sign Out"
            className="rounded-lg p-1.5 text-[#2f564b] hover:bg-red-100 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f2f6f4]/70">
      {/* Desktop sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-all duration-200 lg:block ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72">{renderSidebarContent(true)}</div>
          <div className="flex-1 bg-[#cfe0d8]/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#cfe0d8]/80 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#cfe0d8] p-1.5 text-slate-700 hover:bg-[#e4ede8]/70 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-slate-900 sm:text-lg">
                {activeNav?.label || "Dashboard"}
              </h1>
              {activeNav?.subtitle && (
                <p className="text-[11px] text-slate-500">{activeNav.subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-[#cfe0d8] bg-[#f2f6f4]/70 px-3 py-1 text-xs sm:inline-flex">
              <Database className="h-3.5 w-3.5 text-[#3d6b5e]" />
              {health?.status === "ok" ? (
                <span className="font-medium text-emerald-700 tabular-nums">
                  Neon Live • {health.appointments_count.toLocaleString()} appts
                </span>
              ) : (
                <span className="text-slate-500">Connecting…</span>
              )}
            </span>
            <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${roleMeta.badge}`}>
              {roleMeta.label}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children}</main>
      </div>

      {/* Change Password Modal */}
      {pwOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#cfe0d8]/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handlePasswordChange}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Change Password</h3>
              <button
                type="button"
                onClick={() => setPwOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#e4ede8]/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {pwMsg && (
              <div
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                  pwMsg.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {pwMsg.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <AlertTriangle className="h-4 w-4" />
                )}
                <span>{pwMsg.text}</span>
              </div>
            )}
            <input
              required
              type="password"
              placeholder="Current Password"
              value={pwForm.current_password}
              onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="New Password (min 8 chars)"
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="Confirm New Password"
              value={pwForm.confirm}
              onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
              className="w-full rounded-lg border border-[#cfe0d8] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={pwBusy}
              className="w-full rounded-xl bg-[#3d6b5e] py-2.5 text-sm font-semibold text-white hover:bg-[#2f564b] disabled:opacity-60"
            >
              {pwBusy ? "Updating…" : "Update Password"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}