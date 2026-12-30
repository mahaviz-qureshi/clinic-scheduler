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

function getNavAccent(item, idx) {
  const key = `${item?.id || ""} ${item?.label || ""}`.toLowerCase();
  if (key.includes("recept") || key.includes("book")) return "text-sky-300";
  if (key.includes("doc") || key.includes("consult")) return "text-violet-300";
  if (key.includes("print") || key.includes("rx")) return "text-amber-300";
  if (key.includes("bill") || key.includes("pay")) return "text-emerald-300";
  if (key.includes("staff") || key.includes("user")) return "text-pink-300";
  if (key.includes("analyt") || key.includes("rbac")) return "text-cyan-300";
  if (key.includes("audit")) return "text-rose-300";
  if (key.includes("set")) return "text-indigo-300";
  if (key.includes("leave")) return "text-orange-300";
  if (key.includes("med")) return "text-teal-300";
  const ring = ["text-sky-300", "text-violet-300", "text-emerald-300", "text-amber-300", "text-pink-300", "text-cyan-300"];
  return ring[idx % ring.length];
}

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
    <div className="clinic-bg-sidebar flex h-full flex-col border-r border-white/10 text-slate-100 shadow-xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 via-cyan-500 to-indigo-500 text-white shadow-lg shadow-cyan-500/35 ring-1 ring-white/25">
            <Activity className="h-5 w-5" />
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">
                {branding?.clinic_name || "Clinic OS"}
              </div>
              <div className="truncate text-[10px] text-cyan-200/80">PostgreSQL 18.7 • v2.2</div>
            </div>
          )}
        </div>
        {isMobile ? (
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1 text-cyan-100/80 hover:bg-white/15 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            onClick={() => setCollapsed((v) => !v)}
            className="hidden rounded-lg p-1 text-cyan-100/80 hover:bg-white/15 hover:text-white lg:inline-flex"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item, idx) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          const accent = getNavAccent(item, idx);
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
              className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-gradient-to-r from-teal-500 via-cyan-500 to-sky-500 text-white shadow-lg shadow-cyan-500/30 ring-1 ring-white/25"
                  : "text-slate-200/85 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 transition-transform group-hover:scale-110 ${active ? "text-white drop-shadow-[0_0_6px_rgba(255,255,255,0.6)]" : accent}`} />
              {(!collapsed || isMobile) && (
                <>
                  <span className="truncate">{item.label}</span>
                  {item.badge > 0 && (
                    <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm ${active ? "bg-white text-sky-700" : "bg-amber-400/95 text-slate-950"}`}>
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </a>
          );
        })}
      </nav>

      <div className="space-y-2 border-t border-white/10 p-3">
        <button
          onClick={onOpenTV}
          className="flex w-full items-center gap-2.5 rounded-xl border border-cyan-300/35 bg-gradient-to-r from-cyan-500/20 to-indigo-500/25 px-3 py-2 text-xs font-semibold text-cyan-50 shadow-sm hover:from-cyan-500/30 hover:to-indigo-500/35"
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
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200/85 hover:bg-white/10 hover:text-white"
        >
          <KeyRound className="h-4 w-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Change Password</span>}
        </button>

        <div className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/10 px-2.5 py-2 shadow-sm backdrop-blur-sm">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-cyan-500 text-xs font-bold text-white shadow-sm">
            {initials}
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">{user?.full_name}</div>
              <div className="truncate text-[10px] text-cyan-200/85">{roleMeta.label}</div>
            </div>
          )}
          <button
            onClick={onLogout}
            title="Sign Out"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-500/25 hover:text-rose-200"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-transparent">
      {/* Desktop sidebar */}
      <aside
        className={`no-print hidden shrink-0 transition-all duration-300 ease-out lg:block ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72">{renderSidebarContent(true)}</div>
          <div className="flex-1 bg-[#c4dcef]/60 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#c4dcef]/70 bg-white/80 px-4 py-3 shadow-[0_4px_20px_-14px_rgba(14,116,144,0.28)] backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#c4dcef] p-1.5 text-slate-700 hover:bg-[#dbeafe]/70 lg:hidden"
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
            <span className="hidden items-center gap-1.5 rounded-full border border-[#c4dcef] bg-[#eef9ff]/70 px-3 py-1 text-xs sm:inline-flex">
              <Database className="h-3.5 w-3.5 text-[#0e7490]" />
              {health?.status === "ok" ? (
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 tabular-nums">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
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
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#c4dcef]/60 backdrop-blur-sm p-4">
          <form
            onSubmit={handlePasswordChange}
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Change Password</h3>
              <button
                type="button"
                onClick={() => setPwOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-[#dbeafe]/70"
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
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="New Password (min 8 chars)"
              value={pwForm.new_password}
              onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-sm"
            />
            <input
              required
              type="password"
              minLength={8}
              placeholder="Confirm New Password"
              value={pwForm.confirm}
              onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
              className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={pwBusy}
              className="w-full rounded-xl bg-[#0e7490] py-2.5 text-sm font-semibold text-white hover:bg-[#0369a1] disabled:opacity-60"
            >
              {pwBusy ? "Updating…" : "Update Password"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}