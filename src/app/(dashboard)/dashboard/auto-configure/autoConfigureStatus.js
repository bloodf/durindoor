// Pure status classifier kept JSX-free so unit tests can import without
// running React. The dashboard imports the same function and feeds it
// service reports.
export function serviceStatus(svc, dryRun) {
  if (!svc) return { label: "Unknown", variant: "default" };
  // Change wins over absence: a dry-run can plan to install an absent service
  // (e.g. headroom installed:false, wouldInstall:true, wouldChange:true).
  if (dryRun && svc.wouldInstall) return { label: "Would install", variant: "warning" };
  if (dryRun && svc.wouldChange) return { label: "Would update", variant: "warning" };
  if (!dryRun && svc.changed) return { label: "Updated", variant: "success" };
  // A reachable external service (running:true, installed:false) counts as present
  // even without a local CLI binary. Headroom reports both; Firecrawl reports
  // detected/running; pxpipe reports installed/running.
  const present =
    svc.running === true ||
    (svc.detected !== false && svc.installed !== false);
  if (!present) return { label: "Unavailable", variant: "default" };
  // Installed but stopped (including a failed health check) needs attention.
  // A null running flag means no health check was attempted during preview.
  if (svc.running === false) return { label: "Not running", variant: "warning" };

  return { label: "Up to date", variant: "success" };
}
