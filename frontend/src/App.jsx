import React, { useEffect, useMemo, useState } from "react";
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

function defaultRouteForRole(role) {
  if (role === "doctor") return "doctor";
  return "reception";
}

export default function App() {
  const [showTV, setShowTV] = useState(
    () => new URLSearchParams(window.location.search).get("view") === "tv"
  );
  const [session, setSession] = useState(() => getStoredAuth());
  const [activeId, setActiveId] = useState(() =>
    defaultRouteForRole(getStoredAuth()?.user?.role)
  );
  const [branding, setBranding] = useState({
    clinic_name: "City Care Clinic & Diagnostics",
    tagline: "Outpatient Consultation & Digital Prescription Center",
    currency: "PKR",
  });
  const [health, setHealth] = useState(null);
  const [badges, setBadges] = useState({ print: 0, doctor: 0 });

  const user = session?.user || null;

  useEffect(() => {
    onAuthExpired(() => {
      setSession(null);
    });
    apiFetch("/api/v2/public/branding")
      .then((b) => setBranding((prev) => ({ ...prev, ...b })))
      .catch(() => {});
  }, []);

  const refreshMeta = () => {
    apiFetch("/api/health")
      .then(setHealth)
      .catch(() => setHealth({ status: "error" }));

    const role = getStoredAuth()?.user?.role;
    const uid = getStoredAuth()?.user?.user_id;
    if (role === "receptionist" || role === "admin") {
      apiFetch("/api/v2/workflow/print-queue?only_unprinted=true&limit=200")
        .then((rows) => setBadges((prev) => ({ ...prev, print: rows?.length || 0 })))
        .catch(() => {});
    }
    if (role === "doctor" && uid) {
      apiFetch(`/api/v2/workflow/doctor/${uid}/queue?limit=200`)
        .then((rows) =>
          setBadges((prev) => ({
            ...prev,
            doctor: (rows || []).filter((r) => r.status === "scheduled").length,
          }))
        )
        .catch(() => {});
    }
  };

  useEffect(() => {
    if (!session?.access_token) return;
    apiFetch("/api/v2/auth/me")
      .then((res) => {
        if (res?.user) {
          const next = { ...session, user: res.user };
          setStoredAuth(next);
          setSession(next);
        }
      })
      .catch(() => {
        clearStoredAuth();
        setSession(null);
      });
    refreshMeta();
  }, [session?.access_token]);

  const navItems = useMemo(() => {
    if (!user?.role) return [];
    const r = user.role;
    if (r === "patient") {
      return [
        {
          id: "reception",
          label: "Book Appointment",
          subtitle: "Open slots, follow-ups & visit history",
          icon: CalendarDays,
        },
      ];
    }
    if (r === "receptionist") {
      return [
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
    }
    if (r === "doctor") {
      return [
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
    }
    return [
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
  }, [user?.role, badges.print, badges.doctor]);

  const handleAuthSuccess = (data) => {
    setStoredAuth(data);
    setSession(data);
    setActiveId(defaultRouteForRole(data.user.role));
  };

  const handleLogout = () => {
    clearStoredAuth();
    setSession(null);
  };

  if (showTV) {
    return (
      <WaitingRoomTV
        onBack={() => {
          setShowTV(false);
          if (window.location.search.includes("view=tv")) {
            window.history.replaceState({}, "", window.location.pathname);
          }
        }}
      />
    );
  }

  if (!user) {
    return (
      <LoginV2
        onAuthSuccess={handleAuthSuccess}
        onOpenTV={() => setShowTV(true)}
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
      onSelect={setActiveId}
      onLogout={handleLogout}
      onOpenTV={() => setShowTV(true)}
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