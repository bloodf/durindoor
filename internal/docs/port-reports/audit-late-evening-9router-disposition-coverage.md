# 9router late-evening disposition coverage audit, 2026-11-28

Read-only audit of the 9router open-PR snapshot from `provider-upstream-late-evening-refresh` (commit `606498fb2b`, gate pass, integrated). No product code, tests, scripts, provider calls, GitHub writes, or PR/issue actions. Only this report is written.

## Sources and pins

| Artifact | Pin |
|---|---|
| Snapshot `internal/docs/port-reports/2026-11-27-9router-late-evening-inventory.json` | sha256 `162a87584a43eab905c41f588774b7b848c606fb990da4455b58f9638b9e9f15`; schema `durindoor-upstream-open-prs/v1`; repository `decolua/9router`; captured `2026-11-27T23:49:55Z`; default `master 5ae63d22847e07042e235b40e1d926b65e509013`; 1375 rows over 14 pages |
| Frozen census `.orq/orders/freeze-inputs/9router-open-pr-freeze.json` | sha256 `b69a288048a9467df5df26eb80b197fac0d4fc1e9fec3d046b68a2986315027a`; freeze head `5ae63d22847e07042e235b40e1d926b65e509013`; defined `2026-11-27T23:49:25.752045+00:00`; count 1375 |
| Refresh report `internal/docs/port-reports/2026-11-27-provider-late-evening-refresh.md` | 9router default unchanged from fixed baseline (0 commits) |
| Disposition records `internal/docs/port-reports/*.md` | read in place; cited by the snapshot's `disposition_ref` |

## Structural checks

| Check | Result |
|---|---|
| Rows | 1375 |
| Unique PR numbers | 1375 / 1375 |
| Unique head SHAs | 1375 / 1375 |
| Heads matching `[0-9a-f]{40}` | 1375 / 1375 |
| Snapshot PR set equals frozen census PR set | yes: 1375 both, 0 only-snapshot, 0 only-census |
| Heads changed versus frozen census | 0 (no changed-head gap) |
| Census rows created after freeze / updated after freeze | 0 / 0 |
| Snapshot default head equals freeze head | yes, `5ae63d22847e07042e235b40e1d926b65e509013` |
| `disposition_ref` file present | 1375 / 1375 |
| `disposition_ref` line names the exact head | 141 / 1375 |
| `disposition_ref` line off by one (head and PR number found on the next line) | 1234 / 1375 |
| `disposition_ref` names no head at either line | 0 / 1375 |
| Rows with no disposition record (missing) | 0 |

**Reference defect (not a missing disposition).** All 1234 off-by-one refs point to `2026-11-27-full-parity-refresh.md`, one line above the table row that carries the same PR number and head. The snapshot's strict exact-row rule is therefore not met for these rows. The disposition text is resolved from the next line and is counted below by that text. Correcting the refs is a root-owned snapshot change; this audit does not rewrite the snapshot.

## Default-branch commit-range coverage

- Fixed baseline and live default both `5ae63d22847e07042e235b40e1d926b65e509013`. Range is 0 commits, so there are no unrecorded default-branch commits to disposition.
- The freeze head `5ae63d22…` is named by 66 existing records under `internal/docs/port-reports/`.
- The earlier boundary `93bb01e1afe8edb6bfd719da584680b09381c66e` resolves as a commit in this repo. It is not repeated here.
- Prior unchanged dispositions were not re-reviewed.

## Disposition counts

Counts come from the cited line: the table's disposition cell for the full-parity rows (after the off-by-one fix), and the cited line for all others. Counts sum to 1375.

| Label | Rows |
|---|---:|
| Explicit `already present` | 414 |
| Explicit `ported` (includes `ported in this change`) | 211 |
| Explicit `not applicable` | 296 |
| Explicit `deferred` | 65 |
| Explicit `out of scope` | 6 |
| Explicit `superseded` | 1 |
| Explicit pending: `port candidate` (state `pending-or-candidate`) | 37 |
| Active claim (state `claimed`) | 20 |
| Ambiguous: `Recorded evidence; verdict may be in report body` | 198 |
| Ambiguous: keyword present on cited row, cell not isolated | 77 |
| Ambiguous: no explicit disposition keyword on cited line | 50 |
| Missing: no record for head | 0 |
| **Total** | **1375** |

The `ported`, `already present`, and `not applicable` labels are checked at the label level only. Their truth against source was not re-verified, by design. No `ported` or `already present` label sits on a `pending-or-candidate` or `claimed` row. One label conflict exists: #4699 is `claimed` but its cited line says `Not applicable` (see the list below).

## Active claims

Auth and review-lane claims stay pending or staged, not ported, until shipped. This audit does not verify them. Affected areas include qwen/qwOAuth, Gemini/Antigravity 21439–21441, private Bedrock embedding and public registration, QwenCloud qwc2034, SenseNova and SigV4 discovery, Scribe STT, TokenRouter 3047, GapGPT, and the BytePlus / Nara / xKiro / OpenRouter free-catalog items.

