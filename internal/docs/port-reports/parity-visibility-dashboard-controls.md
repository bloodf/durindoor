# Provider model visibility dashboard controls

Source: OmniRoute #21433, exact head `51315bea24c743dea91f604a5b74828ddedbcea1`, dashboard commit `d53b89874fd832a9ec59bc30c5ec37a02dc5f3aa`. The preceding scope analysis is `parity-model-visibility-routing-scope.md`.

The provider detail page offers a provider-wide combos-only default and per-model visible, combos-only, and hidden choices. The model list includes current models, matching custom models, and saved records. The scope selector writes either a global rule or one modality. It identifies inherited provider defaults, inherited global model rules, and explicit overrides. Global changes leave modality overrides in place. Saving a model sends one ID to the existing management API, then reloads its persisted state. Saving the provider default reads the current settings and node identities before updating the provider list. Failure is displayed and the user can retry; loading and pending actions prevent accidental writes.

These controls do not change disabled models, the existing catalog allowlist modal, or combo-builder options. Provider defaults remain inherited, with no generated model records. Existing server-side routing, management authorization, alias resolution, and legacy visibility precedence remain authoritative. The settings API uses a read followed by a PATCH, so concurrent edits to the provider-default list can still race; the API does not expose a transactional per-provider settings update.

## Verification

- Assigned isolated evidence command: five dashboard tests passed. The tests exercise scoped payloads, reload, preservation of another model, provider defaults, error handling and retry.
- Related isolated tests: `parity-visibility-core-storage.test.js` passed 18 tests; `parity-visibility-catalog-api.test.js` and `parity-visibility-gateway-auto.test.js` passed 35 tests together.
- Scoped ESLint passed for the changed component, integration, and test. `git diff --check` passed.
- Isolated Chromium at 375 pixels exercised a model save, reload, error display, and Tab. The screenshot was inspected and showed no horizontal overflow. This was a Vite fixture with mocked network responses, card/button components, and provider registry; it did not load the production dashboard CSS or prove production page integration, desktop layout, full keyboard navigation, or real backend persistence. Full observable UI acceptance remains unverified.
- Full CI and independent review were not run. The failure baseline and generated files were not modified.

Implementation base: `e69356476969acd969e167979ca903c82e9bfdde`. The final commit and checkout status are reported in the completion message.
