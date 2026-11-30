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
// Two contracts live here, and they are not the same thing:
//
//   * Parent readiness - readyHome(): the home document is parsed, styled and
//     hydrated. The evidence is a real interaction: the Language picker is a
//     client component, so its listbox can only exist after React has hydrated
//     the page and handled a click.
//
//   * Frame readiness - readyHomeDemo(): the live demo iframe holds a real
//     mock dashboard rather than an empty frame. The evidence is the demo's
//     own Endpoint heading, which the demo renders only after its mock session
//     has been accepted. An axe audit of the home page also covers that frame,
//     so it has to wait for this contract instead of auditing an empty frame.

import { expect } from "@playwright/test";

/**
 * The parent home page is ready when a real client interaction answers.
 *
 * The picker is opened and closed again, so the page is left in the state the
 * navigation found it in.
 */
export async function readyHome(page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const button = page.getByRole("button", { name: "Language", exact: true });
  const listbox = page.getByRole("listbox", { name: "Language" });
  // A click that lands before React has hydrated the page is simply lost, so
  // the probe may have to click again. The bound is the suite's own expect
  // timeout and the failure stays loud: a page that never hydrates never
  // opens the picker.
  await expect(async () => {
    await button.click();
    await expect(listbox).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await page.keyboard.press("Escape");
}

/**
 * The live demo iframe is ready when its mock dashboard is really there.
 *
 * The iframe is lazy, so the demo section has to come into view before the
 * browser starts loading it.
 */
export async function readyHomeDemo(page) {
  await page.locator("#demo").scrollIntoViewIfNeeded();
  const preview = page.frameLocator('iframe[title="Live demo"]');
  await expect(
    preview.getByRole("heading", { name: "Endpoint", exact: true }),
  ).toBeVisible();
}
