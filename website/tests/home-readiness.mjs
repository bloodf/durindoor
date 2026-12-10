// Readiness contracts for the public home page.
//
// The home page embeds the live demo: an iframe of /demo-preview that runs the
// real dashboard against mocked data, and that frame carries request traffic of
// its own. The retained inventory of this suite shows home-page cases waiting
// for global network silence timing out inside page.goto(), before a single
// assertion ran. Which request stayed outstanding in those runs is not
// established by the evidence at hand, so nothing here names one. What that
// evidence does support is that a global network-silence wait says nothing
// about the behaviour these cases assert, so readiness is stated as the state
// each case needs.
//
// Shared helpers and contracts:
//
//   * Hydration probe - waitForHomeHydration(): the home document is parsed,
//     styled and hydrated. The evidence is a real interaction: the Language
//     picker is a client component, so its listbox can only exist after React
//     has hydrated the page and handled a click. Dismissing the picker with
//     Escape leaves the menu closed and window.scrollY at 0.
//
//   * Parent navigation / reload - readyHome() and reloadHome(): navigate to "/"
//     or reload with waitUntil: "domcontentloaded" and wait for
//     waitForHomeHydration().
//
//   * Frame readiness - readyHomeDemo(): the live demo iframe holds a real
//     mock dashboard rather than an empty frame. The evidence is the demo's
//     own Endpoint heading, which the demo renders only after its mock session
//     has been accepted. An axe audit of the home page also covers that frame,
//     so it has to wait for this contract instead of auditing an empty frame.

import { expect } from "@playwright/test";

/**
 * Waits until the home page has hydrated by probing a real client interaction.
 *
 * The picker is opened and closed again, leaving the page closed and at the
 * same scroll offset.
 */
export async function waitForHomeHydration(page, { expect: expectFn = expect } = {}) {
  const button = page.getByRole("button", { name: "Language", exact: true });
  const listbox = page.getByRole("listbox", { name: "Language" });
  // A click that lands before React has hydrated the page is simply lost, so
  // the probe may have to click again. The bound is the suite's own expect
  // timeout and the failure stays loud: a page that never hydrates never
  // opens the picker.
  await expectFn(async () => {
    await button.click();
    await expectFn(listbox).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await page.keyboard.press("Escape");
  await expectFn(listbox).toHaveCount(0);
}

/**
 * Navigates to the public home page, waits for client hydration, and returns
 * the document navigation response.
 */
export async function readyHome(page, options) {
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  await waitForHomeHydration(page, options);
  return response;
}

/**
 * Reloads the current home page, waits for client hydration, and returns the
 * reload navigation response.
 */
export async function reloadHome(page, options) {
  const response = await page.reload({ waitUntil: "domcontentloaded" });
  await waitForHomeHydration(page, options);
  return response;
}

/**
 * The live demo iframe is ready when its mock dashboard is really there.
 *
 * The iframe is lazy, so the demo section has to come into view before the
 * browser starts loading it.
 */
export async function readyHomeDemo(page, { expect: expectFn = expect } = {}) {
  await page.locator("#demo").scrollIntoViewIfNeeded();
  const preview = page.frameLocator('iframe[title="Live demo"]');
  await expectFn(
    preview.getByRole("heading", { name: "Endpoint", exact: true }),
  ).toBeVisible();
}
