import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  Stethoscope,
  Printer,
  Receipt,
  Users,
  BarChart2,
  CalendarOff,
  Pill,
  Settings,
  ShieldCheck,
} from "lucide-react";
import {
  apiFetch,
  clearStoredAuth,
  getStoredAuth,
  onAuthExpired,
  setStoredAuth,
} from "./api";
import LoginV2 from "./pages/LoginV2";
import WaitingRoomTV from "./pages/WaitingRoomTV";
import SidebarLayout from "./components/SidebarLayout";
import ReceptionDeskV2 from "./pages/ReceptionDeskV2";
import DoctorDeskV2 from "./pages/DoctorDeskV2";
import PrintQueueV2 from "./pages/PrintQueueV2";
import BillingDeskV2 from "./pages/BillingDeskV2";
import AdminSuiteV2 from "./pages/AdminSuiteV2";
import AnalyticsRbacV2 from "./pages/AnalyticsRbacV2";

const ID_TO_PATH = {
  reception: "/reception",
  doctor: "/doctor",
  print: "/print-queue",
  billing: "/billing",
  staff: "/staff",
  analytics: "/analytics",
  settings: "/settings",
  audit: "/audit",
  leaves: "/leaves",
  medicines: "/medicines",
};

const PATH_TO_ID = Object.fromEntries(
  Object.entries(ID_TO_PATH).map(([id, path]) => [path, id])
);

function normalizePath(pathname) {
  if (!pathname || pathname === "/") return "/";
  const trimmed = pathname.replace(/\/+$/, "").toLowerCase();
  return trimmed || "/";
}

function isTvLocation() {
  return (
    normalizePath(window.location.pathname) === "/tv" ||
    new URLSearchParams(window.location.search).get("view") === "tv"
  );
}

function navigateTo(path, replace = false) {
  const current = window.location.pathname + window.location.search;
  if (current === path) return;
  window.history[replace ? "replaceState" : "pushState"]({}, "", path);
}

function defaultRouteForRole(role) {
  if (role === "doctor") return "doctor";
  return "reception";
}

function allowedIdsForRole(role) {
  if (role === "patient") return ["reception"];
  if (role === "receptionist") return ["reception", "print", "billing"];
  if (role === "doctor") {
    return ["doctor", "reception", "leaves", "medicines", "analytics"];
  }
  if (role === "admin") {
    return [
      "reception",
      "doctor",
      "print",
      "billing",
      "staff",
      "analytics",
      "settings",
      "audit",
    ];
  }
  return [];
}

function resolveTabForPath(pathname, role) {
  const clean = normalizePath(pathname);
  const allowed = allowedIdsForRole(role);
  const fallback = defaultRouteForRole(role);
  if (clean === "/" || clean === "/login" || clean === "/dashboard") {
    return fallback;
  }
  const candidate = PATH_TO_ID[clean];
  if (candidate && allowed.includes(candidate)) return candidate;
  return fallback;
}

