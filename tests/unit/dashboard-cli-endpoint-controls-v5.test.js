// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, getByLabelText, getByRole } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BaseUrlSelect, { EndpointDefaults } from "../../src/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect.js";
import EndpointPresetControl from "../../src/app/(dashboard)/dashboard/cli-tools/components/EndpointPresetControl.js";
import { ensureV1 } from "../../src/app/(dashboard)/dashboard/cli-tools/components/cliEndpointMatch.js";
import { ENDPOINT_PRESETS_STORAGE_KEY as key } from "../../src/app/(dashboard)/dashboard/cli-tools/components/cliEndpointPresets.js";

vi.mock("@/shared/ui/v5/NativeSelect.jsx", () => ({ V5NativeSelect: "select" }));
vi.mock("@/shared/ui/components/PromptDialog.jsx", () => ({
  default: ({ open, onSubmit }) => open && React.createElement("button", { onClick: () => onSubmit("Lab") }, "Submit"),
}));
vi.mock("@/shared/ui/components/ConfirmDialog.jsx", () => ({
  default: ({ open, onConfirm }) => open && React.createElement("button", { onClick: onConfirm }, "Confirm"),
}));

const url = "https://lab.test/v1";
it("versions only the endpoint path, once, even with a trailing slash or parameters", () => {
  for (const [input, expected] of [
    [undefined, ""], ["", ""], ["   ", ""], ["https://", "https://"],
    ["  https://lab.test///  ", url], [url + "///", url],
    ["https://[::1]:8443/service/", "https://[::1]:8443/service/v1"],
    ["/v10", "/v10/v1"], ["/prefix/v1/v1/", "/prefix/v1/v1"],
    ["/gateway///?client=/v1#name", "/gateway/v1?client=/v1#name"],
    ["/service/v1/?a=%2F&b=x+z", "/service/v1?a=%2F&b=x+z"],
    ["/gateway#note?q=1", "/gateway/v1#note?q=1"],
  ]) {
    expect(ensureV1(input)).toBe(expected);
    expect(ensureV1(expected)).toBe(expected);
  }
});

const preset = { name: "Lab", baseUrl: url };
const store = (rows) => localStorage.setItem(key, JSON.stringify(rows));
const block = () => vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
let root, host, choice, current, onChange;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const data = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value),
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  choice = null;
  current = "";
  onChange = vi.fn((value) => { current = value; });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Picker() {
  const [value, setValue] = React.useState(current);
  return React.createElement(BaseUrlSelect, { value, onChange: (next) => { setValue(next); onChange(next); } });
}

async function reopen() {
  await act(async () => root.render(null));
  await act(async () => root.render(React.createElement(EndpointDefaults.Provider, {
    value: { endpointChoice: choice, setEndpointChoice: (next) => { choice = next; } },
  }, React.createElement(Picker))));
}
const select = () => getByRole(host, "combobox");
const input = () => getByLabelText(host, "Custom endpoint URL");
const change = (target, value) => act(async () => { fireEvent.change(target, { target: { value } }); });
const click = (name) => act(async () => { fireEvent.click(getByRole(host, "button", { name })); });

it.each([
  ["removed", []],
  ["replaced", [{ ...preset, baseUrl: "https://other.test" }]],
  ["malformed", [null, { ...preset, baseUrl: 3 }]],
])("keeps the URL as custom when a preset is %s while collapsed", async (_, rows) => {
  store([preset]);
  await reopen();
  await change(select(), "saved:Lab");
  store(rows);
  onChange.mockClear();
  await reopen();
  expect(onChange.mock.calls).toEqual([[url]]);
  expect(select().value).toBe("__custom__");
  expect(input().value).toBe(url);
  expect(host.querySelector('[aria-label="Delete saved endpoint"]')).toBeNull();
  store([preset]);
  await reopen();
  expect(select().value).toBe("__custom__");
});

