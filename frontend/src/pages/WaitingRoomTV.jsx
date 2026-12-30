import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowLeft,
  BellRing,
  Clock,
  Maximize2,
  Minimize2,
  RefreshCw,
} from "lucide-react";
import { apiFetch, formatTimePKT } from "../api";

export default function WaitingRoomTV({ onBack }) {
  const [board, setBoard] = useState({ clinic_name: "Clinic Waiting Lounge", updated_at: null, entries: [] });
  const [nowStr, setNowStr] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  const loadBoard = () => {
    apiFetch("/api/v2/public/queue-board")
      .then((data) => setBoard(data))
      .catch(() => {});
  };

  useEffect(() => {
    loadBoard();
    const poll = setInterval(loadBoard, 8000);
    const clock = setInterval(() => {
      setNowStr(
        new Date().toLocaleTimeString("en-PK", {
          timeZone: "Asia/Karachi",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: true,
        })
      );
    }, 1000);
    return () => {
      clearInterval(poll);
      clearInterval(clock);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const entries = board.entries || [];
  const inConsult = entries.filter((e) => e.queue_stage === "in_consultation");
  const waiting = entries.filter((e) => e.queue_stage === "waiting" || e.queue_stage === "booked");
  const readyPickup = entries.filter((e) => e.queue_stage === "ready_at_reception");

  return (
    <div className="clinic-bg-tv min-h-screen text-[#0f172a]">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#c4dcef] bg-white/85 shadow-sm backdrop-blur px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#14b8a6] to-[#0e7490] text-white shadow-lg shadow-[#0284c7]/30">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">{board.clinic_name}</h1>
            <p className="text-xs text-[#0369a1]">Live Token Queue Display • Privacy-Safe (Tokens Only)</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#c4dcef] bg-[#eef9ff] px-3.5 py-2 font-mono text-sm font-bold text-[#0369a1] tabular-nums">
            <Clock className="h-4 w-4" /> {nowStr || "—"}
          </div>
          <button
            onClick={loadBoard}
            className="rounded-lg border border-[#c4dcef] bg-white p-2 text-[#0369a1] hover:bg-[#eef9ff]"
            title="Refresh now"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            className="rounded-lg border border-[#c4dcef] bg-white p-2 text-[#0369a1] hover:bg-[#eef9ff]"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#c4dcef] bg-white px-3 py-2 text-xs font-semibold text-[#0369a1] hover:bg-[#eef9ff]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 p-6 lg:grid-cols-3">
        {/* Column 1: Now Calling */}
        <section className="rounded-2xl border border-emerald-200/90 bg-white/90 p-5 shadow-lg shadow-emerald-100/70 backdrop-blur-md">
          <div className="mb-4 flex items-center gap-2 text-emerald-700">
            <BellRing className="h-5 w-5 animate-pulse" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Now Calling</h2>
            <span className="ml-auto rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-bold">
              {inConsult.length}
            </span>
          </div>
          <div className="space-y-3">
            {inConsult.length === 0 ? (
              <p className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 p-6 text-center text-sm text-emerald-700">
                No active consultations at the moment.
              </p>
            ) : (
              inConsult.map((item) => (
                <div
                  key={item.appointment_id}
                  className="rounded-xl border border-emerald-300 bg-gradient-to-br from-emerald-50 via-teal-50/70 to-white p-4 shadow-md shadow-emerald-200/50 transition hover:scale-[1.01]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-3xl font-black tracking-wider text-emerald-700">
                      {item.token_display}
                    </span>
                    <span className="rounded-full bg-emerald-200/80 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-900">
                      In Room
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-slate-900">{item.doctor_name}</div>
                  <div className="text-xs text-emerald-700">{item.department_name}</div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 2: Waiting Lounge */}
        <section className="rounded-2xl border border-sky-200/90 bg-white/90 p-5 shadow-lg shadow-sky-100/70 backdrop-blur-md">
          <div className="mb-4 flex items-center gap-2 text-[#0369a1]">
            <Clock className="h-5 w-5" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Waiting Queue</h2>
            <span className="ml-auto rounded-full bg-[#dbeafe] text-[#1e40af] px-2.5 py-0.5 text-xs font-bold">
              {waiting.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {waiting.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#c4dcef] bg-[#eef9ff]/40 p-6 text-center text-sm text-[#0369a1]">
                Waiting lounge is currently clear.
              </p>
            ) : (
              waiting.map((item) => (
                <div
                  key={item.appointment_id}
                  className="flex items-center justify-between rounded-xl border border-[#c4dcef] bg-[#eef9ff]/70 px-4 py-3"
                >
                  <div>
                    <div className="font-mono text-xl font-black text-[#1e40af]">
                      {item.token_display}
                    </div>
                    <div className="text-xs text-[#0369a1]">
                      {item.doctor_name} • {item.department_name}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        item.visit_type === "emergency"
                          ? "bg-red-100 text-red-700"
                          : item.queue_stage === "waiting"
                          ? "bg-[#dbeafe] text-[#1e40af] text-sky-300"
                          : "border border-[#c4dcef] bg-white text-[#0369a1]"
                      }`}
                    >
                      {item.visit_type === "emergency"
                        ? "Emergency"
                        : item.queue_stage === "waiting"
                        ? "Checked In"
                        : "Booked"}
                    </span>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      {formatTimePKT(item.start_time)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 3: Ready at Reception */}
        <section className="rounded-2xl border border-amber-200 bg-white/85 shadow-sm p-5">
          <div className="mb-4 flex items-center gap-2 text-amber-700">
            <Activity className="h-5 w-5" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Collect Rx at Desk</h2>
            <span className="ml-auto rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-bold">
              {readyPickup.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {readyPickup.length === 0 ? (
              <p className="rounded-xl border border-dashed border-amber-200 bg-amber-50/40 p-6 text-center text-sm text-amber-700">
                No prescriptions waiting for pickup.
              </p>
            ) : (
              readyPickup.map((item) => (
                <div
                  key={item.appointment_id}
                  className="flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-4 py-3"
                >
                  <div>
                    <div className="font-mono text-2xl font-black text-amber-700">
                      {item.token_display}
                    </div>
                    <div className="text-xs text-slate-700">{item.doctor_name}</div>
                  </div>
                  <span className="rounded-full bg-amber-200/80 px-2.5 py-1 text-[11px] font-bold uppercase text-amber-900">
                    Reception
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}