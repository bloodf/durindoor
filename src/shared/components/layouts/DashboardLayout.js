"use client";

import { useEffect, useState } from "react";
import { useLocalPreference } from "@/shared/hooks/useLocalPreference.js";
import { usePathname } from "next/navigation";
import { useNotificationStore } from "@/store/notificationStore";
import Sidebar from "../Sidebar";
import Header from "../Header";
import Drawer from "@/shared/ui/components/Drawer.jsx";

const SIDEBAR_COLLAPSED_KEY = "durindoor.sidebar.collapsed";

function getToastStyle(type) {
  if (type === "success") {
    return {
      wrapper: "border-dd-success bg-dd-success-soft text-dd-success",
      icon: "check_circle",
    };
  }
  if (type === "error") {
    return {
      wrapper: "border-dd-danger bg-dd-danger-soft text-dd-danger",
      icon: "error",
    };
  }
  if (type === "warning") {
    return {
      wrapper: "border-dd-warning bg-dd-warning-soft text-dd-warning",
      icon: "warning",
    };
  }
  return {
    wrapper: "border-dd-info bg-dd-info-soft text-dd-info",
    icon: "info",
  };
}

export default function DashboardLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, saveCollapsed] = useLocalPreference(SIDEBAR_COLLAPSED_KEY);
  const sidebarCollapsed = collapsed === "1";
  const pathname = usePathname();
  const notifications = useNotificationStore((state) => state.notifications);
  const removeNotification = useNotificationStore((state) => state.removeNotification);

  useEffect(() => {
    const media = globalThis.matchMedia?.("(min-width: 1024px)");
    if (!media) return undefined;
    const closeOnDesktop = () => { if (media.matches) setSidebarOpen(false); };
    closeOnDesktop();
    media.addEventListener("change", closeOnDesktop);
    return () => media.removeEventListener("change", closeOnDesktop);
  }, []);

  const toggleSidebarCollapse = () => saveCollapsed(sidebarCollapsed ? "0" : "1");

  const playground = pathname === "/dashboard/playground";
  return (
    <div className="flex h-dvh w-full overflow-hidden bg-dd-bg">
      <div className="dashboard-sidebar-desktop shrink-0">
        <Sidebar collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebarCollapse} />
      </div>

      <Drawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        title="Navigation"
        width={320}
        className="lg:hidden"
      >
        {/* Bound the rail to the drawer body so its nav scrolls independently. */}
        <div className="h-full min-h-0 [&>aside]:h-full [&>aside]:min-h-0 [&>aside]:w-full">
          <Sidebar onClose={() => setSidebarOpen(false)} />
        </div>
      </Drawer>
      <main className="flex flex-col flex-1 h-full min-w-0 relative transition-colors duration-300 isolate">
        <Header key={pathname} onMenuClick={() => setSidebarOpen(true)} />
        {/* Keep feedback out of the scrolling page flow so a save never moves the next control. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 ms-auto flex max-h-[40dvh] max-w-sm flex-col gap-2 overflow-y-auto p-4 empty:hidden">
          {notifications.map((n) => {
            const style = getToastStyle(n.type);
            const urgent = n.type === "error";
            return (
              <div
                key={n.id}
                role={urgent ? "alert" : "status"}
                aria-live={urgent ? "assertive" : "polite"}
                className={`pointer-events-auto rounded-dd border px-3 py-2.5 shadow-dd-elevated ${style.wrapper}`}
              >
                <div className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-5">{style.icon}</span>
                  <div className="min-w-0 flex-1">
                    {n.title ? <p className="mb-0.5 text-xs font-semibold">{n.title}</p> : null}
                    <p className="text-xs whitespace-pre-wrap break-words">{n.message}</p>
                  </div>
                  {n.dismissible ? (
                    <button
                      type="button"
                      onClick={() => removeNotification(n.id)}
                      className="-me-2 -mt-2 flex min-h-11 min-w-11 items-center justify-center rounded-dd text-dd-muted outline-none transition-colors hover:text-dd-text focus-visible:shadow-dd-focus"
                      aria-label="Dismiss notification"
                    >
                      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
        <div
          data-dashboard-content
          tabIndex={0}
          role="region"
          aria-label="Page content"
          className={`min-h-0 min-w-0 flex-1 custom-scrollbar outline-none focus-visible:shadow-dd-focus ${playground ? "flex flex-col overflow-hidden" : "overflow-y-auto p-3.5 sm:p-5 xl:p-6"}`}
        >
          <div className={playground ? "flex h-full min-h-0 w-full flex-1 flex-col" : "mx-auto w-full min-w-0 max-w-7xl"}>{children}</div>
        </div>
      </main>
    </div>
  );
}
