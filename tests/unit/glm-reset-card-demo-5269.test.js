// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { createHash } from "node:crypto";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, queryByRole } from "@testing-library/dom";
import { createRouter } from "../../website/src/mock/router.js";
import { registerAll } from "../../website/src/mock/handlers/index.js";
import { store, resetDemoData } from "../../website/src/mock/store.js";
import { toResponse } from "../../website/src/mock/http.js";
import { GLM_RESET_DEMO_CONTROLS } from "../../website/src/mock/handlers/usage/glmResetCards.js";
import ResetCreditsModal from "@/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.js";

const a = { id: "synthetic-a", provider: "glm", authType: "apikey", name: "Synthetic GLM A" };
const b = { ...a, id: "synthetic-b", name: "Synthetic GLM B" };
const path = (id = a.id) => `/api/usage/${id}/glm-reset-cards`;
const selection = (id = a.id) => ({ recordId: `demo-${id}-five-hour`, type: "FIVE_HOUR" });
let router, root, container, fetchMock, refresh;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
async function call(method, url, body) {
  const hit = router.match(method, url);
  expect(hit).not.toBeNull();
  return toResponse(await hit.route.handler({ params: hit.params, body }));
}
const click = async (name, role = "button") => act(async () => fireEvent.click(getByRole(document.body, role, { name })));
const mount = async (account = a) => act(async () => root.render(React.createElement(ResetCreditsModal, {
  resetCreditsState: { connection: account, data: { kind: "glm" } }, setResetCreditsState: vi.fn(), onGlmRefresh: refresh,
})));
async function confirm() {
  await click(`Select 5-hour window card demo-${a.id}-five-hour`, "radio");
  await click("Use selected card");
}
const posts = () => fetchMock.mock.calls.filter(([, options]) => options?.method === "POST");
beforeEach(() => {
  window.localStorage.clear(); resetDemoData(); router = createRouter(); registerAll(router, { store, external: vi.fn() });
  store.set("providers.connections", [a, b, { id: "other", provider: "glm-cn" }]);
  fetchMock = vi.fn(async (url, options) => call(options?.method || "GET", url, options?.body ? JSON.parse(options.body) : undefined));
  vi.stubGlobal("fetch", fetchMock); refresh = vi.fn().mockResolvedValue(true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); resetDemoData(); });

