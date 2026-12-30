const AUTH_KEY = "clinic_os_v2_auth";
let refreshPromise = null;
let authExpiredHandler = null;

export function onAuthExpired(handler) {
  authExpiredHandler = handler;
}

export function getStoredAuth() {
  try {
    const raw = sessionStorage.getItem(AUTH_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredAuth(payload) {
  if (!payload?.user) return;
  const session = {
    user: payload.user,
    access_token: payload.access_token || null,
    refresh_token: payload.refresh_token || null,
  };
  sessionStorage.setItem(AUTH_KEY, JSON.stringify(session));
}

export function clearStoredAuth() {
  sessionStorage.removeItem(AUTH_KEY);
  sessionStorage.removeItem("clinic_auth");
}

async function tryRefreshToken() {
  const session = getStoredAuth();
  if (!session?.refresh_token) return null;

  if (!refreshPromise) {
    refreshPromise = fetch("/api/v2/auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        setStoredAuth(data);
        return data.access_token || null;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch(path, options = {}, _retried = false) {
  const session = getStoredAuth();
  const isAuthEndpoint =
    path.startsWith("/api/v2/auth/login") ||
    path.startsWith("/api/v2/auth/register") ||
    path.startsWith("/api/v2/auth/refresh");

  const { headers, ...restOptions } = options;
  const authHeader =
    !isAuthEndpoint && session?.access_token
      ? { Authorization: `Bearer ${session.access_token}` }
      : {};

  const res = await fetch(path, {
    ...restOptions,
    headers: {
      "Content-Type": "application/json",
      ...authHeader,
      ...(headers || {}),
    },
  });

  if (res.status === 401 && !_retried && !isAuthEndpoint && session?.refresh_token) {
    const newAccess = await tryRefreshToken();
    if (newAccess) {
      return apiFetch(path, options, true);
    }
    clearStoredAuth();
    if (authExpiredHandler) authExpiredHandler();
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const err = new Error(data?.detail || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function formatPKR(value, currency = "PKR") {
  return `${currency} ${Number(value || 0).toLocaleString("en-PK", {
    maximumFractionDigits: 0,
  })}`;
}

export function formatDateTimePKT(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-PK", {
    timeZone: "Asia/Karachi",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatTimePKT(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-PK", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

export function formatPlainDate(dateStr) {
  if (!dateStr) return "—";
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-PK", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function todayPKT() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
}

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const VISIT_TYPE_META = {
  scheduled: { label: "Scheduled", cls: "bg-[#eef9ff] text-[#0369a1] border-[#c4dcef]" },
  walk_in: { label: "Walk-In", cls: "bg-[#eef2ff] text-[#4338ca] border-[#c7d2fe]" },
  follow_up: { label: "Follow-Up", cls: "bg-[#eef9ff] text-[#0369a1] border-[#c4dcef]" },
  emergency: { label: "Emergency", cls: "bg-red-50 text-red-700 border-red-200" },
};

export const PAYMENT_METHODS = [
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card / POS" },
  { id: "jazzcash", label: "JazzCash" },
  { id: "easypaisa", label: "Easypaisa" },
  { id: "bank_transfer", label: "Bank Transfer" },
];

export const ROLE_META = {
  admin: { label: "Admin / Owner", badge: "bg-[#1e40af] text-white border-[#0369a1]" },
  doctor: { label: "Doctor", badge: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  receptionist: { label: "Receptionist", badge: "bg-amber-50 text-amber-700 border-amber-200" },
  patient: { label: "Patient", badge: "bg-[#eef9ff] text-[#0369a1] border-[#c4dcef]" },
};