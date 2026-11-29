# Audit: OmniRoute late-evening disposition coverage, 2026-11-27

Read-only audit. No product code, tests, scripts, registration, GitHub writes, installs, live provider calls, or browser use. Only this document was written.

## Scope and artifacts

| Item | Value |
| --- | --- |
| Snapshot | `internal/docs/port-reports/2026-11-27-omniroute-late-evening-inventory.json` (schema `durindoor-upstream-open-prs/v1`) |
| Refresh report | `internal/docs/port-reports/2026-11-27-provider-late-evening-refresh.md` (commit `606498fb2b`) |
| Captured | `2026-11-27T23:49:55Z`, 7 pages at `per_page=100` |
| Repository | `cheaper-inference/OmniRoute` |
| Default branch / head | `release/v3.8.55` / `3e23a8afe026a4980926c2fcab5b1fcfabb995c4` (matches the refresh report) |
| Fixed baseline | `5f8bc1e794e0b6cfc84445be1ffa77dcd943d345` |
| Freeze inventory | `.orq/orders/freeze-inputs/omniroute-open-pr-freeze.json` (metadata, not edited) |

Existing dispositions and port reports were read only as evidence. Unchanged rows were not re-decided.

## Snapshot integrity

- 628 open PR rows, 628 unique numbers, 628 unique heads, all 628 heads full 40-hex.
- Frozen inventory: 628 rows, same number set (0 only-frozen, 0 only-snapshot). Head differs from the frozen head on 0 rows.
- Created after freeze (`2026-11-27T23:49:25Z`): 0 rows.
- Updated after freeze: 1 row, #21474 (`updatedAt 2026-11-27T23:50:54Z`). Its disposition is pending (see below). The freeze requires historical-head proof for this row, not adoption of its latest head.
- Snapshot capture (`23:49:55Z`) falls after the freeze definition (`23:49:25Z`). It matches the frozen inventory's head set, so the freeze pin is unchanged.

## Disposition reference checks

Each `disposition_ref` was resolved to its file and line, and checked for the exact 40-hex head on that line.

| Class | Rows | Notes |
| --- | ---: | --- |
| Ref resolves; head on the named line | 24 | Exact file and row. |
| Ref resolves; head on the line below the named line | 516 | Defect: the ref names the row above its own row. The head is found at `line+1` in every case. Counts are derived from `disposition_ref` plus one line. Not treated as missing. |
| Ref file missing, line out of range, or head not on either line | 0 | |
| Pending (`pending:no-exact-head-record`) | 88 | See below. |

Result: 540 non-pending rows resolve to a record that names their exact head (516 with the off-by-one defect). 0 rows name a head that is absent from their record.

### Corrected rows

- **#20673** (`feat(providers): opt-in Claude refusal explanation as assistant text`), head `f066bb7f63aa8f158bfb79e5e597472e40569159`: marked pending, but `internal/docs/port-reports/omni-20673-response-behavior-scope.md:11` and `:20` name this exact head. Correct ref: `omni-20673-response-behavior-scope.md:11`. Treated as resolved here, not as pending. The row keeps its own disposition text, which this audit did not verify.
- **#20391** (`Release v3.8.55`), head `3e23a8afe026a4980926c2fcab5b1fcfabb995c4`: this equals the default-branch head. The full head appears in `omni-20673-response-behavior-scope.md:15,22` and in the refresh report, but not as a disposition of #20391. Ambiguous; listed below.

## Disposition classes (540 resolved non-pending rows)

| Class (text on the resolved row) | Rows | Status |
| --- | ---: | --- |
| not applicable | 276 | Terminal. Includes #19874 and #20946, whose `disposition_state` is `pending-or-candidate` while the text says not applicable (label mismatch only). |
| already present | 57 | Claim needs current-head verification. See the flagged list. Not verified against source here. |
| ported | 39 | Claim needs current-head verification. See the flagged list. Not verified against source here. |
| recorded evidence (verdict not on the line) | 50 | Ambiguous. Listed below. |
| unrecorded at this head | 72 | Missing. The named record explicitly says no disposition at this head. Listed below. |
| deferred | 11 | Non-terminal. Reason on the record. |
| remaining | 4 | Non-terminal. Open work. |
| port candidate | 6 | Non-terminal. Open candidate. |
| same / out of scope | 2 | Terminal, as recorded. |
| other (cell text is prose, a list, or a multi-line fragment, not a disposition) | 23 | Ambiguous. Listed below. |

