"use client";

/**
 * Legacy import path for the shared Input.
 *
 * The one implementation lives in `src/shared/ui/components/Input.jsx` (the
 * Durin DS / V5 component). This module only re-exports it, so every legacy
 * importer — the shared components barrel, `./Input` imports, the production
 * story file and the tests that pin this path — keeps resolving the same
 * component and a fix lands once instead of twice (issue #2305).
 *
 * Prop names, defaults and the default export name are unchanged, and the
 * legacy-only `inputClassName` escape hatch still lands on the native input.
 * One target moved with the merge: `className` now follows the shared
 * component and styles the native input instead of the field wrapper.
 */
export { default } from "../ui/components/Input.jsx";