it("ignores invalid and duplicate names and retains the tool draft across a saved selection", async () => {
  store([null, {}, { name: " ", baseUrl: url }, { name: "Bad", baseUrl: " " }, preset, { ...preset, baseUrl: "other" }]);
  await reopen();
  expect([...select().options].map((o) => o.value)).toEqual(["local", "saved:Lab", "__custom__"]);
  await change(select(), "__custom__");
  await change(input(), "https://draft.test");
  await change(select(), "saved:Lab");
  await reopen();
  expect(select().value).toBe("saved:Lab");
  expect(current).toBe(url);
  await change(select(), "__custom__");
  expect(input().value).toBe("https://draft.test");
});

it("keeps a blocked save editable and a blocked deletion selected until retry", async () => {
  await reopen();
  await change(select(), "__custom__");
  await change(input(), url);
  const blocked = block();
  await change(select(), "__save__");
  await click("Submit");
  expect(getByRole(host, "alert").textContent).toContain("save");
  expect(localStorage.getItem(key)).toBeNull();
  expect(input().value).toBe(url);
  await reopen();
  expect(input().value).toBe(url);
  blocked.mockRestore();
  await change(select(), "__save__");
  await click("Submit");
  expect(JSON.parse(localStorage.getItem(key))).toEqual([preset]);
  const denied = block();
  await click("Delete saved endpoint");
  expect(getByRole(host, "alert").textContent).toContain("delete");
  expect(select().value).toBe("saved:Lab");
  expect(JSON.parse(localStorage.getItem(key))).toEqual([preset]);
  denied.mockRestore();
  await click("Delete saved endpoint");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(input().value).toBe(url);
  expect(JSON.parse(localStorage.getItem(key))).toEqual([]);
});

it("reports failed writes in the paired picker without changing its saved list", async () => {
  store([preset]);
  await act(async () => root.render(React.createElement(EndpointPresetControl, {
    baseUrl: url, apiKey: "example", onBaseUrlChange: vi.fn(), onApiKeyChange: vi.fn(),
  })));
  block();
  await click("Save");
  await click("Submit");
  expect(getByRole(host, "alert").textContent).toContain("save");
  expect(select().value).toBe("");
  await change(select(), "Lab");
  await click("Delete preset Lab");
  await click("Confirm");
  expect(getByRole(host, "alert").textContent).toContain("delete");
  expect(select().value).toBe("Lab");
  expect(JSON.parse(localStorage.getItem(key))).toEqual([preset]);
});

it("applies a paired selection together and ignores a superseded read", async () => {
  store([{ ...preset, apiKeyId: "fixture" }, { name: "Local", baseUrl: "http://localhost:20128/v1" }]);
  let finish;
  vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => { finish = resolve; })));
  const onBaseUrlChange = vi.fn();
  const onApiKeyChange = vi.fn();
  await act(async () => root.render(React.createElement(EndpointPresetControl, {
    baseUrl: "", apiKey: "", onBaseUrlChange, onApiKeyChange,
  })));
  await change(select(), "Lab");
  expect(onBaseUrlChange).not.toHaveBeenCalled();
  await change(select(), "Local");
  await act(async () => finish({ ok: true, json: async () => ({ key: "earlier fixture" }) }));
  expect(onBaseUrlChange.mock.calls).toEqual([["http://localhost:20128/v1"]]);
  expect(onApiKeyChange.mock.calls).toEqual([[""]]);
  expect(select().value).toBe("Local");
});

it.each(["invalid JSON", "blocked reads"])("retains the chosen URL after %s without rewriting storage", async (failure) => {
  store([preset]);
  await reopen();
  await change(select(), "saved:Lab");
  if (failure === "invalid JSON") localStorage.setItem(key, "{");
  else vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  const write = vi.spyOn(localStorage, "setItem");
  await reopen();
  expect(select().value).toBe("__custom__");
  expect(input().value).toBe(url);
  expect(write).not.toHaveBeenCalled();
});
