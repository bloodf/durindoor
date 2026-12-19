// @vitest-environment happy-dom
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CLI_TOOLS } from "@/shared/constants/cliTools.js";
import DefaultToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/DefaultToolCard.js";

const { error, select } = vi.hoisted(() => ({ error: vi.fn(), select: vi.fn() }));
vi.mock("@/store/notificationStore", () => ({ useNotificationStore: { getState: () => ({ error }) } }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: ({ href, children }) => React.createElement("a", { href }, children) }));
vi.mock("@/shared/components", () => ({
  ModelSelectModal: ({ isOpen, onSelect, onClose }) => isOpen && React.createElement("button", {
    "aria-label": "Choose result",
    onClick: () => { onSelect(select()); onClose(); },
  }),
}));
vi.mock("@/app/(dashboard)/dashboard/cli-tools/components/BaseUrlSelect", () => ({
  default: ({ onChange }) => React.createElement("button", {
    "aria-label": "Choose custom endpoint",
    onClick: () => onChange("https://gateway.example/path?token=private"),
  }),
}));

let root, host, write;
beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
  write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  error.mockClear();
});
afterEach(() => {
  root.unmount();
  vi.restoreAllMocks();
});

const render = (id, props = {}) => flushSync(() => root.render(React.createElement(DefaultToolCard, {
  tool: CLI_TOOLS[id], toolId: id, isExpanded: true, baseUrl: "http://localhost:2444/v1/",
  apiKeys: [{ name: "Work", key: "private-key", maskedKey: "***abcd" }],
  ...props,
})));
const button = (label) => host.querySelector(`button[aria-label="${label}"]`);
const click = (label) => flushSync(() => button(label).click());
const config = () => host.querySelector("pre code").textContent;

it("keeps Cursor warnings visible and requires a public endpoint before showing steps", () => {
  render("cursor");
  for (const note of CLI_TOOLS.cursor.notes) expect(host.textContent).toContain(note.text);
  expect(host.querySelector('a[href="/dashboard/endpoint"]')).toBeTruthy();
  expect(button("Copy Base URL")).toBeNull();
  render("cursor", { tunnelEnabled: true, tunnelPublicUrl: "https://live.example/v1///" });
  expect(host.querySelector("code").textContent).toBe("https://live.example/v1");
  expect(host.querySelector('a[href="/dashboard/keys"]')).toBeTruthy();
  expect(host.textContent).toContain("***abcd");
  expect(host.innerHTML).not.toContain("private-key");
  expect(host.querySelectorAll("input")).toHaveLength(1);
  expect(button("Select model").disabled).toBe(true);
});

it.each(["https://user:private@host.example", "https://host.example/#private", "private"])(
  "copies only the visible endpoint placeholder for %s", async (baseUrl) => {
    render("roo", { baseUrl });
    expect(host.querySelector("code").textContent).toBe("<ENDPOINT_URL>");
    click("Copy Base URL");
    expect(write).toHaveBeenCalledWith("<ENDPOINT_URL>");
    await vi.waitFor(() => expect(button("Copied Base URL")).toBeTruthy());
  }
);

it("uses a safe shell example after a custom endpoint change and keeps help optional", async () => {
  render("omp");
  expect(host.querySelector("details").textContent).toContain(CLI_TOOLS.omp.notes[0].text);
  expect(host.querySelector("details").open).toBe(false);
  expect(host.textContent).toContain(CLI_TOOLS.omp.notes[1].text);
  expect(config()).toContain("DURINDOOR_BASE_URL='http://localhost:2444/v1'");
  click("Choose custom endpoint");
  expect(config()).toContain("DURINDOOR_BASE_URL='<ENDPOINT_URL>'");
  expect(config()).toContain("DURINDOOR_API_KEY='<API_KEY_FROM_DASHBOARD>'");
  expect(host.innerHTML).not.toContain("private");
  click("Copy configuration");
  expect(write).toHaveBeenCalledWith(config());
  await vi.waitFor(() => expect(button("Copied configuration")).toBeTruthy());
});

it("accepts string and object selections, copies literal IDs and clears the model", async () => {
  render("continue", { activeProviders: [{ id: "provider" }] });
  for (const result of ["provider/one", { value: 'provider/"two"' }, { name: "provider/three" }]) {
    select.mockReturnValueOnce(result);
    click("Select model");
    click("Choose result");
    const model = result.value || result.name || result;
    expect(host.querySelector("input").value).toBe(model);
    expect(JSON.parse(config())).toMatchObject({ model, title: model, apiKey: "<API_KEY_FROM_DASHBOARD>" });
    click("Copy model");
    expect(write).toHaveBeenLastCalledWith(model);
    click("Copy configuration");
    expect(write).toHaveBeenLastCalledWith(config());
    await vi.waitFor(() => expect(button("Copied configuration")).toBeTruthy());
  }
  click("Clear model");
  expect(button("Copy model")).toBeNull();
  expect(JSON.parse(config()).model).toBe("provider/model-id");
});

it("reports clipboard denial through the hook without leaving a success indicator", async () => {
  render("roo");
  write.mockRejectedValueOnce(new Error("private"));
  if (document.execCommand) vi.spyOn(document, "execCommand").mockReturnValue(false);
  click("Copy Base URL");
  await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining("copy it manually")));
  expect(button("Copied Base URL")).toBeNull();
  expect(button("Copy Base URL")).toBeTruthy();
});
