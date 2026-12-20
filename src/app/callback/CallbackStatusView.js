"use client";

import { Card } from "@/shared/ui/components/Card.jsx";
import { LoginBrand } from "../login/LoginBrand.js";

const states = {
  processing: {
    icon: "progress_activity",
    color: "text-dd-accent motion-safe:animate-spin",
    title: "Processing…",
    message: "Please wait while we complete the authorization.",
  },
  success: {
    icon: "check_circle",
    color: "text-dd-success",
    title: "Authorization successful!",
    message: "This window will close automatically…",
  },
  error: {
    icon: "error",
    color: "text-dd-danger",
    title: "Authorization failed",
    message: "The provider rejected this login.",
  },
  manual: {
    icon: "info",
    color: "text-dd-warning",
    title: "Copy this URL",
    message: "Please copy the URL from the address bar and paste it in the application.",
  },
};

/** Keep callback parameters in the address bar, outside the rendered status. */
export function CallbackStatusView({ status = "processing", failureMessage = "" }) {
  const failed = status === "error";
  const state = status === "done" ? states.success : states[status] ?? states.manual;
  const message = status === "done" ? "You can close this tab now." : (failed && failureMessage) || state.message;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-dd-bg p-4">
      <Card padding="lg" className="w-full max-w-sm shadow-dd-raised [overflow-wrap:anywhere]">
        <LoginBrand />
        <div className="mt-5 flex items-start gap-2">
          <span aria-hidden="true" className={`material-symbols-outlined shrink-0 ${state.color}`}>{state.icon}</span>
          <h1 className="text-lg font-semibold leading-6 text-dd-text">{state.title}</h1>
        </div>
        <p role={failed ? "alert" : "status"} aria-atomic="true" className="mt-2 text-sm leading-relaxed text-dd-muted">
          {message}
        </p>
        {failed ? (
          <a className="mt-3 inline-flex min-h-11 items-center rounded-dd text-sm font-medium text-dd-accent underline underline-offset-4 focus-visible:shadow-dd-focus" href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/login`}>
            Return to sign in
          </a>
        ) : null}
      </Card>
    </main>
  );
}
