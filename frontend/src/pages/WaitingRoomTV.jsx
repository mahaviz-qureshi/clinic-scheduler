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
    <div className="clinic-bg-tv min-h-screen text-white">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 bg-[#260618]/80 backdrop-blur px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-pink-400 to-pink-600 text-white shadow-lg shadow-pink-500/30">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">{board.clinic_name}</h1>
            <p className="text-xs text-pink-200/75">Live Token Queue Display • Privacy-Safe (Tokens Only)</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-xl border border-pink-300/30 bg-white/10 px-3.5 py-2 font-mono text-sm font-bold text-pink-200 tabular-nums">
            <Clock className="h-4 w-4" /> {nowStr || "—"}
          </div>
          <button
            onClick={loadBoard}
            className="rounded-lg border border-pink-300/25 bg-white/10 p-2 text-slate-200 hover:bg-white/20"
            title="Refresh now"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            onClick={toggleFullscreen}
            className="rounded-lg border border-pink-300/25 bg-white/10 p-2 text-slate-200 hover:bg-white/20"
            title="Toggle fullscreen"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-pink-300/25 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-white/20"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back
          </button>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 p-6 lg:grid-cols-3">
        {/* Column 1: Now Calling */}
        <section className="rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-5">
          <div className="mb-4 flex items-center gap-2 text-emerald-400">
            <BellRing className="h-5 w-5" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Now Calling</h2>
            <span className="ml-auto rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold">
              {inConsult.length}
            </span>
          </div>
          <div className="space-y-3">
            {inConsult.length === 0 ? (
              <p className="rounded-xl border border-dashed border-emerald-800/60 p-6 text-center text-sm text-emerald-200/60">
                No active consultations at the moment.
              </p>
            ) : (
              inConsult.map((item) => (
                <div
                  key={item.appointment_id}
                  className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-3xl font-black tracking-wider text-emerald-300">
                      {item.token_display}
                    </span>
                    <span className="rounded-full bg-emerald-500/25 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-200">
                      In Room
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-white">{item.doctor_name}</div>
                  <div className="text-xs text-emerald-200/80">{item.department_name}</div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 2: Waiting Lounge */}
        <section className="rounded-2xl border border-pink-300/25 bg-white/5 backdrop-blur-sm p-5">
          <div className="mb-4 flex items-center gap-2 text-pink-300">
            <Clock className="h-5 w-5" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Waiting Queue</h2>
            <span className="ml-auto rounded-full bg-pink-500/25 px-2.5 py-0.5 text-xs font-bold">
              {waiting.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {waiting.length === 0 ? (
              <p className="rounded-xl border border-dashed border-pink-300/30 p-6 text-center text-sm text-pink-100/70">
                Waiting lounge is currently clear.
              </p>
            ) : (
              waiting.map((item) => (
                <div
                  key={item.appointment_id}
                  className="flex items-center justify-between rounded-xl border border-pink-300/20 bg-[#2b071c]/60 px-4 py-3"
                >
                  <div>
                    <div className="font-mono text-xl font-black text-white">
                      {item.token_display}
                    </div>
                    <div className="text-xs text-pink-200/75">
                      {item.doctor_name} • {item.department_name}
                    </div>
                  </div>
                  <div className="text-right">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                        item.visit_type === "emergency"
                          ? "bg-red-500/25 text-red-200"
                          : item.queue_stage === "waiting"
                          ? "bg-pink-500/25 text-sky-300"
                          : "bg-white/10 text-pink-100/75"
                      }`}
                    >
                      {item.visit_type === "emergency"
                        ? "Emergency"
                        : item.queue_stage === "waiting"
                        ? "Checked In"
                        : "Booked"}
                    </span>
                    <div className="mt-1 font-mono text-[11px] text-pink-200/60">
                      {formatTimePKT(item.start_time)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 3: Ready at Reception */}
        <section className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-5">
          <div className="mb-4 flex items-center gap-2 text-amber-400">
            <Activity className="h-5 w-5" />
            <h2 className="text-lg font-extrabold uppercase tracking-wide">Collect Rx at Desk</h2>
            <span className="ml-auto rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold">
              {readyPickup.length}
            </span>
          </div>
          <div className="space-y-2.5">
            {readyPickup.length === 0 ? (
              <p className="rounded-xl border border-dashed border-amber-900/60 p-6 text-center text-sm text-amber-200/60">
                No prescriptions waiting for pickup.
              </p>
            ) : (
              readyPickup.map((item) => (
                <div
                  key={item.appointment_id}
                  className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3"
                >
                  <div>
                    <div className="font-mono text-2xl font-black text-amber-300">
                      {item.token_display}
                    </div>
                    <div className="text-xs text-amber-100/80">{item.doctor_name}</div>
                  </div>
                  <span className="rounded-full bg-amber-500/25 px-2.5 py-1 text-[11px] font-bold uppercase text-amber-200">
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