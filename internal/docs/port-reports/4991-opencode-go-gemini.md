# OpenCode Go Gemini transport and frozen models (#4991)

Source: `decolua/9router`, frozen comparison
`87a74e1bda3677193c6f71a7e2100c90311f0689...cac6299406659572f65de1da6655874dfaae1aff`.
Only packet item 4991 and its pinned diff were read; no moving upstream refs.
Diff SHA256: `f6ed4bbbdd1aa6f1060d21423fa7f413b5f97d8476aaf499e2e9439628aee7f2`.
Source files: `open-sse/executors/{default,opencode-go}.js`,
`open-sse/providers/{models/helpers,registry/opencode-go}.js`,
`tests/unit/opencode-go-{models,session}.test.js`.
Local base: `053bbc6d1aeb5daf9025c68816714ca240d78e10`.

Adds `gemini-4-argon-contributor` (Google wire), and chat-only
`longcat-2.5-preview-free`, `step-5-preview`, `beam-free`.
Google uses `https://opencode.ai/inference/go/v1/models/<model>` plus
`:generateContent` or `:streamGenerateContent?alt=sse`, with raw `x-goog-api-key`.
The executor pins the canonical transport on a request-local credential copy,
rejects unsafe model path segments, strips recognized effort suffixes, and
removes JSON model/stream selectors. Existing request/session affinity remains.
The shared DefaultExecutor changes from upstream are localized to this executor.
Existing chat, Messages, Responses and usage URLs stay under `/inference/go`.
All old model, effort, Muse, Haiku, DeepSeek, token and proxy behavior is retained.

The only shared hook is three added lines in `config/providerModels.js`:
- After declared target metadata: OpenCodeGo/ocg + `/^gemini-/i` returns `gemini`.
- At supported-format entry: the same predicate returns `["gemini"]`.
- One comment states recognition is separate from admission.
The input blob exactly matched cleared owner blob
`605072d3f680b5901c8dff137c3093d9f7b4de8b` from root
`2096830133a0243ed63ce34896c932d08ddb66f0` and public main
`4697907ce0b7563b720f70c60b11deecb3e4fd19` (no fetch needed).
No family table/helper replacement; unknown admission and other providers stay intact.

Validation: 13 scoped mock files, 119 assertions; maxWorkers=2; 300s per command.
Selectors under `tests/unit/`, all with `.test.js` suffix:
`opencode-go-gemini-4991`, `opencode-go-models`, `opencode-go-session`,
`opencode-go-effort-parity`, `opencode-go-haiku-routing`,
`opencode-go-deepseek-messages`, `opencode-go-muse-spark-responses`,
`opencode-go-usage`, `port9r-3975-opencode-go-responses-ids`,
`port-3250-opencode-go-unknown-window`, `opencode-session-canonical-id`,
`port9r-opencode-go-claude-beta-4876`, `opencode-tls-executor`.
New checks exercise the real executor with mocked successful dispatch, real strict
proxy refusal, streaming/buffered Google responses, translated OpenAI/Claude text,
all four new models, exact auth, suffix/path boundaries and credential/session isolation.
Scoped ESLint: zero errors; existing anonymous-default-export warning in registry.
Commitlint unavailable in the frozen graph (CLI/config absent); no ad-hoc install.
Full frozen root/CLI/tests dependency graphs installed with `--ignore-scripts`.
Private HOME/DATA_DIR/TMPDIR/cache/store and credential-free `env -i` used for checks.
Exact verification command and logs: `/var/tmp/port4991-private/verify.sh`, `reports/`.
No browser, e2e, Docker, live account or full suite validation; upstream acceptance
and live model availability remain unverified. No generated indices/catalog/UI edits.
Baseline unchanged. No pushes, merges, GitHub writes or additional workers.
Refs #2034.

Gate correction: use explicit request-local transport assignment; retain the exact
ordered legacy-lane assertion and separately assert the complete four-lane inventory.
Anti-slop gate: zero diagnostics across 3757 files; no baseline changes.
