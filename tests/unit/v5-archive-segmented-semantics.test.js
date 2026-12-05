// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { getByRole, getRoles } from "@testing-library/dom";
import { ConnectionForm } from "../../src/shared/ui/v5/Forms.jsx";
import Dashboard from "../../src/shared/ui/v5/Dashboard.jsx";

/**
 * Regression cover for the archive v5 prototype segmented controls.
 *
 * Both segments shipped as a bare <div> carrying aria-label. A generic div has
 * no role that supports author naming, so axe's aria-prohibited-attr rule
 * reports the container as an incomplete standards failure (the connection
 * form "Testing" story and the dashboard "Edit and save widget" story). The
 * producer now declares role="group" on the container, which keeps the
 * visible label and the aria-pressed toggles while making the grouping
 * accessible.
 *
 * These assertions read the rendered DOM: they look the groups up by their
 * computed role and accessible name, and they drive the real toggle buttons
 * to prove the interaction still updates component state.
 */

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let host;
let root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

async function render(element) {
  await act(async () => root.render(element));
  return host;
}

/** Every .v5-segmented container must expose a role that permits aria-label. */
function assertSegmentsAreNamedGroups(scope) {
  const segments = [...scope.querySelectorAll(".v5-segmented")];
  expect(segments.length).toBeGreaterThan(0);
  for (const segment of segments) {
    // A generic div may not carry aria-label; naming requires a role that
    // supports author naming, which is what the producer now declares.
    expect(segment.getAttribute("role")).toBe("group");
    expect(segment.getAttribute("aria-label")).toBeTruthy();
  }
  return segments;
}

it("groups the connection form authentication method under a named group", async () => {
  await render(React.createElement(ConnectionForm, { initialState: "testing" }));

  const group = getByRole(host, "group", { name: "Authentication method" });
  expect(group.className).toBe("v5-segmented");
  expect(group.getAttribute("aria-label")).toBe("Authentication method");
  expect(getRoles(host).group).toContain(group);
  assertSegmentsAreNamedGroups(host);
});

it("keeps the connection form toggles as pressed buttons inside the group", async () => {
  await render(React.createElement(ConnectionForm, {}));

  const group = getByRole(host, "group", { name: "Authentication method" });
  const apiKey = getByRole(group, "button", { name: "API key" });
  const oauth = getByRole(group, "button", { name: "OAuth preview" });
  expect(apiKey.getAttribute("aria-pressed")).toBe("true");
  expect(oauth.getAttribute("aria-pressed")).toBe("false");

  await act(async () => oauth.click());

  // The real toggle moved the pressed state and the selected method body.
  expect(oauth.getAttribute("aria-pressed")).toBe("true");
  expect(apiKey.getAttribute("aria-pressed")).toBe("false");
  expect(host.textContent).toContain("OAuth connection preview");

  await act(async () => apiKey.click());

  expect(apiKey.getAttribute("aria-pressed")).toBe("true");
  expect(oauth.getAttribute("aria-pressed")).toBe("false");
  expect(host.textContent).not.toContain("OAuth connection preview");
});

it("groups the dashboard usage period under a named group", async () => {
  await render(React.createElement(Dashboard, { onNotify: () => {} }));

  const group = getByRole(host, "group", { name: "Usage period" });
  expect(group.className).toBe("v5-segmented");
  expect(group.getAttribute("aria-label")).toBe("Usage period");
  expect(getRoles(host).group).toContain(group);
  assertSegmentsAreNamedGroups(host);
});

it("keeps the dashboard period toggles updating the rendered period", async () => {
  await render(React.createElement(Dashboard, { onNotify: () => {} }));

  const group = getByRole(host, "group", { name: "Usage period" });
  const day = getByRole(group, "button", { name: "24 hours" });
  const week = getByRole(group, "button", { name: "7 days" });
  const month = getByRole(group, "button", { name: "30 days" });
  expect(day.getAttribute("aria-pressed")).toBe("true");
  expect(week.getAttribute("aria-pressed")).toBe("false");
  expect(month.getAttribute("aria-pressed")).toBe("false");

  const summary = host.querySelector(".v5-summary-strip");
  expect(summary.textContent).toContain("18,432");

  await act(async () => week.click());

  // The real toggle moved the pressed state and the period-derived numbers.
  expect(week.getAttribute("aria-pressed")).toBe("true");
  expect(day.getAttribute("aria-pressed")).toBe("false");
  expect(month.getAttribute("aria-pressed")).toBe("false");
  expect(summary.textContent).toContain("73,728");
});
