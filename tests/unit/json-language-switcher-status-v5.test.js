// @vitest-environment happy-dom
/**
 * Mounted proof for the language switcher's locale POST.
 *
 * The switch is a status-only mutation: the shared JSON client resolves the
 * POST as soon as the response headers arrive and never reads a refusal body,
 * so a response that stalls after its headers cannot hold the switch hostage
 * in either direction. The real client runs against an inert fetch, so the
 * assertions cover the request the component actually puts on the wire — the
 * URL, the method, the JSON content type and the serialized body — and the
 * seam it has to go through.
 *
 * The translation runtime is the one stub: it is replaced so the reload can be
 * ordered against the POST and made to fail on demand.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/i18n/runtime", async (importOriginal) => ({
  ...await importOriginal(), reloadTranslations: vi.fn(async () => {}),
}));

import { reloadTranslations } from "@/i18n/runtime";
import api from "@/shared/utils/api.js";
import LanguageSwitcher from "@/shared/components/LanguageSwitcher.js";

const LOCALE_NAMES = { en: "English", fr: "Français", de: "Deutsch" };

let host;
let root;
let fetchMock;
let consoleError;
let postSpy;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * A response whose body never settles. Reading it would hang forever, so a
 * switch that waits on the body can never finish.
 */
function httpResponse(status, statusText = "") {
  const body = {
    json: vi.fn(() => new Promise(() => {})),
    text: vi.fn(() => new Promise(() => {})),
  };
  return {
    response: { ok: status >= 200 && status < 300, status, statusText, json: body.json, text: body.text },
    body,
  };
}

/** The locale button of the open modal, matched on its title. */
const localeButton = (name) => [...document.body.querySelectorAll("dialog button")]
  .find((node) => node.getAttribute("title") === name);

/** The trigger the user opens the modal from. */
const trigger = () => host.querySelector("button[title='Language']");

/** The message of the failure alert, without the icon ligature next to it. */
function alertMessage() {
  const alert = document.body.querySelector("dialog [role='alert']");
  return alert ? alert.lastElementChild?.textContent ?? null : null;
}

async function mount(props = {}) {
  await act(async () => {
    root.render(React.createElement(LanguageSwitcher, props));
  });
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  // The inert default: a request that never answers.
  fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  // The shared client is the seam the switch has to go through. The spy calls
  // through, so the real client still builds and sends the request.
  postSpy = vi.spyOn(api, "post");
  reloadTranslations.mockReset();
  reloadTranslations.mockResolvedValue(undefined);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Language switcher locale POST", () => {
  it("posts the locale as JSON and settles at the response headers", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    const gate = deferred();
    fetchMock.mockImplementation(() => gate.promise);

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith(
      "/api/locale",
      { locale: "fr" },
      { skipSuccessBody: true, skipErrorBody: true },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/locale");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.body).toBe('{"locale":"fr"}');

    // The switch waits for the answer while it is in flight.
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(true);
    expect(trigger().disabled).toBe(true);

    const { response, body } = httpResponse(200, "OK");
    await act(async () => gate.resolve(response));

    // The success body never settles and is never read.
    expect(body.json).not.toHaveBeenCalled();
    expect(body.text).not.toHaveBeenCalled();
    expect(reloadTranslations).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith("fr");
    expect(localeButton(LOCALE_NAMES.fr).getAttribute("aria-pressed")).toBe("true");
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(false);
    expect(trigger().disabled).toBe(false);
  });

  it("awaits the translation reload before it commits the locale and closes", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    const gate = deferred();
    fetchMock.mockImplementation(() => gate.promise);
    const reload = deferred();
    reloadTranslations.mockImplementation(() => reload.promise);

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    const { response } = httpResponse(200, "OK");
    await act(async () => gate.resolve(response));

    // The headers arrived, so the reload runs — the switch is not committed yet.
    expect(reloadTranslations).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(localeButton(LOCALE_NAMES.fr).getAttribute("aria-pressed")).toBe("false");
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(true);

    await act(async () => reload.resolve(undefined));

    expect(onClose).toHaveBeenCalledWith("fr");
    expect(localeButton(LOCALE_NAMES.fr).getAttribute("aria-pressed")).toBe("true");
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(false);
  });

  it("surfaces a refusal by its status without reading the body", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    const { response, body } = httpResponse(503, "Service Unavailable");
    fetchMock.mockResolvedValue(response);

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    expect(body.json).not.toHaveBeenCalled();
    expect(body.text).not.toHaveBeenCalled();
    expect(alertMessage()).toBe("Locale request failed: 503");
    expect(consoleError).toHaveBeenCalledWith("Failed to set locale:", expect.any(Error));
    expect(reloadTranslations).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(localeButton(LOCALE_NAMES.fr).getAttribute("aria-pressed")).toBe("false");
    // The pending flag is cleared even though the switch failed.
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(false);
    expect(trigger().disabled).toBe(false);
  });

  it("keeps the runtime message when the translation reload fails", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    const { response } = httpResponse(200, "OK");
    fetchMock.mockResolvedValue(response);
    reloadTranslations.mockRejectedValue(new Error("reload exploded"));

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    expect(alertMessage()).toBe("reload exploded");
    expect(consoleError).toHaveBeenCalledWith("Failed to set locale:", expect.objectContaining({ message: "reload exploded" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(localeButton(LOCALE_NAMES.fr).getAttribute("aria-pressed")).toBe("false");
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(false);
    expect(trigger().disabled).toBe(false);
  });

  it("keeps the transport message when the request never reaches the server", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    expect(alertMessage()).toBe("Failed to fetch");
    expect(consoleError).toHaveBeenCalledWith("Failed to set locale:", expect.any(TypeError));
    expect(reloadTranslations).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(localeButton(LOCALE_NAMES.fr).disabled).toBe(false);
    expect(trigger().disabled).toBe(false);
  });

  it("ignores the active locale and a second choice while a switch is pending", async () => {
    const onClose = vi.fn();
    await mount({ isOpen: true, onClose });

    await act(async () => localeButton(LOCALE_NAMES.en).click());
    expect(postSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    const gate = deferred();
    fetchMock.mockImplementation(() => gate.promise);

    await act(async () => localeButton(LOCALE_NAMES.fr).click());
    await act(async () => localeButton(LOCALE_NAMES.de).click());

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].body).toBe('{"locale":"fr"}');
  });

  it("closes the modal and shows the new locale after a successful switch", async () => {
    await mount({});

    expect(document.body.querySelector("dialog")).toBeNull();

    await act(async () => trigger().click());
    expect(document.body.querySelector("dialog")).not.toBeNull();

    const { response } = httpResponse(200, "OK");
    fetchMock.mockResolvedValue(response);

    await act(async () => localeButton(LOCALE_NAMES.fr).click());

    expect(document.body.querySelector("dialog")).toBeNull();
    expect(trigger().textContent).toContain(LOCALE_NAMES.fr);
  });
});