Sum: 276 + 57 + 39 + 50 + 72 + 11 + 4 + 6 + 2 + 23 = 540.

### False "ported" / "present" risk

- 96 rows claim `ported` (39) or `already present` (57). 93 of them carry the record wording `PR-level follow-up, verify head`, meaning the claim was recorded against an earlier head and still needs current-head verification. These are not counted as false. They are not proven at the current head either.
- Not verified here: whether any `ported` or `present` claim is true in the durindoor source tree. That needs source checks, which are out of scope for this unit.
- Auth and review lanes: #21440 and #21441 remain pending. #21439 cites `1072-1073-nov27-omni-21439-antigravity-signature-scope.md:14`, which says parity is not complete and missing behavior is recorded as open. It is not marked ported.

## Missing and ambiguous dispositions (listed separately)

### A. Missing: unrecorded at this head (72)

19810, 20385, 20496, 20844, 20966, 20981, 21057, 21070, 21078, 21085, 21087, 21110, 21119, 21200, 21209, 21213, 21221, 21244, 21294, 21302, 21304, 21317, 21319, 21321, 21323, 21327, 21338, 21343, 21344, 21350, 21355, 21356, 21362, 21364, 21365, 21366, 21367, 21368, 21369, 21370, 21371, 21372, 21373, 21374, 21375, 21376, 21377, 21378, 21379, 21380, 21383, 21385, 21386, 21387, 21388, 21389, 21390, 21391, 21392, 21393, 21398, 21399, 21404, 21405, 21408, 21410, 21411, 21414, 21415, 21418, 21419, 21420

### B. Missing: pending, no exact-head record (genuine, 86)

18537, 18591, 19679, 19688, 19703, 19714, 19721, 19725, 19756, 20099, 20100, 20104, 20105, 20190, 20203, 20227, 20228, 20235, 20237, 20333, 20337, 20519, 20549, 20678, 20680, 20804, 20806, 20868, 20874, 21031, 21072, 21106, 21135, 21159, 21215, 21298, 21299, 21303, 21326, 21329, 21335, 21340, 21382, 21403, 21407, 21412, 21413, 21422, 21426, 21432, 21435, 21437, 21438, 21440, 21441, 21442, 21444, 21445, 21446, 21447, 21448, 21449, 21450, 21451, 21452, 21453, 21454, 21455, 21456, 21457, 21458, 21459, 21460, 21461, 21462, 21463, 21464, 21465, 21466, 21467, 21468, 21469, 21470, 21471, 21473, 21474

### C. Ambiguous: pending but full head named elsewhere (1)

- #20391 (see above).

### D. Ambiguous: recorded evidence, verdict not on the line (50)

18142, 18313, 18575, 18673, 19621, 19626, 19632, 19639, 19687, 19718, 19720, 19729, 19762, 19764, 19878, 19963, 19972, 19980, 20001, 20062, 20063, 20074, 20093, 20107, 20129, 20172, 20189, 20196, 20205, 20210, 20230, 20232, 20233, 20239, 20335, 20343, 20375, 20396, 20461, 20655, 20666, 20683, 20693, 20721, 20960, 21051, 21055, 21144, 21156, 21216

### E. Ambiguous: cell is not a disposition (23)

19629, 19682, 19713, 19723, 20103, 20146, 20403, 20796, 21026, 21262, 21264, 21300, 21336, 21349, 21406, 21417, 21425, 21427, 21431, 21433, 21436, 21439, 21443

### F. Ambiguous: empty or label-mismatched cells

- Empty disposition cell: none.
- Label mismatch (state `pending-or-candidate`, text not applicable): #19874, #20946.

### G. Changed heads without an exact-head disposition

A head change was detected when a record names the PR number with a different full head. The check is heuristic, built from full-head and `#number` on the same record line. Of 59 such PRs, 6 have a resolved ref to the current head, #20673 is corrected above, #20391 is ambiguous, and 51 remain pending:

18537, 18591, 19679, 19688, 19703, 19714, 19721, 19725, 19756, 20099, 20100, 20104, 20105, 20190, 20203, 20227, 20228, 20235, 20237, 20333, 20337, 20519, 20549, 20678, 20680, 20804, 20806, 20868, 20874, 21031, 21072, 21106, 21135, 21159, 21215, 21298, 21299, 21303, 21326, 21329, 21335, 21340, 21382, 21403, 21407, 21412, 21413, 21422, 21426, 21432, 21435

