// @vitest-environment happy-dom
/** V5 usage reset: the real page and real shared API client over a synthetic fetch transport. */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Only navigation and the data sections around the reset flow are replaced.
vi.mock("next/navigation", () => {
  const searchParams = new URLSearchParams();
  const router = { push: () => {}, replace: () => {} };
  return { useSearchParams: () => searchParams, useRouter: () => router };
});
vi.mock("@/shared/components", () => ({ RequestLogger: () => null, CardSkeleton: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/RequestDetailsTab", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/combos/components/ComboUsageReport.jsx", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/usage/components/MonitoringWidgets.jsx", () => ({ default: () => null }));
vi.mock("../../src/shared/ui/v5/usage/ReviewApiKeyLimitsCard.jsx", () => ({ default: () => null }));
vi.mock("../../src/shared/ui/v5/usage/UsageWidgetLayout.jsx", () => ({ default: () => null }));
vi.mock("../../src/shared/ui/v5/usage/ReviewUsageStats.jsx", () => ({
  // Exposes the props that decide which snapshot is shown and when it is refetched.
  default: ({ period, customRange, resetNonce }) => React.createElement("output", {
    "data-period": period,
    "data-range": JSON.stringify(customRange),
    "data-nonce": resetNonce,
  }),
}));

import ReviewUsagePage from "../../src/shared/ui/v5/usage/ReviewUsagePage.jsx";

const FAILURE = "Reset failed. Your displayed usage is unchanged. Try again.";
let host;
let root;
let fetchMock;
let consoleError;

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const click = async (element) => { expect(element).toBeTruthy(); await act(async () => { element.click(); }); await flush(); };
const dialog = () => document.querySelector("dialog");
const button = (scope, name) => [...scope.querySelectorAll("button")].find((node) => node.textContent.trim().endsWith(name));
const alertText = () => dialog()?.querySelector('[role="alert"]')?.textContent ?? null;
const statusText = () => dialog()?.querySelector('[role="status"]')?.textContent ?? null;
const resetPeriodSelect = () => dialog().querySelector('[aria-label="Usage reset period"]');
const snapshot = () => ({ ...host.querySelector("output").dataset });
const openModal = () => click(button(host, "Reset"));
const confirmReset = () => click(button(dialog(), "Reset"));

async function chooseResetPeriod(label) {
  await click(resetPeriodSelect());
  await click([...document.querySelectorAll('[role="option"]')].find((node) => node.textContent.includes(label)));
}

/** Mounts the page, moves off the default range, and opens the modal with a non-default reset period. */
async function prepare() {
  await act(async () => { root.render(React.createElement(ReviewUsagePage, { persistLayout: false })); });
  await click(button(host.querySelector('[role="group"][aria-label="Date range"]'), "7D"));
  const before = snapshot();
  expect(before).toMatchObject({ period: "7d", nonce: "0" });
  await openModal();
  await chooseResetPeriod("1 hour");
  return before;
}

/** A real Response whose body readers are observed. */
function observed(response) {
  const readers = ["json", "text", "arrayBuffer", "blob", "formData", "clone"].map((name) => vi.spyOn(response, name));
  return {
    response,
    expectUnread() {
      for (const reader of readers) expect(reader).not.toHaveBeenCalled();
      expect(response.bodyUsed).toBe(false);
    },
  };
}
const answer = (status, body) => observed(new Response(body, { status }));
// A body that never produces data: any read would leave the reset pending.
const unfinished = (status) => answer(status, new ReadableStream({}));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const expectedCall = (period) => ["/api/usage/reset", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ period }),
}];