describe("synthetic GLM demo router and released modal", () => {
  it("registers literal GET and POST routes and returns the real DTO without consuming on read", async () => {
    expect(router.match("GET", path()).route.pattern).toBe("/api/usage/:connectionId/glm-reset-cards");
    expect(router.match("POST", `${path()}/redeem`).route.pattern).toBe("/api/usage/:connectionId/glm-reset-cards/redeem");
    const first = await (await call("GET", path())).json();
    expect(first).toEqual({ availableCount: 2, cards: [
      { recordId: `demo-${a.id}-five-hour`, type: "FIVE_HOUR", expiresAt: expect.any(String) },
      { recordId: `demo-${a.id}-week`, type: "WEEK", expiresAt: expect.any(String) },
    ] });
    expect(await (await call("GET", path())).json()).toEqual(first);
    expect(await (await call("POST", `${path()}/redeem`, selection())).json()).toEqual({ reset: true, uncertain: false });
    expect((await (await call("GET", path())).json()).availableCount).toBe(1);
    expect((await (await call("GET", path(b.id))).json()).availableCount).toBe(2);
    const repeated = await call("POST", `${path()}/redeem`, selection());
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toEqual({ reset: false, uncertain: false, code: "unavailable_card", error: "Selected card is unavailable or expired. Refresh inventory." });
  });
  it.each([null, {}, { ...selection(), url: "https://untrusted.invalid" }, { ...selection(), type: "DAY" }])("rejects malformed selection %j without changing inventory", async (body) => {
    const response = await call("POST", `${path()}/redeem`, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ reset: false, uncertain: false, code: "invalid_card", error: "Select a valid GLM reset card." });
    expect((await (await call("GET", path())).json()).availableCount).toBe(2);
  });
  it("isolates missing, foreign and expired cards and provider mismatch", async () => {
    for (const body of [selection(b.id), { ...selection(), recordId: "missing" }]) expect((await call("POST", `${path()}/redeem`, body)).status).toBe(409);
    store.set("usage.glmResetCards", { [a.id]: [{ ...selection(), expiresAt: "2000-01-01T00:00:00Z" }] });
    expect(await (await call("GET", path())).json()).toEqual({ availableCount: 0, cards: [] });
    expect((await call("POST", `${path()}/redeem`, selection())).status).toBe(409);
    expect((await call("GET", path("other"))).status).toBe(400);
    expect((await call("POST", `${path("other")}/redeem`, selection())).status).toBe(400);
    expect((await call("GET", path("missing"))).status).toBe(404);
    expect((await call("POST", `${path("missing")}/redeem`, selection())).status).toBe(404);
  });
  it("requires selection and explicit confirmation, blocks double click then refreshes synthetic inventory", async () => {
    await mount(); expect(posts()).toHaveLength(0); await confirm(); expect(posts()).toHaveLength(0);
    let finish;
    fetchMock.mockImplementationOnce((url, options) => new Promise((resolve) => { finish = async () => resolve(await call("POST", url, JSON.parse(options.body))); }));
    await act(async () => { const button = getByRole(document.body, "button", { name: "Reset limit" }); fireEvent.click(button); fireEvent.click(button); });
    expect(posts()).toHaveLength(1); expect(getByRole(document.body, "button", { name: "Resetting…" }).disabled).toBe(true);
    await act(async () => finish());
    expect(getByRole(document.body, "status").textContent).toContain("successfully");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(a);
    expect(queryByRole(document.body, "radio", { name: /five-hour/ })).toBeNull();
    expect(posts()).toHaveLength(1);
  });
  it.each(["denied", "unknown"])("refreshes %s outcomes without replay and preserves account isolation", async (outcome) => {
    store.set(GLM_RESET_DEMO_CONTROLS, { [a.id]: { outcome } });
    await mount(); await confirm(); await click("Reset limit");
    expect(posts()).toHaveLength(1); expect(refresh).not.toHaveBeenCalled();
    expect(getByRole(document.body, "alert").textContent).toContain(outcome === "denied" ? "Operator authorization required" : "unknown");
    expect(Boolean(queryByRole(document.body, "checkbox"))).toBe(outcome === "unknown");
    await click("Refresh inventory"); expect(posts()).toHaveLength(1);
    if (outcome === "denied") { await confirm(); expect(posts()).toHaveLength(1); await click("Cancel"); }
    await mount(b); expect(queryByRole(document.body, "checkbox")).toBeNull();
    expect((await (await call("GET", path(b.id))).json()).availableCount).toBe(2);
  });
  it("renders inventory errors, explicit retry and empty synthetic inventory", async () => {
    store.set(GLM_RESET_DEMO_CONTROLS, { [a.id]: { inventoryError: true } });
    await mount(); expect(getByRole(document.body, "alert").textContent).toContain("Could not load"); expect(posts()).toHaveLength(0);
    store.set(GLM_RESET_DEMO_CONTROLS, {}); store.set("usage.glmResetCards", { [a.id]: [] });
    await click("Refresh inventory"); expect(document.body.textContent).toContain("No reset cards available"); expect(posts()).toHaveLength(0);
  });
});

// The native evidence inventory must collect these exact seven suites. Keep the
// original read-only GET/tests and the website contract independent of this fix.
it("guards the seven actual evidence suites and immutable original contract", () => {
  for (const name of ["glm-reset-card-inventory-5269", "glm-reset-cards-route-5269", "glm-reset-card-redemption-5269", "glm-reset-card-redemption-route-5269", "glm-reset-card-workflow-ui-5269", "glm-reset-card-demo-5269", "website-demo-contract"]) {
    expect(existsSync(new NodeURL(`./${name}.test.js`, import.meta.url)), name).toBe(true);
  }
  const bytes = readFileSync(new NodeURL("./website-demo-contract.test.js", import.meta.url));
  expect(createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")).toBe("b38c407889b4a28816c8960545eb7e4d2ae1736c");
});
