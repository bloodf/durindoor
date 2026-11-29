// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByRole, queryByRole } from "@testing-library/dom";
import { ReadableStream } from "node:stream/web";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ModelsCard from "@/app/(dashboard)/dashboard/providers/components/ModelsCard.js";

vi.mock("@/shared/constants/models", async (importOriginal) => ({
  ...await importOriginal(),
  getModelsByProviderId: () => [{ id: "builtin", type: "embedding" }],
  getModelKind: (model, fallback = null) => model.kind || model.type || fallback,
}));
vi.mock("@/shared/constants/providers", async (importOriginal) => ({
  ...await importOriginal(),
  getProviderAlias: () => "fixture", getProviderModelsFetcher: () => null,
}));

let host, root, fetchMock, streams, stored, batchResponse, singleResponse;
const props = { providerId: "fixture-provider", providerAliasOverride: "team/provider", kindFilter: "embedding" };
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const flush = async (action = () => {}) => { await act(async () => { action(); }); };
const click = async (name) => flush(() => fireEvent.click(getByRole(host, "button", { name })));
const select = async (id) => flush(() => fireEvent.click(getByRole(host, "checkbox", { name: `Select ${id}` })));
const rowStatus = (id) => getByRole(host, "checkbox", { name: `Select ${id}` }).closest("div.group").querySelector('[role="status"]').textContent;
const batchCalls = () => fetchMock.mock.calls.filter(([url]) => url === "/api/models/test/batch");
const send = async (index, events, close = false) => flush(() => {
  const stream = streams[index];
  for (const event of events) stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
  if (close) stream.close();
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  streams = []; stored = {}; batchResponse = null; singleResponse = null;
  fetchMock = vi.fn(async (url, options = {}) => {
    if (url === "/api/models/alias") return response({ aliases: {} });
    if (url === "/api/providers") return response({ connections: [
      { id: "account-a", name: "Account A", provider: "fixture-provider", isActive: true },
      { id: "account-b", name: "Account B", provider: "fixture-provider", isActive: true },
    ] });
    if (url === "/api/models/custom") return response({ models: ["org/model", "other", "unselected"].map((id) => ({ id, providerAlias: "team/provider", type: "embedding" })) });
    if (url === "/api/models/test-results") {
      if (options.method === "POST") Object.assign(stored, JSON.parse(options.body).results);
      return response({ results: { ...stored } });
    }
    if (url === "/api/models/test") return singleResponse;
    if (url === "/api/models/test/batch") return batchResponse || {
      ok: true, body: new ReadableStream({ start(controller) { streams.push(controller); } }),
    };
    throw new Error(`Unexpected mocked request: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await flush(() => root.unmount()); host.remove(); vi.unstubAllGlobals();
});
const render = async (next = props) => flush(() => root.render(React.createElement(ModelsCard, next)));

it("probes only selected canonical IDs/account, displays partial outcomes, persists and reloads", async () => {
  await render();
  await flush(() => fireEvent.change(getByRole(host, "combobox", { name: "Probe account" }), { target: { value: "account-b" } }));
  await select("org/model"); await select("other"); await select("builtin");
  await click(/Test Selected/);
  expect(batchCalls()).toHaveLength(1);
  const [, options] = batchCalls()[0];
  expect(JSON.parse(options.body)).toEqual({ models: [
    { model: "team/provider/builtin", kind: "embedding" },
    { model: "team/provider/org/model", kind: "embedding" },
    { model: "team/provider/other", kind: "embedding" },
  ], connectionId: "account-b" });
  expect(rowStatus("org/model")).toBe("Testing…");
  expect(getByRole(host, "checkbox", { name: "Select all" }).disabled).toBe(true);
  await send(0, [{ model: "else/org/model", ok: true }, { model: "team/provider/unselected", ok: true },
    { model: "team/provider/org/model", ok: true }, { model: "team/provider/org/model", ok: false }]);
  expect(host.textContent).toContain("Testing 1 of 3 models");
  expect(rowStatus("org/model")).toBe("Passed");
  expect(rowStatus("unselected")).toBe("Not tested");
  await send(0, [{ model: "team/provider/builtin", ok: true, skipped: true },
    { model: "team/provider/other", ok: false, error: "fixture failure" }, { done: true }], true);
  expect(host.textContent).toContain("Completed 3 of 3 models.");
  expect(rowStatus("other")).toBe("Failed"); expect(rowStatus("builtin")).toBe("Skipped");
  expect(host.textContent).toContain("fixture failure");
  expect(stored).toEqual({
    "account-b|team/provider/org/model": { state: "ok", error: null },
    "account-b|team/provider/builtin": { state: "skipped", error: null },
    "account-b|team/provider/other": { state: "error", error: "fixture failure" },
  });
  await flush(() => root.unmount()); root = createRoot(host); await render();
  expect(rowStatus("org/model")).toBe("Not tested");
  await flush(() => fireEvent.change(getByRole(host, "combobox"), { target: { value: "account-b" } }));
  expect(rowStatus("org/model")).toBe("Passed"); expect(rowStatus("other")).toBe("Failed");
});

it("cancels pending reads, saves only completed rows, and retries without overlapping probes", async () => {
  await render(); await select("org/model"); await select("other"); await click(/Test Selected/);
  await send(0, [{ model: "team/provider/org/model", ok: true }]);
  expect(getByRole(host, "button", { name: "Testing other" }).disabled).toBe(true);
  await click("Cancel");
  expect(batchCalls()[0][1].signal.aborted).toBe(true);
  expect(host.textContent).toContain("Cancelled 1 of 2 models.");
  expect(rowStatus("other")).toBe("Not tested");
  expect(Object.keys(stored)).toEqual(["account-a|team/provider/org/model"]);
  await click(/Test Selected/); expect(batchCalls()).toHaveLength(2);
  await send(1, [{ model: "team/provider/org/model", ok: true }, { model: "team/provider/other", ok: true }, { done: true }], true);
  expect(host.textContent).toContain("Completed 2 of 2 models.");
});

it("shows HTTP and truncated-stream failures and permits an honest retry", async () => {
  await render(); await select("other"); batchResponse = response({ error: "Operator session expired. Retry." }, 403);
  await click(/Test Selected/);
  expect(getByRole(host, "alert").textContent).toBe("Operator session expired. Retry.");
  expect(rowStatus("other")).toBe("Not tested"); expect(stored).toEqual({});
  batchResponse = null; await click(/Test Selected/); await send(0, [], true);
  expect(getByRole(host, "alert").textContent).toContain("ended before all selected models completed");
  await click(/Test Selected/);
  await send(1, [{ model: "team/provider/other", ok: true }, { done: true }], true);
  expect(queryByRole(host, "alert")).toBeNull(); expect(rowStatus("other")).toBe("Passed");
});

it.each(["account", "provider"])("retires late fetch completion after a %s context change", async (change) => {
  let resolveOld;
  await render(); await select("other");
  batchResponse = new Promise((resolve) => { resolveOld = resolve; });
  await click(/Test Selected/);
  if (change === "account") await flush(() => fireEvent.change(getByRole(host, "combobox"), { target: { value: "account-b" } }));
  else await render({ ...props, providerId: "replacement-provider" });
  expect(batchCalls()[0][1].signal.aborted).toBe(true);
  if (change === "account") {
    batchResponse = null; await click(/Test Selected/);
    expect(rowStatus("other")).toBe("Testing…");
  }
  await flush(() => resolveOld({ ok: true, body: new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('data: {"model":"team/provider/other","ok":false,"error":"retired failure"}\n\ndata: {"done":true}\n\n')); controller.close();
  } }) }));
  expect(host.textContent).not.toContain("retired failure"); expect(stored).toEqual({});
  if (change === "account") {
    expect(rowStatus("other")).toBe("Testing…");
    await send(0, [{ model: "team/provider/other", ok: true }, { done: true }], true);
    expect(rowStatus("other")).toBe("Passed");
    expect(stored).toEqual({ "account-b|team/provider/other": { state: "ok", error: null } });
  } else expect(rowStatus("other")).toBe("Not tested");
});

it("decodes fragmented UTF-8 SSE and its final unterminated event", async () => {
  await render(); await select("other"); await click(/Test Selected/);
  const bytes = new TextEncoder().encode('data: {"model":"team/provider/other","ok":false,"error":"fixture café"}\n\ndata: {"done":true}');
  // Split inside the multibyte é, not just between JSON records.
  const split = bytes.findIndex((byte) => byte === 0xc3) + 1;
  await flush(() => streams[0].enqueue(bytes.slice(0, split)));
  expect(rowStatus("other")).toBe("Testing…");
  await flush(() => { streams[0].enqueue(bytes.slice(split)); streams[0].close(); });
  expect(host.textContent).toContain("fixture café");
  expect(rowStatus("other")).toBe("Failed");
  expect(host.textContent).toContain("Completed 1 of 1 models.");
});

it("blocks duplicate submits and clears only the retried model's transient error", async () => {
  await render(); await select("org/model"); await select("other");
  const submit = getByRole(host, "button", { name: /Test Selected/ });
  await flush(() => { fireEvent.click(submit); fireEvent.click(submit); });
  expect(batchCalls()).toHaveLength(1);
  await send(0, [{ model: "team/provider/org/model", ok: false, error: "org failed" },
    { model: "team/provider/other", ok: false, error: "other failed" }, { done: true }], true);
  expect(host.textContent).toContain("org failed"); expect(host.textContent).toContain("other failed");
  await select("other"); await click(/Test Selected/);
  await send(1, [{ model: "team/provider/org/model", ok: true }, { done: true }], true);
  expect(host.textContent).not.toContain("org failed"); expect(host.textContent).toContain("other failed");
  expect(rowStatus("org/model")).toBe("Passed"); expect(rowStatus("other")).toBe("Failed");
});

it("blocks duplicate and batch probes while an individual model test is pending", async () => {
  await render(); await select("other");
  let finish;
  singleResponse = new Promise((resolve) => { finish = resolve; });
  await click("Test other");
  const pending = getByRole(host, "button", { name: "Testing other" });
  expect(pending.disabled).toBe(true);
  expect(getByRole(host, "button", { name: /Test Selected/ }).disabled).toBe(true);
  await flush(() => { fireEvent.click(pending); fireEvent.click(getByRole(host, "button", { name: /Test Selected/ })); });
  expect(fetchMock.mock.calls.filter(([url]) => url === "/api/models/test")).toHaveLength(1);
  expect(batchCalls()).toHaveLength(0);
  await flush(() => finish(response({ ok: true })));
  expect(rowStatus("other")).toBe("Passed");
  expect(getByRole(host, "button", { name: /Test Selected/ }).disabled).toBe(false);
});
