#5433 — ported: `src/lib/db/migrations/039-combo-custom-prompt.js` implements the combo prompt field; see `internal/docs/port-reports/5433-combo-custom-prompt-storage.md`.
#5423 — ported: `src/lib/headroom/process.js` implements owned-port lifecycle handling; see `internal/docs/port-reports/5423-owned-headroom-lifecycle.md`.
#5393 — ported: `src/app/api/auth/passkey/service.js` implements passkey ceremony handling; see `internal/docs/port-reports/5393-passkey-auth-api.md`.
#5342 — ported: `open-sse/executors/codebuddy-auth.js` implements CodeBuddy API-key handling; `open-sse/services/workbuddyAuth.js` handles WorkBuddy OAuth refresh. See `internal/docs/port-reports/codebuddy-workbuddy-5342.md` for the reported scope.
#5316 — ported: `open-sse/services/combo/affinity.js` implements success-committed combo affinity; see `internal/docs/port-reports/5316-success-committed-combo-affinity.md`.
#5269 — ported: `open-sse/services/usage/glmResetCards.js` implements GLM reset-card inventory; see `internal/docs/port-reports/5269-glm-reset-card-workflow.md`.
#5246 — absent: the combo-specific batch model-test route and UI remain unported; see `internal/docs/port-reports/5246-5163-provider-batch-probe.md`.
#5217 — ported: `cli/scripts/buildHomeArtifacts.js` excludes build-HOME artifacts during packaging; see `internal/docs/port-reports/5217-cli-build-home-exclusion.md`.
#5203 — ported: `src/lib/tokenSaver/keyPolicy.js` resolves per-key saver flags; see `internal/docs/port-reports/5433-5203-trusted-runtime.md`.
#5163 — ported: `src/app/api/models/test/batch/route.js` implements provider batch probing; see `internal/docs/port-reports/5246-5163-provider-batch-probe.md`.
#5133 — absent: the new runner filters are ported, but the existing-filter hunks remain unresolved, so the full head is incomplete; see `internal/docs/port-reports/5133-rtk-runner-filters.md`.
#5009 — absent: UsageStats still defaults to `rawModel`/`asc` instead of `lastUsed`/`desc`; see `internal/docs/port-reports/nov28-9router-existing-evidence-05.md`.
#4850 — incomplete: `open-sse/services/routeAttribution.js` is only the attribution foundation; compact caller integration is unproved and the module has no production importer. The cited unit test covers nested combos, not compact caller integration. The whole frozen head remains incomplete; see `internal/docs/port-reports/4850-route-attribution-contract.md`.
#4991 — ported: `open-sse/providers/registry/opencode-go.js` defines the four frozen models; `open-sse/executors/opencode-go.js` implements Gemini transport. See `internal/docs/port-reports/4991-opencode-go-gemini.md`.
#4957 — ported: `open-sse/services/usage/cloudflare.js` implements Cloudflare neuron usage; see `internal/docs/port-reports/4957-composed-cloudflare-contract.md`.
