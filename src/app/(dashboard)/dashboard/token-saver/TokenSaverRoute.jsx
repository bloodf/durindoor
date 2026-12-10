"use client";

import TokenSaverDashboard from "@/shared/ui/v5/dashboards/TokenSaverDashboard.jsx";
import { TOKEN_SAVER_LAYOUT_KEY } from "@/shared/ui/v5/dashboards/model.js";
import TokenSaverClient from "./TokenSaverClient";

/** Token Saver monitoring dashboard; `view="settings"` renders compression settings. */
export default function TokenSaverRoute({ view = "overview" }) {
  if (view !== "settings") {
    return <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-6 p-4 sm:p-6"><TokenSaverDashboard persistLayout storageKey={TOKEN_SAVER_LAYOUT_KEY} savedNotice="Dashboard layout saved." /></div>;
  }
  return <TokenSaverClient view={view} />;
}
