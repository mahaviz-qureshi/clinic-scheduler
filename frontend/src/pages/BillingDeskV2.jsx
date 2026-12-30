import React, { useEffect, useState } from "react";
import {
  Receipt,
  Search,
  RefreshCw,
  Plus,
  Trash2,
  CreditCard,
  RotateCcw,
  Ban,
  Printer,
  X,
  CheckCircle2,
  AlertTriangle,
  ClipboardCheck,
  Banknote,
} from "lucide-react";
import {
  apiFetch,
  formatDateTimePKT,
  formatPKR,
  PAYMENT_METHODS,
  todayPKT,
} from "../api";
import PrintSlipModal from "../components/PrintSlipModal";

const INV_BADGE = {
  paid: "border-emerald-200 bg-emerald-50 text-emerald-700",
  unpaid: "border-amber-200 bg-amber-50 text-amber-700",
  void: "border-[#c4dcef]/80 bg-[#dbeafe]/70 text-slate-500",
};

export default function BillingDeskV2({ currentUser, branding, onDataChanged }) {
  const isAdmin = currentUser?.role === "admin";
  const currency = branding?.currency || "PKR";

  const [tab, setTab] = useState("invoices"); // 'invoices' | 'zreport'
  const [banner, setBanner] = useState(null);

  // Invoices list
  const [invoices, setInvoices] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  // Invoice detail modal
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [itemForm, setItemForm] = useState({
    item_type: "procedure",
    description: "",
    quantity: "1",
    unit_price: "",
  });
  const [payForm, setPayForm] = useState({
    amount: "",
    method: "cash",
    reference_no: "",
  });
  const [refundForm, setRefundForm] = useState({
    amount: "",
    method: "cash",
    reason: "",
  });
  const [voidReason, setVoidReason] = useState("");
  const [slipData, setSlipData] = useState(null);

  // Z-Report state
  const [zDate, setZDate] = useState(todayPKT());
  const [zPreview, setZPreview] = useState(null);
  const [countedCash, setCountedCash] = useState("");
  const [zNotes, setZNotes] = useState("");

  const loadInvoices = async (st = statusFilter, q = search) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "80" });
      if (st) qs.set("status", st);
      if (q.trim()) qs.set("search", q.trim());
      const rows = await apiFetch(`/api/v2/billing/invoices?${qs.toString()}`);
      setInvoices(rows || []);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  };

  const loadInvoiceDetail = async (invoiceId) => {
    setBusy(true);
    try {
      const data = await apiFetch(`/api/v2/billing/invoices/${invoiceId}`);
      setDetail(data);
      setPayForm((prev) => ({
        ...prev,
        amount: data.balance_due > 0 ? String(data.balance_due) : "",
      }));
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const loadZPreview = async (d = zDate) => {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/v2/billing/z-report/preview?date=${d}`);
      setZPreview(data);
      setCountedCash(String(data.expected_cash ?? 0));
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "invoices") loadInvoices(statusFilter, search);
    else loadZPreview(zDate);
  }, [tab, statusFilter, zDate]);

  const handleAddItem = async (e) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${detail.invoice.invoice_id}/items`, {
        method: "POST",
        body: JSON.stringify({
          item_type: itemForm.item_type,
          description: itemForm.description.trim(),
          quantity: Math.max(1, Number(itemForm.quantity) || 1),
          unit_price: Number(itemForm.unit_price),
        }),
      });
      setItemForm({ item_type: "procedure", description: "", quantity: "1", unit_price: "" });
      await Promise.all([loadInvoiceDetail(detail.invoice.invoice_id), loadInvoices()]);
      onDataChanged?.();
      setBanner({ type: "success", text: "Line item added and invoice total recalculated." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (itemId) => {
    if (!detail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${detail.invoice.invoice_id}/items/${itemId}`, {
        method: "DELETE",
      });
      await Promise.all([loadInvoiceDetail(detail.invoice.invoice_id), loadInvoices()]);
      onDataChanged?.();
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleAddPayment = async (e) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${detail.invoice.invoice_id}/payments`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(payForm.amount),
          method: payForm.method,
          reference_no: payForm.reference_no.trim(),
        }),
      });
      setPayForm({ amount: "", method: "cash", reference_no: "" });
      await Promise.all([loadInvoiceDetail(detail.invoice.invoice_id), loadInvoices()]);
      onDataChanged?.();
      setBanner({ type: "success", text: "Payment recorded successfully." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async (e) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${detail.invoice.invoice_id}/refunds`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(refundForm.amount),
          method: refundForm.method,
          reason: refundForm.reason.trim(),
        }),
      });
      setRefundForm({ amount: "", method: "cash", reason: "" });
      await Promise.all([loadInvoiceDetail(detail.invoice.invoice_id), loadInvoices()]);
      onDataChanged?.();
      setBanner({ type: "success", text: "Refund recorded and logged." });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleVoid = async (e) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setBanner(null);
    try {
      await apiFetch(`/api/v2/billing/invoices/${detail.invoice.invoice_id}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: voidReason.trim() }),
      });
      setVoidReason("");
      await Promise.all([loadInvoiceDetail(detail.invoice.invoice_id), loadInvoices()]);
      onDataChanged?.();
      setBanner({ type: "success", text: `Invoice #${detail.invoice.invoice_id} voided.` });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const openPrintSlip = async (apptId) => {
    try {
      const slip = await apiFetch(`/api/v2/workflow/appointments/${apptId}/slip`);
      setSlipData(slip);
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    }
  };

  const handleCloseZReport = async (e) => {
    e.preventDefault();
    setBusy(true);
    setBanner(null);
    try {
      const closed = await apiFetch("/api/v2/billing/z-report/close", {
        method: "POST",
        body: JSON.stringify({
          closing_date: zDate,
          counted_cash: Number(countedCash),
          notes: zNotes.trim(),
        }),
      });
      setZNotes("");
      await loadZPreview(zDate);
      setBanner({
        type: "success",
        text: `Shift Z-Report #${closed.closing_id} saved. Cash variance: ${formatPKR(closed.cash_variance, currency)}.`,
      });
    } catch (err) {
      setBanner({ type: "error", text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const expectedCash = Number(zPreview?.expected_cash || 0);
  const liveVariance = Number(countedCash || 0) - expectedCash;

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c4dcef]/80 bg-white px-5 py-3.5 shadow-sm">
        <div className="inline-flex rounded-xl bg-[#dbeafe]/70 p-1 text-xs">
          <button
            onClick={() => setTab("invoices")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-semibold transition ${
              tab === "invoices" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            <Receipt className="h-3.5 w-3.5" /> Invoices & Split Payments
          </button>
          <button
            onClick={() => setTab("zreport")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 font-semibold transition ${
              tab === "zreport" ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" /> Daily Z-Report Closing
          </button>
        </div>

        {tab === "invoices" ? (
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadInvoices(statusFilter, search);
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                placeholder="Token, patient, or Invoice #"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="rounded-lg border border-[#c4dcef] py-1.5 pl-8 pr-2.5 text-xs"
              />
            </form>
            <div className="flex gap-1">
              {["", "unpaid", "paid", "void"].map((st) => (
                <button
                  key={st || "all"}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                    statusFilter === st ? "bg-[#1e40af] text-white" : "bg-[#dbeafe]/70 text-slate-600 hover:bg-[#c4dcef]/70"
                  }`}
                >
                  {st || "All"}
                </button>
              ))}
            </div>
            <button
              onClick={() => loadInvoices()}
              className="rounded-lg border border-[#c4dcef] bg-white p-1.5 text-slate-700 hover:bg-[#eef9ff]/60"
              title="Refresh"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={zDate}
              onChange={(e) => setZDate(e.target.value)}
              className="rounded-lg border border-[#c4dcef] px-3 py-1.5 text-xs"
            />
            <button
              onClick={() => loadZPreview(zDate)}
              className="rounded-lg border border-[#c4dcef] bg-white p-1.5 text-slate-700 hover:bg-[#eef9ff]/60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {banner && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${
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
          <button onClick={() => setBanner(null)} className="ml-auto opacity-60 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {tab === "invoices" ? (
        <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#eef9ff]/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice</th>
                  <th className="px-4 py-2.5">Token / Patient</th>
                  <th className="px-4 py-2.5">Doctor / Dept</th>
                  <th className="px-4 py-2.5">Total</th>
                  <th className="px-4 py-2.5">Paid / Balance</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#dbeafe]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      Loading invoices…
                    </td>
                  </tr>
                ) : invoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      No invoices found.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.invoice_id} className="hover:bg-[#eef9ff]/60">
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                        #{inv.invoice_id}
                        <div className="font-sans text-[10px] font-normal text-slate-400">
                          {formatDateTimePKT(inv.issued_at)}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{inv.patient_name}</div>
                        <div className="font-mono text-[10px] text-slate-500">{inv.token_display}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800">{inv.doctor_name}</div>
                        <div className="text-[10px] text-slate-500">{inv.department_name}</div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold tabular-nums text-slate-900">
                        {formatPKR(inv.amount, currency)}
                      </td>
                      <td className="px-4 py-2.5 tabular-nums">
                        <div className="text-emerald-700">Paid: {formatPKR(inv.paid_total, currency)}</div>
                        {Number(inv.balance_due) > 0 && (
                          <div className="font-semibold text-amber-700">
                            Due: {formatPKR(inv.balance_due, currency)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-semibold capitalize ${
                            INV_BADGE[inv.status] || ""
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => loadInvoiceDetail(inv.invoice_id)}
                          className="rounded-lg bg-[#1e40af] px-3 py-1.5 font-semibold text-white hover:bg-[#0f172a]"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Z-Report Summary KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              { label: "Cash Received", val: zPreview?.summary?.cash_received || 0, cls: "text-emerald-700" },
              { label: "Card / POS", val: zPreview?.summary?.card_received || 0, cls: "text-[#0369a1]" },
              { label: "Digital (Wallets/Bank)", val: zPreview?.summary?.digital_received || 0, cls: "text-[#4338ca]" },
              { label: "Total Refunded", val: zPreview?.summary?.total_refunded || 0, cls: "text-red-700" },
              { label: "Expected Cash Drawer", val: expectedCash, cls: "text-slate-900" },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl border border-[#c4dcef]/80 bg-white p-4 shadow-sm">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {k.label}
                </div>
                <div className={`mt-1 text-xl font-extrabold tabular-nums ${k.cls}`}>
                  {formatPKR(k.val, currency)}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Close Shift Form */}
            <form
              onSubmit={handleCloseZReport}
              className="space-y-4 rounded-2xl border border-[#c4dcef]/80 bg-white p-5 shadow-sm lg:col-span-5"
            >
              <div className="flex items-center gap-2">
                <Banknote className="h-5 w-5 text-[#0e7490]" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Close Shift ({zDate})</h3>
                  <p className="text-[11px] text-slate-500">
                    Reconcile physical cash drawer against ledger ({zPreview?.summary?.payment_count || 0} payments)
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Physical Counted Cash ({currency})
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-sm font-semibold tabular-nums"
                />
              </div>

              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  Math.abs(liveVariance) < 0.01
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : liveVariance < 0
                    ? "border-red-200 bg-red-50 text-red-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                Cash Variance: {liveVariance >= 0 ? "+" : ""}
                {formatPKR(liveVariance, currency)}{" "}
                {Math.abs(liveVariance) < 0.01
                  ? "(Balanced)"
                  : liveVariance < 0
                  ? "(Short)"
                  : "(Over)"}
              </div>

              <textarea
                rows={2}
                placeholder="Shift handover notes (optional)..."
                value={zNotes}
                onChange={(e) => setZNotes(e.target.value)}
                className="w-full rounded-lg border border-[#c4dcef] px-3 py-2 text-xs"
              />

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#0e7490] py-2.5 text-sm font-bold text-white hover:bg-[#0369a1] disabled:opacity-60"
              >
                {busy ? "Closing…" : "Submit Daily Z-Report"}
              </button>
            </form>

            {/* Recent Closings Table */}
            <div className="rounded-2xl border border-[#c4dcef]/80 bg-white shadow-sm lg:col-span-7">
              <div className="border-b border-[#c4dcef]/80 px-5 py-3.5">
                <h3 className="text-sm font-bold text-slate-900">Recent Shift Closings</h3>
              </div>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#eef9ff]/60 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2.5">Date / Staff</th>
                      <th className="px-4 py-2.5">Expected</th>
                      <th className="px-4 py-2.5">Counted</th>
                      <th className="px-4 py-2.5">Variance</th>
                      <th className="px-4 py-2.5">Card / Digital</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#dbeafe]">
                    {(zPreview?.recent_closings || []).map((c) => {
                      const v = Number(c.cash_variance || 0);
                      return (
                        <tr key={c.closing_id} className="hover:bg-[#eef9ff]/60">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-slate-900">{c.closing_date}</div>
                            <div className="text-[10px] text-slate-500">
                              {c.closed_by_name || "Staff"} • {formatDateTimePKT(c.closed_at)}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 tabular-nums">{formatPKR(c.expected_cash, currency)}</td>
                          <td className="px-4 py-2.5 font-semibold tabular-nums">
                            {formatPKR(c.counted_cash, currency)}
                          </td>
                          <td className={`px-4 py-2.5 font-bold tabular-nums ${v === 0 ? "text-emerald-700" : v < 0 ? "text-red-700" : "text-amber-700"}`}>
                            {v > 0 ? "+" : ""}
                            {formatPKR(v, currency)}
                          </td>
                          <td className="px-4 py-2.5 tabular-nums text-slate-600">
                            {formatPKR(c.card_total, currency)} / {formatPKR(c.digital_total, currency)}
                          </td>
                        </tr>
                      );
                    })}
                    {!(zPreview?.recent_closings || []).length && (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          No shift closings submitted yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Management Modal */}
      {detail && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#c4dcef]/60 backdrop-blur-sm p-4 sm:items-center">
          <div className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c4dcef]/80 bg-[#eef9ff]/60 px-5 py-3.5">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Invoice #{detail.invoice.invoice_id} — {detail.invoice.patient_name}
                </h3>
                <p className="text-xs text-slate-500">
                  {detail.invoice.token_display} • {detail.invoice.doctor_name} ({detail.invoice.department_name})
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openPrintSlip(detail.invoice.appointment_id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#c4dcef] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-[#dbeafe]/70"
                >
                  <Printer className="h-3.5 w-3.5" /> Receipt / Rx
                </button>
                <button onClick={() => setDetail(null)} className="rounded-lg p-1 text-slate-400 hover:bg-[#c4dcef]/70">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="max-h-[78vh] space-y-5 overflow-y-auto p-5 text-xs">
              {/* Totals Strip */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-[#eef9ff]/60 p-3">
                  <div className="text-[10px] uppercase text-slate-500">Total</div>
                  <div className="text-base font-extrabold tabular-nums">{formatPKR(detail.invoice.amount, currency)}</div>
                </div>
                <div className="rounded-xl bg-emerald-50 p-3">
                  <div className="text-[10px] uppercase text-emerald-700">Paid</div>
                  <div className="text-base font-extrabold tabular-nums text-emerald-800">{formatPKR(detail.paid_total, currency)}</div>
                </div>
                <div className="rounded-xl bg-red-50 p-3">
                  <div className="text-[10px] uppercase text-red-700">Refunded</div>
                  <div className="text-base font-extrabold tabular-nums text-red-800">{formatPKR(detail.refunded_total, currency)}</div>
                </div>
                <div className="rounded-xl bg-amber-50 p-3">
                  <div className="text-[10px] uppercase text-amber-700">Balance Due</div>
                  <div className="text-base font-extrabold tabular-nums text-amber-800">{formatPKR(detail.balance_due, currency)}</div>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2">
                <div className="font-bold uppercase tracking-wider text-slate-600">Line Items</div>
                <div className="overflow-hidden rounded-xl border border-[#c4dcef]/80">
                  <table className="w-full text-left">
                    <thead className="bg-[#eef9ff]/60 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Type</th>
                        <th className="px-3 py-2">Description</th>
                        <th className="px-3 py-2">Qty</th>
                        <th className="px-3 py-2">Unit</th>
                        <th className="px-3 py-2">Total</th>
                        <th className="px-3 py-2 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dbeafe]">
                      {(detail.items || []).map((it) => (
                        <tr key={it.item_id}>
                          <td className="px-3 py-2 capitalize text-slate-600">{it.item_type.replace("_", " ")}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{it.description}</td>
                          <td className="px-3 py-2 tabular-nums">{it.quantity}</td>
                          <td className="px-3 py-2 tabular-nums">{formatPKR(it.unit_price, currency)}</td>
                          <td className="px-3 py-2 font-semibold tabular-nums">{formatPKR(it.line_total, currency)}</td>
                          <td className="px-3 py-2 text-right">
                            {detail.invoice.status !== "void" && (isAdmin || it.item_type !== "consultation") && (
                              <button
                                onClick={() => handleDeleteItem(it.item_id)}
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {!(detail.items || []).length && (
                        <tr>
                          <td colSpan={6} className="px-3 py-3 text-center text-slate-400">
                            Flat consultation invoice (adding an item automatically itemizes the consultation fee).
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {detail.invoice.status !== "void" && (
                  <form onSubmit={handleAddItem} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <select
                      value={itemForm.item_type}
                      onChange={(e) => setItemForm({ ...itemForm, item_type: e.target.value })}
                      className="rounded-lg border border-[#c4dcef] px-2.5 py-1.5 sm:col-span-3"
                    >
                      <option value="procedure">Procedure</option>
                      <option value="lab_test">Lab Test</option>
                      <option value="discount">Discount</option>
                      <option value="tax">Tax</option>
                      <option value="misc">Misc Charge</option>
                    </select>
                    <input
                      required
                      placeholder="Description (e.g., ECG, Nebulizer)"
                      value={itemForm.description}
                      onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                      className="rounded-lg border border-[#c4dcef] px-2.5 py-1.5 sm:col-span-4"
                    />
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Qty"
                      value={itemForm.quantity}
                      onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })}
                      className="rounded-lg border border-[#c4dcef] px-2.5 py-1.5 sm:col-span-1"
                    />
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Amount"
                      value={itemForm.unit_price}
                      onChange={(e) => setItemForm({ ...itemForm, unit_price: e.target.value })}
                      className="rounded-lg border border-[#c4dcef] px-2.5 py-1.5 sm:col-span-2"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#1e40af] px-2.5 py-1.5 font-semibold text-white hover:bg-[#0f172a] sm:col-span-2"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </form>
                )}
              </div>

              {/* Payments */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-600">
                  <CreditCard className="h-3.5 w-3.5" /> Payments ({detail.payments?.length || 0})
                </div>
                {detail.payments?.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-[#c4dcef]/80 bg-[#eef9ff]/60 p-3">
                    {detail.payments.map((p) => (
                      <div key={p.payment_id} className="flex flex-wrap justify-between gap-2">
                        <span>
                          <strong className="uppercase">{p.method.replace("_", " ")}</strong>
                          {p.reference_no ? ` (${p.reference_no})` : ""} •{" "}
                          <span className="text-slate-500">
                            {p.received_by_name || "Staff"}, {formatDateTimePKT(p.received_at)}
                          </span>
                        </span>
                        <span className="font-bold tabular-nums text-emerald-700">
                          {formatPKR(p.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {detail.invoice.status !== "void" && Number(detail.balance_due) > 0 && (
                  <form onSubmit={handleAddPayment} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      max={detail.balance_due}
                      placeholder="Amount"
                      value={payForm.amount}
                      onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                      className="rounded-lg border border-emerald-300 px-2.5 py-1.5 sm:col-span-3"
                    />
                    <select
                      value={payForm.method}
                      onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}
                      className="rounded-lg border border-emerald-300 px-2.5 py-1.5 sm:col-span-3"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m.id} value={m.id}>{m.label}</option>
                      ))}
                    </select>
                    <input
                      placeholder="Txn Ref # (optional)"
                      value={payForm.reference_no}
                      onChange={(e) => setPayForm({ ...payForm, reference_no: e.target.value })}
                      className="rounded-lg border border-emerald-300 px-2.5 py-1.5 sm:col-span-4"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 sm:col-span-2"
                    >
                      Record Pay
                    </button>
                  </form>
                )}
              </div>

              {/* Admin-Only Refund & Void */}
              {isAdmin && (
                <div className="grid grid-cols-1 gap-4 border-t border-[#c4dcef]/80 pt-4 sm:grid-cols-2">
                  <form onSubmit={handleRefund} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                    <div className="flex items-center gap-1.5 font-bold text-amber-900">
                      <RotateCcw className="h-3.5 w-3.5" /> Issue Refund (Admin)
                    </div>
                    <div className="flex gap-2">
                      <input
                        required
                        type="number"
                        step="0.01"
                        min="1"
                        placeholder="Amount"
                        value={refundForm.amount}
                        onChange={(e) => setRefundForm({ ...refundForm, amount: e.target.value })}
                        className="w-1/2 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5"
                      />
                      <select
                        value={refundForm.method}
                        onChange={(e) => setRefundForm({ ...refundForm, method: e.target.value })}
                        className="w-1/2 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m.id} value={m.id}>{m.label}</option>
                        ))}
                      </select>
                    </div>
                    <input
                      required
                      minLength={3}
                      placeholder="Refund reason (required)"
                      value={refundForm.reason}
                      onChange={(e) => setRefundForm({ ...refundForm, reason: e.target.value })}
                      className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5"
                    />
                    <button
                      type="submit"
                      disabled={busy || Number(detail.net_paid) <= 0}
                      className="w-full rounded-lg bg-amber-600 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Approve Refund
                    </button>
                  </form>

                  <form onSubmit={handleVoid} className="space-y-2 rounded-xl border border-red-200 bg-red-50/60 p-3">
                    <div className="flex items-center gap-1.5 font-bold text-red-900">
                      <Ban className="h-3.5 w-3.5" /> Void Invoice (Admin)
                    </div>
                    <p className="text-[11px] text-red-700">
                      Only unpaid / zero-net-collected invoices can be voided (preserves audit trail).
                    </p>
                    <input
                      required
                      minLength={3}
                      placeholder="Void reason (required)"
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      className="w-full rounded-lg border border-red-300 bg-white px-2.5 py-1.5"
                    />
                    <button
                      type="submit"
                      disabled={busy || detail.invoice.status === "void" || Number(detail.net_paid) > 0}
                      className="w-full rounded-lg bg-red-600 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Void Invoice
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {slipData && (
        <PrintSlipModal
          slip={slipData}
          allowPayment
          onClose={() => setSlipData(null)}
          onUpdated={() => {
            if (detail) loadInvoiceDetail(detail.invoice.invoice_id);
            loadInvoices();
            onDataChanged?.();
          }}
        />
      )}
    </div>
  );
}