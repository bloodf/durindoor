# Frozen source-proof recovery 04

Freeze: 2026-11-27T23:49:25.752045+00:00, 9router master `5ae63d22847e07042e235b40e1d926b65e509013`. Downstream inspected at `1106e52b962913b4b44ba76bc56d03288c721eb3`. The five primary rows remain unresolved below where behavior differs or needs verification. Earlier batch exclusions are historical scope decisions, not proof of non-applicability. This report does not establish overall parity or authorize implementation. Root coordinates gaps; the review lane retains the merge lock and OmniRoute implementation ownership.

The exact base-to-head GitHub compare diffs linked below were retrieved without credentials. REST compare requests for all five returned HTTP 403, `API rate limit exceeded`; the pinned `.diff` endpoints returned HTTP 200. The local Git object check for the first head failed, and no current PR revision or upstream head was queried. Source inspection and existing test code are evidence of contracts, not test execution or live-provider proof.

## Row 472: #4541

Primary [row 472, line 28](9router-freeze-pr-dispositions-0451-0475.md), and [prior row 279, line 45](open-prs-nov25-07.md). Base `1855aa44473e88feac9d3f131b9c0c5fc9706b68`; head `20dd4467c1e0055b8e7fa86b27ecf6cb82c42c7b`. [Pinned comparison](https://github.com/decolua/9router/compare/1855aa44473e88feac9d3f131b9c0c5fc9706b68...20dd4467c1e0055b8e7fa86b27ecf6cb82c42c7b.diff).

The 30-file comparison covers documentation and changelog; key editor and endpoint UI; key CRUD, model catalogue and dashboard guard; permission normalization, request key extraction, SQLite schema/migration/repository and local DB; chat/auth/key-access enforcement; and nine unit/integration test files. Its policy unions provider and individual-model grants, supports forced provider or model, filters model listings, and checks dispatch and fallback paths. Existing downstream [policy enforcement, lines 14-37 and 131-148](../../../src/sse/services/apiKeyPolicy.js) supports exact model access and [policy validation, lines 17-43](../../../src/lib/db/helpers/apiKeyPolicy.js) includes model-access rules. [Chat, lines 180-190](../../../src/sse/handlers/chat.js) also restricts combos; [key limits tests, line 62](../../../tests/unit/api-key-limits.test.js) exercise persisted model-access rules. These overlap, but do not establish the source's provider-grant union, forced routing, catalogue and fallback contract.

**Disposition: unresolved behavior gap.** Root/auth owners should compare the existing policy and authorization claims across every changed service, UI and catalogue boundary, especially forced routing and fallback, before deciding any implementation; do not duplicate existing controls.

## Row 473: #4538

Primary [row 473, line 29](9router-freeze-pr-dispositions-0451-0475.md), and [prior row 280, line 46](open-prs-nov25-07.md). Base `a99cf57239ff778b61e434c2786009d5ed1c412c`; head `2ffd4c7be91da6fe48e7b6ac556ea7eaf2d6636f`. [Pinned comparison](https://github.com/decolua/9router/compare/a99cf57239ff778b61e434c2786009d5ed1c412c...2ffd4c7be91da6fe48e7b6ac556ea7eaf2d6636f.diff).

The 31 changed files cover instructions and compose, chat core streaming/non-streaming request detail, key and request-detail dashboard UI, key/usage/model APIs including v1beta, dashboard guard, SQLite adapter/driver/schema/repositories/settings, local and usage DB, chat/auth/model ACL, and two unit test files. Source adds key model rules and filtering, and threads key/customer/client IP into request details with customer/key filters. Downstream already has [model policy enforcement, lines 148-188](../../../src/sse/services/apiKeyPolicy.js), [model-access rule validation, lines 91-113](../../../src/lib/db/helpers/apiKeyPolicy.js), and [request-detail persistence and retrieval, lines 127-132 and 220-242](../../../src/lib/db/repos/requestDetailsRepo.js). [Authorization route tests, line 337](../../../tests/unit/security-authorization-routes.test.js) include a key model policy. Those facts do not prove equivalent wildcard/alias/combination enforcement or customer/IP capture and admin filtering through both stream paths.

**Disposition: unresolved behavior gap.** Review existing root/auth and request-logging claims against the pinned ACL, key transport, catalogue, DB migration, admin filtering and stream/non-stream contracts before any separate work.

## Row 538: #4374

Primary [row 538, line 19](9router-freeze-pr-dispositions-0526-0550.md), [prior row 326, line 12](open-prs-nov25-09.md), and the related [#4379 note, line 11](1072-nov22-verify-9e00.md). Base `f01fb909e37189008080632ddaf404f096345cde`; head `3de3e6a82b0c7f955c7e0ff670fb26d22fd41055`. [Pinned comparison](https://github.com/decolua/9router/compare/f01fb909e37189008080632ddaf404f096345cde...3de3e6a82b0c7f955c7e0ff670fb26d22fd41055.diff).

All six files concern Docker documentation, version detection and update routes, sidebar flow, updater config, and mocked route tests. The source advertises `docker-auto` when a trigger file is configured, writes a host-watcher request without mounting the Docker socket, and polls for the target version; otherwise it shows a manual Compose command. Downstream [version route, lines 39-44](../../../src/app/api/version/route.js) reports version and tray mode, while [update route, lines 26-75](../../../src/app/api/version/update/route.js) resolves a pinned npm package and launches the CLI updater. The source tests mock Docker and filesystem behavior; they are not live Docker proof.

**Disposition: unresolved behavior gap.** The host-watcher trigger and Docker-specific dashboard/version contract are not demonstrated by the local npm updater. Assess product and deployment ownership, including the related #4379 claim, before any change.

## Row 542: #4367

Primary [row 542, line 23](9router-freeze-pr-dispositions-0526-0550.md), and [prior verification, line 8](1072-nov22-verify-9e00.md). Base `f01fb909e37189008080632ddaf404f096345cde`; head `6ffe494453db277388f9d54def80c62f3e1fb02b`. [Pinned comparison](https://github.com/decolua/9router/compare/f01fb909e37189008080632ddaf404f096345cde...6ffe494453db277388f9d54def80c62f3e1fb02b.diff).

All four files add Malay literals and register `ms` in locale configuration, language switcher and locale constants. Downstream [supported locales, lines 1-36](../../../src/i18n/config.js) omit `ms`; the existing [Indonesian parity test, lines 6-10](../../../tests/unit/i18n-id-parity.test.js) covers a different locale. The prior batch excluded i18n, but this tree does ship a locale system.

**Disposition: unresolved behavior gap.** Malay selection and the corresponding literal catalogue need assessment and focused locale coverage; the earlier batch exclusion does not decide product scope.

## Row 543: #4366

Primary [row 543, line 24](9router-freeze-pr-dispositions-0526-0550.md), and [prior row 330, line 16](open-prs-nov25-09.md). Base `f01fb909e37189008080632ddaf404f096345cde`; head `5bd5f8884043c4a2aec258ff632c18f74b561c78`. [Pinned comparison](https://github.com/decolua/9router/compare/f01fb909e37189008080632ddaf404f096345cde...5bd5f8884043c4a2aec258ff632c18f74b561c78.diff).

The single changed source file adds seven short public IDs mapped to NVIDIA-hosted upstream IDs, marks Llama vision, replaces the full ultra ID with a short alias, and adds `stt` to service kinds; the Parakeet STT entry existed in the base. Downstream [NVIDIA registry, lines 54-60 and 87-88](../../../open-sse/providers/registry/nvidia.js) contains several corresponding full IDs, and [lines 113-123](../../../open-sse/providers/registry/nvidia.js) register Parakeet, STT and its endpoint. [Catalog test, lines 9-16](../../../tests/unit/port9r-nvidia-existing-catalog-5780.test.js) covers other hosted IDs; [NVIDIA model test, lines 9-24](../../../tests/unit/provider-models-nvidia.test.js) covers a different alias. These tests do not establish the seven short aliases, vision flag, or every model in the pinned source.

**Disposition: unresolved behavior gap.** Compare public ID aliases, vision metadata, missing model entries and STT language parameter against existing dispatch and catalog policy; registry and service-kind presence alone do not prove the source contract. No live NVIDIA call was made.