### H. Open non-terminal rows (21)

- deferred (11): 18122, 19132, 20059, 20428, 20854, 20989, 20993, 21027, 21030, 21034, 21035
- remaining (4): 21089, 21138, 21164, 21166
- port candidate (6): 20222, 20416, 20433, 20457, 20684, 20739

### I. Ported/present claims that need current-head verification (93)

19666, 19981, 20060, 20087, 20112, 20171, 20266, 20362, 20431, 20466, 20472, 20482, 20525, 20530, 20734, 20790, 20798, 20811, 20828, 20840, 20875, 20877, 20977, 20979, 20992, 21029, 21066, 21068, 21114, 21120, 21189, 21191, 21207, 21234, 21275, 21279, 21288, 18345, 18562, 19256, 19287, 19627, 19862, 19883, 20069, 20072, 20145, 20149, 20168, 20175, 20193, 20305, 20402, 20414, 20419, 20430, 20470, 20559, 20597, 20651, 20687, 20688, 20692, 20696, 20709, 20738, 20780, 20838, 20857, 20880, 20962, 20995, 20997, 21003, 21006, 21018, 21019, 21023, 21024, 21037, 21042, 21052, 21113, 21121, 21179, 21190, 21197, 21206, 21224, 21226, 21246, 21274, 21292

Not flagged (3): 21136, 21140, 21141.

## Default-branch commit range

- `5f8bc1e7…` → `3e23a8af…`: 16 commits, all present in the local clone. `git rev-list --count 5f8bc1e7..3e23a8af` = 16, and `git rev-list --count 3e23a8af..5f8bc1e7` = 0. The baseline is an ancestor of the head.
- Recorded commit rows: 5. Exact-line refs: `6019655f2477` (`2026-11-25-morning-upstream-delta.md:340`), `98be226999f5` (`1073-nov25-am-prs.md:49`). Off-by-one refs: `1b2c183518ab`, `12dc8dd68462`, `9acd2215083c` (see the 516-row defect above).
- Pending commit rows: 11. The 3e23a8af row is ambiguous, because `omni-20673-response-behavior-scope.md` names it. The other 10 are genuinely pending: `dbe1e1f9abb7904971b9cc5ff9edc7961067e3eb`, `ef91fd917b078c4810d5a80a620941b2929bd221`, `46f38e4b0817ca11cf031c583cfb02fdcc5ea69f`, `aff99c555bde24454ddbe7d010e096f9101c3ab9`, `c7f38e8b256f0b94c7ddd6f75f0056ce11b88002`, `b7592faf1eb620c020afe2e85f732e7dbe030bf6`, `96d930fa00ddc170988e59c698ecac501f86480c`, `303d02750bce1ffb4ecf61c0c12966b4d186bc6e`, `d43552dc84002c2a513492637776f513cc7e0cc9`, `8cfdd4def8083eaefbabbf7b10a549dc0d5b7f4b`.

## Counts

- Snapshot rows: 628. Resolved non-pending: 540 (24 exact, 516 off-by-one). Pending: 88 (1 corrected to resolved, 1 ambiguous, 86 genuine).
- Missing dispositions: 72 unrecorded + 86 pending = 158.
- Ambiguous: 1 pending + 50 recorded-evidence + 23 cell-not-disposition + 2 label mismatches = 76.
- Changed-head pending (subset of the 86): 51.
- Ported/present claims needing current-head check: 93.

## Not claimed

- No global parity. This audit checks record coverage of the snapshot, not implementation parity with OmniRoute.
- Count movement from the earlier census (626 to 628) is not decomposed here. The snapshot and freeze agree on 628.
- 9router is out of scope for this unit.

## Verification

- Structure, freeze comparison, ref resolution, and commit-range checks were run locally from the artifacts and the clone. No network calls.
- `node scripts/check-docs.mjs`: exit 1. All 67 reported errors are `missing target` links in `internal/docs/port-reports/omni-nov27-160-commits-batch-2.md`, a tracked file this unit does not touch. None reference this document. Not fixed here (out of scope).
- `git diff --check`: no tracked changes; the new file was checked separately for whitespace errors.
- Evidence command (`run-isolated-evidence.py`): exit 1 for the reason above. The `test -s` step passes.
