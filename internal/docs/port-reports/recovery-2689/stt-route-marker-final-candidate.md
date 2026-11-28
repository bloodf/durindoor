# STT route marker final candidate

## Candidate

- Private local branch: `auth/recovery-2689-stt-route-marker-corrected`
- Exact base: `6706590fadf303ad6d82fc201409fb237d43ecf9`
- Candidate head: `98d55e2e003c450cc60f0cabd68e91ea21456349`
- Candidate tree: `c03184ab011330cc4b4137ffdcaa5c1626389b3d`
- Full candidate commit: `98d55e2e003c450cc60f0cabd68e91ea21456349`
- Changed path set: exactly `src/sse/handlers/stt.js`
- Final route blob: `83f06a237a858e9c34cdd98e2b73d462e7d90686`
- Incremental binary diff SHA256 (base to candidate): `569d4e86bd02456ac0b916441a78fe76c8c1ed71f7b3a89cd26dccfa0df9a701`
- Zero-context source hunk diff SHA256: `3509abf3b61192096ba22b230a61f057cd765150d0987daaaef052175522864e`

## Route hunk identity and scope

The source base blob is `b839549da863bc6c8d42622e8f8511e8a1cea06d`, matching the candidate base. The final blob is the exact source blob from `51356ed14c3d95b23fb0afa24d6fcfe903faa6db`. This is the `src/sse/handlers/stt.js` authored hunk from `2798fdf502a676aa51ce0385e34bc74a1615bf35`, equivalent to the source-only diff from `6706590fadf303ad6d82fc201409fb237d43ecf9` to `51356ed14c3d95b23fb0afa24d6fcfe903faa6db`.

The only code changes import `ACCEPTED_JOB_HEADER` and clone the accepted-job response while setting that header to `1`. The existing explanatory comment is documentation. The candidate changes no tests, header assertions, registration, catalog, adapters, or source-ancestry imports. Its incremental tree scope is exactly one path.

Five existing route-contract assertions remain unchanged in `tests/unit/register-native-03.test.js` (lines 403, 444, 457, 628, and 641). They distinguish the accepted-job marker behavior across the Gladia and RevAI route cases. The parent `6706590` failed 214/219 in the recorded run because accepted-job responses lacked the header.

## Execution and disposition

This is a source-only candidate with zero test or product execution. No installs or tests were run. No environment-backed execution evidence was collected; any later evidence run must use private `HOME`, `DATA_DIR`, `TMPDIR`, and cache paths under `/var/tmp`, with a maximum duration of 300 seconds.

**NOT READY** pending final independent review and the exact required gate. This report records assembly evidence only; it is not a review or gate receipt.
