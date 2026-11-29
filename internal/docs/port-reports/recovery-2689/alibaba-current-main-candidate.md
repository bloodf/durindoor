# Alibaba video fixture candidate on merged Train9 main

## Candidate identity

- Base: `6b7b42834da133ae28d01e1eb3f521cbacd42b58`
- Base tree: `61df5ae7c35fc69e599a2b969b14ff17838652f0`
- Candidate branch: `auth/2034-alibaba-video-fixture-current-main` (local only)
- Candidate head: `4d6511b4e436172e6ea081b2c1318d66cc18b090`
- Candidate tree: `9b5d2c75b1abf0742740174f5e98d54261a35f71`
- Parent: exactly the base above
- Candidate diff SHA-256 (`git diff --binary BASE HEAD`): `eb831d2659983c1159f6c26cb9684d937945012d86f15c49fe609e1deb62cbcb`
- Changed paths: only `tests/unit/alibaba-video-registration-extended.test.js`
- Candidate fixture blob: `02c5cf5a29f5b920fed456477a6e202e58185f89` (matches required blob)

## Source delta and closure

Mechanically applied only the fixture-file delta from source commit `e6a7dbc67fd3cc0232dc58c8f867377368887d0b`. The stable patch ID for that single-file delta is `acee65d4436e37e6ed99f4fdf410e6fcb1ccdc5b`. The source fixture blob is identical to the required final blob. No integration ancestry or other source files were included.

Base already contains `tests/unit/helpers/closeAdapterWithin.js` (blob `dae325b3d356677f5d23c368f0862082b0e4bede`), including its `node:path` import. The fixture imports `fs`, `path`, and Vitest lifecycle functions, plus that helper. The candidate preserves the base cases, models, assertions, and deadlines; the authored private database-path assertion is present.

The candidate commit subject is `test(providers): isolate Alibaba video fixture storage per file`, with `Refs #2034` in the body and the existing opaque mechanical-assembly identity.

## Scope and status

This is a test-fixture-only candidate. Existing fixture comments document the storage isolation. No product or public documentation changes were made. Parent #2732's `closeAdapterWithin` helper is already in the specified base.

No installs or tests were run, per task constraints. The prior head was source-reviewed and its focused 113/113 result is not evidence for this new head. The exact candidate head still needs its own applicable gate and final artifact review. This report makes no READY claim.
