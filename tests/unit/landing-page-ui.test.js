// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { fireEvent, within } from "@testing-library/dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LandingPage from "@/app/landing/page.js";
import FlowAnimation from "@/app/landing/components/FlowAnimation.js";

let root, host, page;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(React.createElement(LandingPage)));
  page = within(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("links to the dashboard, working section targets and setup resources", () => {
  const links = page.getAllByRole("link", { name: "Open dashboard" });
  expect(links).toHaveLength(2);
  for (const link of links) expect(link.pathname).toBe("/dashboard");
  for (const link of host.querySelectorAll('a[href^="#"]')) {
    expect(host.querySelector(link.hash)).toBeTruthy();
  }
  expect(page.getByRole("link", { name: "Changelog" }).pathname).toBe("/bloodf/durindoor/blob/main/CHANGELOG.md");
  expect(page.getByRole("link", { name: "Quick start guide" }).hash).toBe("#quick-start");
  expect(page.getByRole("link", { name: /^Providers/ }).pathname).toBe("/dashboard/providers");
  expect(host.textContent).toContain("JWT_SECRET");
  expect(host.textContent).toContain("INITIAL_PASSWORD");
});

it("closes navigation after section selection or Escape and restores keyboard focus", async () => {
  const nav = within(page.getByRole("navigation"));
  const toggle = nav.getByRole("button", { name: "Open navigation menu" });
  const menu = document.getElementById(toggle.getAttribute("aria-controls"));
  const setup = nav.getByRole("link", { name: "Setup" });
  expect(menu.contains(setup)).toBe(true);
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  setup.focus();
  await act(async () => fireEvent.keyDown(setup, { key: "Escape" }));
  expect(document.activeElement).toBe(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await act(async () => toggle.click());
  await act(async () => setup.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
});

it("copies only the selected local default and moves confirmation to the latest control", async () => {
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  const click = (name) => act(async () => page.getByRole("button", { name }).click());
  await click("Copy start command");
  expect(write).toHaveBeenLastCalledWith("npx durindoor --host 127.0.0.1");
  expect(page.getByRole("status").textContent).toBe("Start command copied");
  await click("Copy base URL");
  expect(write).toHaveBeenLastCalledWith("http://localhost:20128/v1");
  expect(page.getByRole("status").textContent).toBe("Default OpenAI base URL copied");
  expect(page.getByRole("button", { name: "Copy start command" })).toBeTruthy();
});

it("keeps the brand, hero action and route direction visible on narrow screens", () => {
  const nav = within(page.getByRole("navigation"));
  expect(nav.getByText("DurinDoor").closest(".hidden")).toBeNull();
  const action = { name: "Open dashboard" };
  expect(nav.getByRole("link", action).closest(".hidden")?.classList.contains("md:flex")).toBe(true);
  expect(within(page.getByRole("main")).getByRole("link", action).closest(".hidden")).toBeNull();
  const figure = page.getByRole("figure", { name: "Example routes through DurinDoor" });
  const caption = figure.querySelector("figcaption");
  expect(caption.textContent).toMatch(/Clients\s*→\s*DurinDoor\s*→\s*Providers/);
  for (const name of ["Clients", "Providers"]) {
    expect(within(caption).getByText(name).closest(".hidden")).toBeNull();
    expect(within(figure).getByRole("list", { name }).children).toHaveLength(4);
  }
});

it("pauses route highlights offscreen, in hidden tabs and with reduced motion", async () => {
  vi.useFakeTimers();
  let intersect;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback) { intersect = (isIntersecting) => callback([{ isIntersecting }]); }
    observe() {}
    disconnect() {}
  });
  const motion = new EventTarget();
  motion.matches = false;
  vi.spyOn(window, "matchMedia").mockReturnValue(motion);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  await act(async () => root.render(React.createElement(FlowAnimation)));
  const tick = async (expected) => {
    await act(async () => vi.advanceTimersByTime(2000));
    expect(page.getByRole("figure").querySelector(".bg-dd-accent-soft").textContent).toBe(expected);
  };
  intersect(true);
  await tick("Anthropic");
  intersect(false);
  await tick("Anthropic");
  intersect(true);
  hidden.mockReturnValue(true);
  fireEvent(document, new Event("visibilitychange"));
  await tick("Anthropic");
  hidden.mockReturnValue(false);
  fireEvent(document, new Event("visibilitychange"));
  motion.matches = true;
  motion.dispatchEvent(new Event("change"));
  await tick("Anthropic");
  motion.matches = false;
  motion.dispatchEvent(new Event("change"));
  await tick("Gemini");
});
