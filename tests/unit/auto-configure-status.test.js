import { describe, expect, it } from "vitest";
import { serviceStatus } from "@/app/(dashboard)/dashboard/auto-configure/autoConfigureStatus.js";

describe("auto-configure status presentation", () => {
  it("distinguishes a planned install, pending settings, completed changes and failed starts", () => {
    expect(serviceStatus({ installed: false, running: false, wouldInstall: true, wouldChange: true }, true))
      .toEqual({ label: "Would install", variant: "warning" });
    expect(serviceStatus({ installed: true, running: null, wouldChange: true }, true))
      .toEqual({ label: "Would update", variant: "warning" });
    expect(serviceStatus({ installed: true, running: true, changed: true }, false))
      .toEqual({ label: "Updated", variant: "success" });
    expect(serviceStatus({ installed: true, running: false, changed: false }, false))
      .toEqual({ label: "Not running", variant: "warning" });
  });

  it("treats a reachable external service as available without a local install", () => {
    expect(serviceStatus({ installed: false, running: true, wouldChange: false }, true)).toEqual({
      label: "Up to date",
      variant: "success",
    });
  });

  it("keeps an absent service unavailable", () => {
    expect(serviceStatus({ installed: false, running: false, wouldChange: false }, true)).toEqual({
      label: "Unavailable",
      variant: "default",
    });
  });
});
