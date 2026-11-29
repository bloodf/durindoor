# Required code heads, local inspection

Local inspection baseline: `1637b507018134b7e6a0ee99dd51a2c1dcfa4ac0`. Fourteen IDs only, in the original order. A positive row means scoped presence of the cited file at that baseline. It is not a complete pull-request port, not whole-head parity, and not proof. A helper-only slice stays a helper-only slice.

#5433 — scoped presence: `src/lib/db/migrations/039-combo-custom-prompt.js` is the storage migration for the combo prompt field, not the whole pull request; see `internal/docs/port-reports/5433-combo-custom-prompt-storage.md`.
#5423 — scoped presence: `src/lib/headroom/process.js` implements owned-port lifecycle handling; see `internal/docs/port-reports/5423-owned-headroom-lifecycle.md`.
#5393 — scoped presence: `src/app/api/auth/passkey/service.js` implements passkey ceremony handling; see `internal/docs/port-reports/5393-passkey-auth-api.md`.
#5342 — scoped presence: `open-sse/executors/codebuddy-auth.js` implements CodeBuddy API-key handling; `open-sse/services/workbuddyAuth.js` handles WorkBuddy OAuth refresh. See `internal/docs/port-reports/codebuddy-workbuddy-5342.md` for the reported scope.
#5316 — scoped presence: `open-sse/services/combo/affinity.js` implements success-committed combo affinity; see `internal/docs/port-reports/5316-success-committed-combo-affinity.md`.
#5269 — scoped presence: `open-sse/services/usage/glmResetCards.js` implements GLM reset-card inventory; see `internal/docs/port-reports/5269-glm-reset-card-workflow.md`.
#5246 — absent: the combo-specific batch model-test route and UI remain unported; see `internal/docs/port-reports/5246-5163-provider-batch-probe.md`.
#5217 — scoped presence: `cli/scripts/buildHomeArtifacts.js` excludes build-HOME artifacts during packaging; see `internal/docs/port-reports/5217-cli-build-home-exclusion.md`.
#5203 — scoped presence: `src/lib/tokenSaver/keyPolicy.js` is the per-key saver helper, not the whole pull request; see `internal/docs/port-reports/5433-5203-trusted-runtime.md`.
#5163 — scoped presence: `src/app/api/models/test/batch/route.js` implements provider batch probing; see `internal/docs/port-reports/5246-5163-provider-batch-probe.md`.
#5133 — absent: the new runner filters are present as a slice, but the existing-filter hunks remain unresolved, so the full head is incomplete; see `internal/docs/port-reports/5133-rtk-runner-filters.md`.
#5009 — absent: UsageStats still defaults to `rawModel`/`asc` instead of `lastUsed`/`desc`; see `internal/docs/port-reports/nov28-9router-existing-evidence-05.md`.
#4991 — scoped presence: `open-sse/providers/registry/opencode-go.js` defines the four frozen models; `open-sse/executors/opencode-go.js` implements Gemini transport. See `internal/docs/port-reports/4991-opencode-go-gemini.md`.
#4957 — scoped presence: `open-sse/services/usage/cloudflare.js` implements Cloudflare neuron usage; see `internal/docs/port-reports/4957-composed-cloudflare-contract.md`.
