// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { getByRole, getRoles } from "@testing-library/dom";
import { ConnectionForm, SettingsForm } from "../../src/shared/ui/v5/Forms.jsx";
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
 * The settings form's .v5-tabs section switcher shipped with the same defect
 * and is repaired the same way, so it is covered here too: the grouping is
 * asserted, then the real section buttons are driven to prove switching,
 * draft retention and discard still work.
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

/** Every .v5-tabs section switcher must expose a role that permits aria-label. */
function assertTabStripsAreNamedGroups(scope) {
  const tabs = [...scope.querySelectorAll(".v5-tabs")];
  expect(tabs.length).toBeGreaterThan(0);
  for (const tab of tabs) {
    // Same rule as the segments: a generic div may not carry aria-label, so
    // the producer has to declare a role that supports author naming.
    expect(tab.getAttribute("role")).toBe("group");
    expect(tab.getAttribute("aria-label")).toBeTruthy();
  }
  return tabs;
}

/**
 * Type into a real controlled input the way a user would: set the value
 * through the native setter, then dispatch the input event React listens for.
 */
function typeInto(input, value) {
  const view = input.ownerDocument.defaultView;
  const setter = Object.getOwnPropertyDescriptor(
    view.HTMLInputElement.prototype,
    "value",
  ).set;
  setter.call(input, value);
  input.dispatchEvent(new view.Event("input", { bubbles: true }));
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

it("groups the settings section tabs under a named group", async () => {
  await render(React.createElement(SettingsForm, { onNotify: () => {} }));

  const group = getByRole(host, "group", { name: "Settings sections" });
  expect(group.className).toBe("v5-tabs");
  expect(group.getAttribute("role")).toBe("group");
  expect(group.getAttribute("aria-label")).toBe("Settings sections");
  expect(getRoles(host).group).toContain(group);
  assertTabStripsAreNamedGroups(host);

  // The grouping repair must not have changed the buttons themselves.
  const general = getByRole(group, "button", { name: "General" });
  const behavior = getByRole(group, "button", { name: "Behavior" });
  const advanced = getByRole(group, "button", { name: "Advanced" });
  for (const button of [general, behavior, advanced]) {
    expect(button.getAttribute("type")).toBe("button");
  }
  expect(general.getAttribute("aria-pressed")).toBe("true");
  expect(behavior.getAttribute("aria-pressed")).toBe("false");
  expect(advanced.getAttribute("aria-pressed")).toBe("false");
});

it("keeps the settings section tabs switching the rendered section", async () => {
  await render(React.createElement(SettingsForm, { onNotify: () => {} }));

  const group = getByRole(host, "group", { name: "Settings sections" });
  const general = getByRole(group, "button", { name: "General" });
  const behavior = getByRole(group, "button", { name: "Behavior" });
  const advanced = getByRole(group, "button", { name: "Advanced" });

  expect(host.textContent).toContain("Gateway defaults");
  expect(getByRole(host, "textbox", { name: "Workspace name" })).toBeTruthy();

  await act(async () => behavior.click());

  expect(behavior.getAttribute("aria-pressed")).toBe("true");
  expect(general.getAttribute("aria-pressed")).toBe("false");
  expect(advanced.getAttribute("aria-pressed")).toBe("false");
  expect(host.textContent).toContain("Preferences");
  expect(host.textContent).not.toContain("Gateway defaults");
  expect(
    getByRole(host, "switch", { name: /Request logging/ }),
  ).toBeTruthy();

  await act(async () => advanced.click());

  expect(advanced.getAttribute("aria-pressed")).toBe("true");
  expect(behavior.getAttribute("aria-pressed")).toBe("false");
  expect(host.textContent).toContain("Operational limits");
  expect(getByRole(host, "spinbutton", { name: "Log retention (days)" })).toBeTruthy();

  await act(async () => general.click());

  // Switching back restores the first section rather than leaving the last one.
  expect(general.getAttribute("aria-pressed")).toBe("true");
  expect(advanced.getAttribute("aria-pressed")).toBe("false");
  expect(host.textContent).toContain("Gateway defaults");
});

it("keeps the settings draft dirty state and discard across sections", async () => {
  const dirtyStates = [];
  await render(
    React.createElement(SettingsForm, {
      onNotify: () => {},
      onDirtyChange: (dirty) => dirtyStates.push(dirty),
    }),
  );

  const group = getByRole(host, "group", { name: "Settings sections" });
  const behavior = getByRole(group, "button", { name: "Behavior" });
  const general = getByRole(group, "button", { name: "General" });
  const saveBar = host.querySelector(".v5-save-bar");
  const discard = getByRole(saveBar, "button", { name: "Discard changes" });
  const save = getByRole(saveBar, "button", { name: "Save changes" });

  // Nothing is dirty until an edit happens, so both actions stay disabled.
  expect(saveBar.textContent).toContain("All changes saved");
  expect(discard.disabled).toBe(true);
  expect(save.disabled).toBe(true);

  const nameInput = getByRole(host, "textbox", { name: "Workspace name" });
  expect(nameInput.value).toBe("My workspace");

  await act(async () => typeInto(nameInput, "Renamed workspace"));

  expect(nameInput.value).toBe("Renamed workspace");
  expect(saveBar.textContent).toContain("You have unsaved changes");
  expect(discard.disabled).toBe(false);
  expect(save.disabled).toBe(false);

  // The draft survives switching sections and a second edit in another one.
  await act(async () => behavior.click());
  const logging = getByRole(host, "switch", { name: /Request logging/ });
  expect(logging.checked).toBe(true);
  await act(async () => logging.click());
  expect(logging.checked).toBe(false);
  expect(saveBar.textContent).toContain("You have unsaved changes");

  await act(async () => general.click());
  expect(
    getByRole(host, "textbox", { name: "Workspace name" }).value,
  ).toBe("Renamed workspace");

  // Discard restores the last saved values and clears the dirty state.
  await act(async () => discard.click());

  expect(
    getByRole(host, "textbox", { name: "Workspace name" }).value,
  ).toBe("My workspace");
  expect(saveBar.textContent).toContain("All changes saved");
  expect(discard.disabled).toBe(true);
  expect(save.disabled).toBe(true);

  await act(async () => behavior.click());
  expect(getByRole(host, "switch", { name: /Request logging/ }).checked).toBe(
    true,
  );

  // The real component reported the dirty transitions to its parent.
  expect(dirtyStates).toContain(true);
  expect(dirtyStates[dirtyStates.length - 1]).toBe(false);
});
