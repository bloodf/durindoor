# #2034 — Codex #5141 native qualification

- Local baseline `4697907ce0b7563b720f70c60b11deecb3e4fd19`; launch head `2a7e1ae20acc50524cdb50af2df29df6d8910f2c`.
- `open-sse/executors/codex.js` Git blobs: baseline `e7309cb093bebd562713a522d17fe88dad2ffabe`; launch `7d7036bda1e5482343c80855b8331143043bdf1c`.
- Frozen `decolua/9router` #5141 base `f39d8f07481ae8518e93175f0ecaaafa61573c6c`, head `78127501f43fe96eeb2a0ba265ba1db0f1cca41a`; cached diff SHA-256 `9735b21b24a097a8f07c3d980aeb0de9de6fe55042e979aec710008a917db269`.
- The exported filter drops UUID-identified foreign reasoning and runs before stateless input normalization. Same-account invalid-encrypted-content recovery remains in the executor.
- Existing broader fixture `tests/unit/azure-codex-request-compat-1072.test.js` (launch blob `597627359250f204ee39fa54ad31e4f8a33c4441`) already exercises transform, preservation, and recovery; it was inspected, not rerun here.
- New selector: `tests/unit/codex-foreign-reasoning-5141.test.js`; two tests cover the real filter and transform, foreign ID removal, messages, tool calls and outputs, plaintext, OpenAI-sealed, id-less and unknown-ID ciphertext. Initial run: 1 file, 2 tests passed, maxWorkers=2.
- Local policy deliberately retains opaque unknown-provenance ciphertext; the frozen diff applies a `gAAAAA` prefix heuristic. This difference remains unresolved; UUID credit does not close the whole head.
- Packet B's original source-only execution records remain not-run; the new proof is separate. Four other classifications are unchanged. `register-auth-03` and `register-auth-06` remain claims, not credited before landing.
- Limits: offline focused proof only; no provider, runtime, or ciphertext policy changes, live account checks, or full suite. Final commit and post-commit gate stamps are the handoff receipt.