function expectFailedState(before) {
  expect(alertText()).toBe(FAILURE);
  expect(statusText()).toBeNull();
  expect(snapshot()).toEqual(before);
  expect(resetPeriodSelect().textContent).toContain("1 hour");
  expect(resetPeriodSelect().disabled).toBe(false);
  expect(button(dialog(), "Reset").disabled).toBe(false);
  expect(button(dialog(), "Cancel").disabled).toBe(false);
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  fetchMock = vi.fn(async () => { throw new Error("unexpected request"); });
  vi.stubGlobal("fetch", fetchMock);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("V5 usage reset through the shared client", () => {
  it.each([
    ["a JSON body", () => answer(200, JSON.stringify({ success: true }))],
    ["a JSON error field", () => answer(200, JSON.stringify({ error: "ignored" }))],
    ["a malformed body", () => answer(200, "not json{")],
    ["a null body", () => answer(200, "null")],
    ["an empty body", () => answer(200, "")],
    ["204", () => answer(204, null)],
    ["an unfinished body", () => unfinished(200)],
  ])("closes and refetches on success with %s, without reading it", async (_name, make) => {
    const reply = make();
    fetchMock.mockResolvedValue(reply.response);
    const before = await prepare();

    await confirmReset();

    expect(fetchMock.mock.calls).toStrictEqual([expectedCall("1h")]);
    expect(dialog()).toBeNull();
    expect(snapshot()).toEqual({ ...before, nonce: "1" });
    expect(consoleError).not.toHaveBeenCalled();
    reply.expectUnread();
  });

  it.each([
    ["400 with a server message", () => answer(400, JSON.stringify({ error: "server detail" }))],
    ["401 with an empty body", () => answer(401, "")],
    ["500 with a malformed body", () => answer(500, "<html>")],
    ["503 with a null body", () => answer(503, "null")],
    ["502 with an unfinished body", () => unfinished(502)],
  ])("keeps the snapshot and retry controls on %s, without reading it", async (_name, make) => {
    const reply = make();
    fetchMock.mockResolvedValue(reply.response);
    const before = await prepare();

    await confirmReset();

    expect(fetchMock.mock.calls).toStrictEqual([expectedCall("1h")]);
    expectFailedState(before);
    expect(consoleError.mock.calls).toHaveLength(1);
    const [label, error] = consoleError.mock.calls[0];
    expect(label).toBe("Reset failed:");
    expect(error.message).toBe("Reset failed");
    expect(error.status).toBeUndefined();
    reply.expectUnread();
  });

  it.each([
    ["a transport failure", () => new TypeError("network down")],
    ["an abort", () => new DOMException("The operation was aborted.", "AbortError")],
    ["a transport parse failure", () => new SyntaxError("bad frame")],
  ])("reports %s with its original error", async (_name, make) => {
    const failure = make();
    fetchMock.mockRejectedValue(failure);
    const before = await prepare();

    await confirmReset();

    expectFailedState(before);
    expect(consoleError.mock.calls).toHaveLength(1);
    expect(consoleError.mock.calls[0][0]).toBe("Reset failed:");
    expect(consoleError.mock.calls[0][1]).toBe(failure);
  });

  it("holds the loading state until headers arrive, then retries the same payload after a failure", async () => {
    const first = deferred();
    const second = deferred();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const before = await prepare();

    const expectPending = async () => {
      expect(statusText()).toBe("Resetting usage data…");
      expect(alertText()).toBeNull();
      expect(snapshot()).toEqual(before);
      expect(button(dialog(), "Cancel").disabled).toBe(true);
      expect(resetPeriodSelect().disabled).toBe(true);
      expect(button(dialog(), "Reset").disabled).toBe(true);
      const sent = fetchMock.mock.calls.length;
      await click(button(dialog(), "Reset"));
      expect(fetchMock).toHaveBeenCalledTimes(sent);
    };

    await confirmReset();
    await expectPending();

    await act(async () => { first.resolve(unfinished(500).response); });
    await flush();
    expectFailedState(before);

    await confirmReset();
    await expectPending();

    await act(async () => { second.resolve(unfinished(200).response); });
    await flush();
    expect(dialog()).toBeNull();
    expect(snapshot()).toEqual({ ...before, nonce: "1" });
    expect(fetchMock.mock.calls).toStrictEqual([expectedCall("1h"), expectedCall("1h")]);

    // Reopening starts clean: no stale feedback, default reset period, same displayed range.
    await openModal();
    expect(alertText()).toBeNull();
    expect(statusText()).toBeNull();
    expect(resetPeriodSelect().textContent).toContain("All time");
  });
});