## Missing and ambiguous dispositions

Listed separately. None of these rows is marked ported or present by this audit.

**Missing (0):** none.

**Explicit pending, port candidate (37):** #360, #410, #1264, #1297, #1301, #1317, #1332, #1335, #1346, #1383, #1384, #1385, #1387, #1388, #1392, #1395, #1401, #1599, #1959, #2672, #2796, #3411, #3504, #3629, #3657, #3665, #3863, #3870, #3871, #3936, #3987, #4057, #4412, #4636, #5135, #5730, #5864

**Active claim, not ported (20):** #4010, #4025, #4027, #4029, #4030, #4047, #4055, #4060, #4064, #4066, #4067, #4147, #4159, #4185, #4341, #4348, #4372, #4373, #4475, #4699. The 19 non-#4699 rows cite one shared paragraph in `9router-provider-dispositions-4000-4499-nov27.md:40` that says the changed-file candidates were not reviewed to a final disposition. #4699 is claimed but its cited line says `Not applicable to provider/connection parity`. Resolve that before either label is used.

**Ambiguous, verdict in report body (198):** #297, #392, #412, #568, #1761, #1781, #1784, #1797, #1801, #1824, #1921, #2550, #2554, #2589, #2647, #2668, #2691, #2699, #2783, #2787, #2799, #2800, #2801, #2809, #2811, #2848, #2849, #2850, #2853, #2857, #2946, #2954, #2997, #3026, #3048, #3055, #3058, #3064, #3163, #3181, #3190, #3194, #3219, #3250, #3259, #3310, #3314, #3321, #3331, #3342, #3348, #3352, #3357, #3361, #3373, #3386, #3387, #3394, #3408, #3433, #3457, #3471, #3481, #3487, #3495, #3506, #3513, #3515, #3518, #3519, #3523, #3524, #3526, #3527, #3534, #3540, #3543, #3544, #3601, #3610, #3611, #3638, #3645, #3652, #3664, #3689, #3693, #3713, #3757, #3770, #3771, #3772, #3793, #3837, #3843, #3852, #4267, #4278, #4280, #4286, #4287, #4292, #4298, #4305, #4324, #4330, #4332, #4336, #4340, #4363, #4376, #4381, #4386, #4387, #4389, #4393, #4396, #4413, #4427, #4437, #4439, #4442, #4457, #4472, #4477, #4486, #4490, #4511, #4513, #4518, #4522, #4534, #4559, #4576, #4579, #4581, #4583, #4584, #4585, #4586, #4607, #4610, #4611, #4619, #4621, #4627, #4628, #4632, #4633, #4634, #4635, #4642, #4649, #4958, #4965, #4973, #4976, #5019, #5032, #5039, #5053, #5166, #5222, #5237, #5238, #5241, #5250, #5264, #5276, #5279, #5280, #5286, #5316, #5324, #5326, #5327, #5331, #5336, #5374, #5420, #5465, #5496, #5511, #5545, #5548, #5712, #5725, #5733, #5754, #5775, #5780, #5781, #5782, #5792, #5793, #5802, #5837, #5840

**Ambiguous, keyword on cited row but cell not isolated (77):** #2001, #2006, #2009, #2018, #2020, #2030, #2045, #2053, #2063, #2068, #2091, #2111, #2112, #2123, #2124, #2127, #2128, #2137, #2140, #2143, #2152, #2154, #2156, #2166, #2171, #2172, #2177, #2178, #2183, #2190, #2203, #2210, #2216, #2234, #2235, #2245, #2247, #2253, #2266, #2284, #2285, #2291, #2292, #2294, #2295, #2301, #2312, #2313, #2340, #2343, #2345, #2355, #2361, #2364, #2373, #2378, #2390, #2414, #2415, #2422, #2437, #2439, #2443, #2452, #2453, #2454, #2459, #2462, #2465, #2474, #3842, #4227, #4429, #4460, #4467, #4469, #4492

**Ambiguous, no explicit disposition keyword on cited line (50):** #474, #576, #1615, #1636, #3047, #3311, #3350, #3363, #3366, #3376, #3584, #3614, #3632, #3635, #3654, #3849, #3969, #3971, #3991, #4089, #4468, #4515, #4525, #4593, #4623, #4625, #4641, #4945, #4956, #5161, #5199, #5293, #5547, #5571, #5702, #5731, #5796, #5798, #5838, #5852, #5865, #5866, #5869, #5878, #5882, #5884, #5887, #5891, #5904, #5906

## Not claimed

- This is not global parity. It covers the 9router snapshot only.
- OmniRoute is out of scope; the review lane owns it.
- Freeze-census rows are verified for identity against the snapshot. Each is not verified for behavioral completeness.
- The snapshot's `disposition_state` is informational. Labels here come from the cited text.