export default function App() {
  const [showTV, setShowTV] = useState(() => isTvLocation());
  const [session, setSession] = useState(() => getStoredAuth());
  const [activeId, setActiveId] = useState(() => {
    const auth = getStoredAuth();
    return resolveTabForPath(window.location.pathname, auth?.user?.role);
  });
  const [branding, setBranding] = useState({
    clinic_name: "DigiHealth",
    tagline: "Outpatient Consultation & Digital Prescription Center",
    currency: "PKR",
  });
  const [health, setHealth] = useState(null);
  const [badges, setBadges] = useState({ print: 0, doctor: 0 });

  const user = session?.user || null;
  const userRoleRef = useRef(user?.role || null);
  userRoleRef.current = user?.role || null;
  const pendingPathRef = useRef(null);

  useEffect(() => {
    if (isTvLocation()) {
      if (normalizePath(window.location.pathname) !== "/tv") {
        navigateTo("/tv", true);
      }
      return;
    }
    const clean = normalizePath(window.location.pathname);
    if (!userRoleRef.current) {
      if (clean !== "/" && clean !== "/login") {
        pendingPathRef.current = clean;
        navigateTo("/login", true);
      }
      return;
    }
    const target = resolveTabForPath(clean, userRoleRef.current);
    setActiveId(target);
    navigateTo(ID_TO_PATH[target], true);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      if (isTvLocation()) {
        setShowTV(true);
        return;
      }
      setShowTV(false);
      const clean = normalizePath(window.location.pathname);
      if (!userRoleRef.current) {
        if (clean !== "/" && clean !== "/login") {
          pendingPathRef.current = clean;
          navigateTo("/login", true);
        }
        return;
      }
      const next = resolveTabForPath(clean, userRoleRef.current);
      setActiveId(next);
      if (clean !== ID_TO_PATH[next]) {
        navigateTo(ID_TO_PATH[next], true);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    onAuthExpired(() => {
      const currentClean = normalizePath(window.location.pathname);
      setSession(null);
      if (!isTvLocation() && currentClean !== "/" && currentClean !== "/login") {
        pendingPathRef.current = currentClean;
        navigateTo("/login", true);
      }
    });
    apiFetch("/api/v2/public/branding")
      .then((b) => setBranding((prev) => ({ ...prev, ...b })))
      .catch(() => {});
  }, []);

  const refreshMeta = () => {
    apiFetch("/api/health")
      .then(setHealth)
      .catch(() => setHealth({ status: "error" }));

    apiFetch("/api/v2/meta/badges")
      .then((res) =>
        setBadges({ print: res?.print || 0, doctor: res?.doctor || 0 })
      )
      .catch(() => {});
  };

  useEffect(() => {
    if (!session?.access_token) return;
    let cancelled = false;
    apiFetch("/api/v2/auth/me")
      .then((res) => {
        if (cancelled) return;
        if (res?.user) {
          setSession((prev) => {
            if (!prev) return prev;
            const next = { ...prev, user: res.user };
            setStoredAuth(next);
            return next;
          });
          if (!isTvLocation()) {
            const target = resolveTabForPath(
              window.location.pathname,
              res.user.role
            );
            setActiveId(target);
            navigateTo(ID_TO_PATH[target], true);
          }
        }
      })
      .catch(() => {
        if (cancelled) return;
        const currentClean = normalizePath(window.location.pathname);
        clearStoredAuth();
        setSession(null);
        if (!isTvLocation()) {
          if (currentClean !== "/" && currentClean !== "/login") {
            pendingPathRef.current = currentClean;
          }
          navigateTo("/login", true);
        }
      });
    refreshMeta();
    return () => {
      cancelled = true;
    };
  }, [session?.access_token]);

  const navItems = useMemo(() => {
    if (!user?.role) return [];
    const r = user.role;
    let raw = [];
    if (r === "patient") {
      raw = [
        {
          id: "reception",
          label: "Book Appointment",
          subtitle: "Open slots, follow-ups & visit history",
          icon: CalendarDays,
        },
      ];
    } else if (r === "receptionist") {
      raw = [
        {
          id: "reception",
          label: "Reception Desk",
          subtitle: "Scheduled bookings, walk-in tokens & vitals",
          icon: CalendarDays,
        },
        {
          id: "print",
          label: "Print Prescriptions",
          subtitle: "A4/A5 Rx handover & duplicate tracking",
          icon: Printer,
          badge: badges.print,
        },
        {
          id: "billing",
          label: "Billing & Z-Report",
          subtitle: "Split payments & daily cash closing",
          icon: Receipt,
        },
      ];
    } else if (r === "doctor") {
      raw = [
        {
          id: "doctor",
          label: "My Patients & Rx",
          subtitle: "Identity verify, history, meds, tests & revisit",
          icon: Stethoscope,
          badge: badges.doctor,
        },
        {
          id: "reception",
          label: "Schedule View",
          subtitle: "Appointments & slot availability",
          icon: CalendarDays,
        },
        {
          id: "leaves",
          label: "My Leaves",
          subtitle: "Block dates to hide booking slots",
          icon: CalendarOff,
        },
        {
          id: "medicines",
          label: "Medicine Catalog",
          subtitle: "Master Rx autocomplete database",
          icon: Pill,
        },
        {
          id: "analytics",
          label: "Analytics & RBAC Lab",
          subtitle: "Department KPIs & PostgreSQL 42501 proof",
          icon: BarChart2,
        },
      ];
    } else {
      raw = [
        {
          id: "reception",
          label: "Reception Desk",
          subtitle: "Bookings, walk-in tokens, vitals & conflict lab",
          icon: CalendarDays,
        },
        {
          id: "doctor",
          label: "Doctor Desk",
          subtitle: "Consultation queue & digital prescriptions",
          icon: Stethoscope,
        },
        {
          id: "print",
          label: "Print Prescriptions",
          subtitle: "Handover queue & duplicate watermark",
          icon: Printer,
          badge: badges.print,
        },
        {
          id: "billing",
          label: "Billing & Z-Report",
          subtitle: "Itemized billing, refunds, voids & shift closing",
          icon: Receipt,
        },
        {
          id: "staff",
          label: "Staff & Admin",
          subtitle: "Doctors, receptionists, leaves, meds, settings & audits",
          icon: Users,
        },
        {
          id: "analytics",
          label: "Analytics & RBAC Lab",
          subtitle: "KPIs, payouts & live PostgreSQL RBAC",
          icon: BarChart2,
        },
        {
          id: "settings",
          label: "Clinic Settings",
          subtitle: "White-label branding & business rules",
          icon: Settings,
        },
        {
          id: "audit",
          label: "Audit Logs",
          subtitle: "Immutable database & user action trail",
          icon: ShieldCheck,
        },
      ];
    }
    return raw.map((item) => ({ ...item, path: ID_TO_PATH[item.id] }));
  }, [user?.role, badges.print, badges.doctor]);

  const handleSelectTab = (id) => {
    setActiveId(id);
    const path = ID_TO_PATH[id];
    if (path) navigateTo(path);
  };

  const handleOpenTV = () => {
    navigateTo("/tv");
    setShowTV(true);
  };

  const handleCloseTV = () => {
    setShowTV(false);
    if (!userRoleRef.current) {
      navigateTo("/", true);
      return;
    }
    const target = allowedIdsForRole(userRoleRef.current).includes(activeId)
      ? activeId
      : defaultRouteForRole(userRoleRef.current);
    setActiveId(target);
    navigateTo(ID_TO_PATH[target], true);
  };

  const handleAuthSuccess = (data) => {
    setStoredAuth(data);
    setSession(data);
    const intended = pendingPathRef.current;
    pendingPathRef.current = null;
    const target = resolveTabForPath(intended || "/", data.user.role);
    setActiveId(target);
    navigateTo(ID_TO_PATH[target], true);
  };

  const handleLogout = () => {
    clearStoredAuth();
    setSession(null);
    setShowTV(false);
    pendingPathRef.current = null;
    navigateTo("/", true);
  };

  if (showTV) {
    return <WaitingRoomTV onBack={handleCloseTV} />;
  }

  if (!user) {
    return (
      <LoginV2
        onAuthSuccess={handleAuthSuccess}
        onOpenTV={handleOpenTV}
      />
    );
  }

  return (
    <SidebarLayout
      branding={branding}
      user={user}
      health={health}
      navItems={navItems}
      activeId={activeId}
      onSelect={handleSelectTab}
      onLogout={handleLogout}
      onOpenTV={handleOpenTV}
    >
      {activeId === "reception" && (
        <ReceptionDeskV2
          currentUser={user}
          branding={branding}
          onDataChanged={refreshMeta}
        />
      )}
      {activeId === "doctor" && (
        <DoctorDeskV2 currentUser={user} onDataChanged={refreshMeta} />
      )}
      {activeId === "print" && (
        <PrintQueueV2
          currentUser={user}
          branding={branding}
          onDataChanged={refreshMeta}
        />
      )}
      {activeId === "billing" && (
        <BillingDeskV2
          currentUser={user}
          branding={branding}
          onDataChanged={refreshMeta}
        />
      )}
      {activeId === "staff" && (
        <AdminSuiteV2
          currentUser={user}
          allowedTabs={["staff", "leaves", "medicines", "settings", "audit"]}
          initialTab="staff"
          onBrandingUpdated={setBranding}
        />
      )}
      {activeId === "leaves" && (
        <AdminSuiteV2
          currentUser={user}
          allowedTabs={["leaves"]}
          initialTab="leaves"
        />
      )}
      {activeId === "medicines" && (
        <AdminSuiteV2
          currentUser={user}
          allowedTabs={["medicines"]}
          initialTab="medicines"
        />
      )}
      {activeId === "settings" && (
        <AdminSuiteV2
          currentUser={user}
          allowedTabs={["settings"]}
          initialTab="settings"
          onBrandingUpdated={setBranding}
        />
      )}
      {activeId === "audit" && (
        <AdminSuiteV2
          currentUser={user}
          allowedTabs={["audit"]}
          initialTab="audit"
        />
      )}
      {activeId === "analytics" && (
        <AnalyticsRbacV2 currentUser={user} branding={branding} />
      )}
    </SidebarLayout>
  );
}