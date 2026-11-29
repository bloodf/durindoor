# Frozen 9router open-PR disposition coverage

Freeze: `2026-11-27T23:49:25.752045+00:00`; master `5ae63d22847e07042e235b40e1d926b65e509013`. Input: `.orq/orders/freeze-inputs/9router-open-pr-freeze.json` in the coordinator checkout. This is a structural reconciliation of that immutable 1,375-row observation and the 55 completed batch reports. It is not a review approval, merge gate waiver, or a fresh upstream or behavioral audit.

## Coverage result

All 1,375 snapshot PR numbers are unique and every head is a 40-character hexadecimal pin. Each snapshot number and exact head occurs together in exactly one primary table row in its assigned 25-row report: 1,375 matches, zero missing assignments and zero duplicate assignments. The check used the named table row, not a PR mention elsewhere in a report. Every batch contains its 25 assigned matches. This does not independently establish the truth, completeness, or current status of any disposition. The snapshot is an observed open-PR inventory; its own limits and collection timing remain part of the evidence boundary.

The table below counts the report labels as recorded, not independently verified terminal decisions. Qualified labels remain qualified. A port candidate, unresolved item, partial implementation, unavailable source, title-only inference or lane assignment is not a terminal whole-PR disposition. Even a ported, present or not-applicable label must be read with the linked row and its evidence; this reconciliation does not upgrade a weak label into proof.

| Recorded label | Rows |
| --- | ---: |
| already present | 487 |
| unresolved | 353 |
| ported | 272 |
| port candidate | 156 |
| not applicable | 61 |
| superseded | 19 |
| ported, adapted | 7 |
| ported with adaptation | 3 |
| already present, adapted | 3 |
| ported with justified exclusion | 3 |
| ported with documented differences | 2 |
| ported with limitation | 1 |
| ported with exclusions | 1 |
| not ported (declined); the rest already present | 1 |
| ported, with excluded subsystem | 1 |
| not applicable with documented differences | 1 |
| already present with documented differences | 1 |
| already present / superseded | 1 |
| port candidate / partial | 1 |
| unresolved / partial | 1 |

## Evidence and limits

Ported examples with recorded downstream PR evidence include [row 146, #5574](9router-freeze-pr-dispositions-0126-0150.md), line 31, which cites DurinDoor #2072 and an adaptation, and [row 149, #5563](9router-freeze-pr-dispositions-0126-0150.md), line 34, which cites #2068 and #2080. The batch rows contain the precise pins, implementation and test references, and any deliberate differences. A `ported` label alone does not supply a downstream PR number: [row 1353, #466](9router-freeze-pr-dispositions-1351-1375.md), line 11 expressly records none. Do not invent one.

Already-present examples are [row 3, #5903](9router-freeze-pr-dispositions-0001-0025.md), line 11, with translator and test references, and [row 1354, #448](9router-freeze-pr-dispositions-1351-1375.md), line 12, with policy, API and UI counterparts and an explicit cache difference. For a justified non-applicable example, [row 1360, #410](9router-freeze-pr-dispositions-1351-1375.md), line 18 identifies the per-connection cooldown alternative and why the source policy is unsuitable. These are recorded source and historical test references, not newly rerun tests.

Unavailable source is a proof gap, not a disposition. For example, [row 104, #5711](9router-freeze-pr-dispositions-0101-0125.md), line 12 records an immutable-compare HTTP 403 and leaves complete scope and persistence unknown; [row 112, #5684](9router-freeze-pr-dispositions-0101-0125.md), line 20 records the same retrieval barrier for a different payload. Those are separate work items, not one inferred behavioral gap. Where a report documents a successful pinned diff fallback, use that specific receipt rather than assuming all 403s remain unavailable. The worklist preserves each batch row’s own source status and proof needed.

Some report rows record mocks, static inspection, or earlier test results. None establishes a live provider, real account, browser, deployment, or performance result unless the cited receipt explicitly says so. A local filename, PR title, or lane owner does not establish behavioral equivalence. Resolve contradictory or incomplete prior evidence at the exact frozen head; do not infer closure from this index.

## Separate default-branch commit boundary

[Frozen commit coverage](v5-9router-frozen-commit-coverage.md) records the release commit `5ae63d22847e07042e235b40e1d926b65e509013` as not applicable and its parent `6b8b7ceb9f8809b6df73a4c3bf4d6c98295cd734` as ported. Its checked interval from the recorded boundary to the identical frozen master contains zero commits. That says nothing about the completeness or correctness of older pre-boundary commit ledgers, which the report did not re-audit. The known evidence gap is independent verification of those older per-commit dispositions and their completeness; no specific missing 9router SHA is established by that report. The [earlier coverage audit](audit-late-evening-9router-disposition-coverage.md) also limits its zero-commit statement to that interval. Open-PR row coverage cannot establish pre-freeze commit parity.

## Bounded remaining work

The 511 rows explicitly labelled candidate, unresolved or partial are listed individually below. Each row is one bounded intake unit; follow its exact report row for the concrete gap, local targets, prior evidence, source-retrieval status and test targets. Do not repeat already documented source work. Resolve or split mixed-scope rows before assigning a terminal whole-PR outcome. Pins are copied from the snapshot; use the report’s pinned base where a comparison is needed. The index does not group different root gaps.

| Snapshot row | Frozen PR and head | Recorded label | Evidence and next action |
| ---: | --- | --- | --- |
| 1 | #5906 `409f7623346382a3d544d0f32bf559d409e7a3fe` | unresolved | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 9: Resolve the recorded behavior or evidence gap. |
| 5 | #5901 `f4e2d490fc31739eb3c163538f78ed93b835f182` | port candidate | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 13: Resolve the recorded behavior or evidence gap. |
| 10 | #5896 `aff7f53670f8e1f7b12e476982e034662a585a96` | unresolved | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 18: Resolve the recorded behavior or evidence gap. |
| 11 | #5895 `75af2797f43e094b8643c21a2ae0f57547576e81` | unresolved | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 19: Resolve the recorded behavior or evidence gap. |
| 13 | #5891 `5996db2122ff6bce5ec9dd11262dbe91893f50d0` | port candidate | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 21: Resolve the recorded behavior or evidence gap. |
| 17 | #5887 `9117f9e12c020cc502c797daefbe4566093d2df9` | unresolved | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 25: Resolve the recorded behavior or evidence gap. |
| 19 | #5884 `d363dd0365d6ba523d97dead76180e5127d05cbb` | port candidate | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 27: Resolve the recorded behavior or evidence gap. |
| 20 | #5882 `dd67a0af2d579f9ed860eecba007c2598ae8fedb` | port candidate | [Batch row](9router-freeze-pr-dispositions-0001-0025.md), line 28: Resolve the recorded behavior or evidence gap. |
| 28 | #5870 `edd5fc891d3541733094c7173894af544419129c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 9: Resolve the recorded behavior or evidence gap. |
| 29 | #5869 `eb845fe97908471be49cf5df4f8072575f3b86ac` | port candidate | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 10: Resolve the recorded behavior or evidence gap. |
| 30 | #5868 `092ed0d8147bec7026e41bd894611202a64f509f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 11: Resolve the recorded behavior or evidence gap. |
| 31 | #5867 `57529967df0e935e5eeba324734fa3064e1d16fa` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 12: Resolve the recorded behavior or evidence gap. |
| 32 | #5866 `0f78c6ff29445e71f2ed6d5b30b25e39e1bd1f69` | port candidate | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 13: Resolve the recorded behavior or evidence gap. |
| 33 | #5865 `5a4103c928bf2694ae08a56a37538f038cd0bf17` | port candidate | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 14: Resolve the recorded behavior or evidence gap. |
| 34 | #5864 `6b82c6b3248f315cc75ff6913d3703efc6b32c20` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 15: Resolve the recorded behavior or evidence gap. |
| 35 | #5863 `5c01cd6167bcd122a3977655dca10242341ede5b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 16: Resolve the recorded behavior or evidence gap. |
| 37 | #5861 `237d24e54766b6284a6457d03a1a7aa22f09026c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 18: Resolve the recorded behavior or evidence gap. |
| 41 | #5853 `ae976456cf116db36ba104839eb88446ea9f8c0c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 22: Resolve the recorded behavior or evidence gap. |
| 42 | #5852 `b2d6ef6d1684a1c4fd1e38b964e4f8b1fcaefcfc` | port candidate | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 23: Resolve the recorded behavior or evidence gap. |
| 44 | #5850 `ff600ec3ef0fce1126c6b899ed7d455c1676b1d2` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 25: Resolve the recorded behavior or evidence gap. |
| 45 | #5847 `cf1b672f762ccf03808e622e52372fb46aaba8f8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 26: Resolve the recorded behavior or evidence gap. |
| 46 | #5846 `b3dd2f6818e662c95def950854529bb20c64e5d1` | unresolved | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 27: Resolve the recorded behavior or evidence gap. |
| 50 | #5838 `3a69db97c8e9ce33da1e53ec9b1579f2e6dd4378` | port candidate | [Batch row](9router-freeze-pr-dispositions-0026-0050.md), line 31: Resolve the recorded behavior or evidence gap. |
| 51 | #5837 `b1857d67b9ef88e16f3c8638263200b9388e3046` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 7: Resolve the recorded behavior or evidence gap. |
| 52 | #5836 `515f25e00057c44eb90332a617aa115ffa10e430` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 8: Resolve the recorded behavior or evidence gap. |
| 53 | #5834 `e546a7a1e2f95c81dba71c3316885da8ccfac35a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 9: Resolve the recorded behavior or evidence gap. |
| 54 | #5832 `cfb96c06c950a25df850db2db962a10b58bcb54e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 10: Resolve the recorded behavior or evidence gap. |
| 55 | #5831 `ea378f6ee95e5cc13ceb8676d7d9ceface15508f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 11: Resolve the recorded behavior or evidence gap. |
| 56 | #5829 `fcffbb93c39f2fdf255297c288e13c67202424f3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 12: Resolve the recorded behavior or evidence gap. |
| 57 | #5825 `6827da3883210199d81279b0670062da4c7a751d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 13: Resolve the recorded behavior or evidence gap. |
| 63 | #5809 `ffc4f639c0fac6e697b6a57a7b991b02a1c78bd8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 19: Resolve the recorded behavior or evidence gap. |
| 65 | #5807 `3f718d541c5aeb8affd901529661fb07a565583e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 21: Resolve the recorded behavior or evidence gap. |
| 66 | #5806 `6be08ee97fac92c1a8e5b990f334791300d44861` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 22: Resolve the recorded behavior or evidence gap. |
| 67 | #5805 `521c56875de66cd7e50bae8f4bf79c38c78728bf` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 23: Resolve the recorded behavior or evidence gap. |
| 68 | #5804 `b9de67f168bf9674521994a7e2c3a217c8217eb8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 24: Resolve the recorded behavior or evidence gap. |
| 74 | #5792 `621383bf7e50b17af876326ed4413e2c7d4164a3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0051-0075.md), line 30: Resolve the recorded behavior or evidence gap. |
| 78 | #5781 `3b3f36b3c91a6989ea68f2f4bb70257b574b6966` | unresolved | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 11: Resolve the recorded behavior or evidence gap. |
| 79 | #5780 `3b2341aa6eb0236b2171959ce418e0ce7f3166e2` | unresolved | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 12: Resolve the recorded behavior or evidence gap. |
| 82 | #5771 `1cf58c3b9b18b72214e8aebdeba30737710cab12` | port candidate | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 15: Resolve the recorded behavior or evidence gap. |
| 84 | #5758 `7fdfe8f15aead4119d3c00eaf83693338064a222` | port candidate | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 17: Resolve the recorded behavior or evidence gap. |
| 86 | #5755 `56c241cb77b6a84d4a3842980611ffc30e1001c2` | port candidate | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 19: Resolve the recorded behavior or evidence gap. |
| 87 | #5754 `43d49d2258e6a9206476424ccca62b0b520c96b9` | unresolved | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 20: Resolve the recorded behavior or evidence gap. |
| 91 | #5742 `8836166c105effc95450525d444b335e5cac584e` | port candidate | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 24: Resolve the recorded behavior or evidence gap. |
| 95 | #5731 `96ad0cad403aabcf79e23e3721265f04ea36cb56` | port candidate | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 28: Resolve the recorded behavior or evidence gap. |
| 99 | #5727 `d1cb1edb27a40d8c9f9b505e68871d23ba549849` | unresolved | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 32: Resolve the recorded behavior or evidence gap. |
| 100 | #5725 `68470e531768dcfeba095cda24ebd50b25ed5905` | unresolved | [Batch row](9router-freeze-pr-dispositions-0076-0100.md), line 33: Resolve the recorded behavior or evidence gap. |
| 104 | #5711 `882ffa54465fac1968acf6f75fdd7a93593ab526` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 12: Resolve the recorded source and behavior gaps. |
| 108 | #5702 `37ff0d9899fc7a39e02bf1c7ea9687e5c0c97580` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 16: Resolve the recorded source and behavior gaps. |
| 112 | #5684 `4e9bfccaf90dfe0a230b39579201f5e98f3c33e6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 20: Resolve the recorded behavior or evidence gap. |
| 113 | #5678 `bedf140d74065f94eecaa22b3be46cf26fc6f55a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 21: Resolve the recorded source and behavior gaps. |
| 119 | #5658 `ccf12b56365dc350263a19233276dd3dba621c8b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 27: Resolve the recorded behavior or evidence gap. |
| 121 | #5655 `fa407b2f9e6d807409cbeaffe31e460714ee11bc` | unresolved | [Batch row](9router-freeze-pr-dispositions-0101-0125.md), line 29: Resolve the recorded source and behavior gaps. |
| 127 | #5626 `b0c0f64c346ed9057d33b19dfe164e6c1e41880f` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 12: Resolve the recorded behavior or evidence gap. |
| 130 | #5621 `caeb89380f49ff54cb23a0d523fe75105b354821` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 15: Resolve the recorded behavior or evidence gap. |
| 131 | #5620 `57ca33aeccd7595dba81b6dfc61af7d55bb7f199` | unresolved | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 16: Resolve the recorded behavior or evidence gap. |
| 132 | #5619 `852d81e8319e7bc396a8c179ce9631eafba9db93` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 17: Resolve the recorded behavior or evidence gap. |
| 135 | #5615 `3885e4ff8c56bbb2cb89474b28c61e4dbf01ebb9` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 20: Resolve the recorded behavior or evidence gap. |
| 136 | #5614 `c054417edade1d14bf5ffcd11bd0298c8de49f28` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 21: Resolve the recorded behavior or evidence gap. |
| 139 | #5607 `ce68ddd452b2ec09f851f458db5d12ff822d13d1` | unresolved | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 24: Resolve the recorded behavior or evidence gap. |
| 140 | #5604 `bf4032749b97459180bc409d853c30c531de4295` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 25: Resolve the recorded behavior or evidence gap. |
| 144 | #5587 `3debae36da2e4686912ebb4b76f9c1db79a7e54b` | port candidate | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 31: Resolve the recorded behavior or evidence gap. |
| 147 | #5571 `9e0fcc37f0117cc9d17b52de2519a06ab9d90291` | unresolved | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 34: Resolve the recorded behavior or evidence gap. |
| 148 | #5566 `e2740cb98f51616f0b0fda84d668ec1e84f7cbca` | unresolved | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 33: Resolve the recorded behavior or evidence gap. |
| 150 | #5562 `ac7ceffcfd038a56a5447286556cd8d4e3d4b82b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0126-0150.md), line 35: Resolve the recorded behavior or evidence gap. |
| 151 | #5560 `4ff46a80543252fff232e8c857567f29f1162064` | unresolved | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 7: Resolve the recorded behavior or evidence gap. |
| 152 | #5548 `03753fde62338efacf83deb9c8ecd18f651a110a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 8: Resolve the recorded behavior or evidence gap. |
| 153 | #5547 `540ba56b6f3b9ab88b04b70424859ed1a0ca3ec7` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 9: Resolve the recorded behavior or evidence gap. |
| 159 | #5515 `0e452030a934914397959c180b3d212a0496dd75` | unresolved | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 15: Resolve the recorded behavior or evidence gap. |
| 160 | #5511 `035e75c56c7990cf55bf9822f9b86ca59450e26a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 16: Resolve the recorded behavior or evidence gap. |
| 165 | #5496 `f5b26e176836a8b000e0279833fdb171524ac1cb` | unresolved | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 21: Resolve the recorded behavior or evidence gap. |
| 166 | #5492 `b241d41652a806b7cbd16f1c96110fafedb4022a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 22: Resolve the recorded behavior or evidence gap. |
| 171 | #5476 `19a7d87d12dc46e9cf506a56d6c04a0902c0a020` | unresolved | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 27: Resolve the recorded behavior or evidence gap. |
| 172 | #5467 `5de5a078515950e7fcab656fafcb30c454eff362` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 28: Resolve the recorded behavior or evidence gap. |
| 173 | #5466 `93239483eaf3e42fd36cf8f80d875826f949b7a0` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 29: Resolve the recorded behavior or evidence gap. |
| 174 | #5465 `5bc8e08ad0b329cde7520f9fc08f2641f1639f9a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0151-0175.md), line 30: Resolve the recorded behavior or evidence gap. |
| 178 | #5452 `f3cb0632a6fa27bf5849b0c8b4a59460a93a1e0c` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 11: Resolve the recorded behavior or evidence gap. |
| 182 | #5437 `37de46a1b866338f39ef98ca61e80e6f7b387b52` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 15: Resolve the recorded behavior or evidence gap. |
| 183 | #5436 `f475fe71babbbf10eccc1278b34e927c390ebb12` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 16: Resolve the recorded behavior or evidence gap. |
| 184 | #5433 `4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 17: Resolve the recorded behavior or evidence gap. |
| 187 | #5425 `b00efd95562dd38fb74f8c108e80b60ea9b568e8` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 20: Resolve the recorded behavior or evidence gap. |
| 189 | #5423 `f101d10fedd7ea7224a8fe3698cced9a3c9a89ce` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 22: Resolve the recorded behavior or evidence gap. |
| 190 | #5420 `13bdcdf2bd54353da68d35393f041279198fea6e` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 23: Resolve the recorded behavior or evidence gap. |
| 192 | #5393 `ad2f7f1313346ebf6d7e101f878c55e879fc1273` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 25: Resolve the recorded behavior or evidence gap. |
| 195 | #5381 `ae46e3c2712bdf52efeef7cadc53fe388c487dd9` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0176-0200.md), line 28: Resolve the recorded behavior or evidence gap. |
| 205 | #5354 `638d6fb4e014319723798524115867456ddb5b62` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 11: Resolve the recorded behavior or evidence gap. |
| 207 | #5349 `b106700c2ee78c18c0eeac09072a7ef10f9f2e07` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 13: Resolve the recorded behavior or evidence gap. |
| 210 | #5343 `4a7ff093b791e7e3a00bb3edfaac87bb14a9a6eb` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 16: Resolve the recorded behavior or evidence gap. |
| 211 | #5342 `5676ba81b46d6ec2d481b56e36396316ea280314` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 17: Resolve the recorded behavior or evidence gap. |
| 213 | #5336 `8fb491fd3bfa022af6c419f394697028977f5087` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 19: Resolve the recorded behavior or evidence gap. |
| 214 | #5335 `6d04174b0e26de70f7e60a4fb0ea6b6e4f211eed` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 20: Resolve the recorded behavior or evidence gap. |
| 219 | #5324 `318edf79ada0bc4b687a17a7b049a746980aca2d` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 25: Resolve the recorded behavior or evidence gap. |
| 220 | #5323 `6e91003d68b9f6cfbb314f66c1d6a65fd51a4d64` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 26: Resolve the recorded behavior or evidence gap. |
| 221 | #5322 `4017124784c0693cbbd7fc59c8a24cd401645472` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 27: Resolve the recorded behavior or evidence gap. |
| 222 | #5321 `4b166f0e8c235606f6d16285b89f3bc5bf7faa44` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 28: Resolve the recorded behavior or evidence gap. |
| 224 | #5316 `c0cd9e8e5b68b7629f5151e484f9d6b50fe19678` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0201-0225.md), line 30: Resolve the recorded behavior or evidence gap. |
| 231 | #5298 `7db4acfebf6723e0c8debceac39c7bb29792e6fc` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 12: Resolve the recorded behavior or evidence gap. |
| 237 | #5280 `5c5bf68846f4c8d47aeb63da8f58e7f323ba64df` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 18: Resolve the recorded behavior or evidence gap. |
| 238 | #5279 `29c4faf46850fd0d5b0ca58595396710d75fb8b1` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 19: Resolve the recorded behavior or evidence gap. |
| 239 | #5277 `ca882a2cd6f41d5bd46f1997b587f98c405e769b` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 20: Resolve the recorded behavior or evidence gap. |
| 240 | #5276 `5a2e73edfe9a5f5625309cb2569c87389c3deb94` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 21: Resolve the recorded behavior or evidence gap. |
| 241 | #5269 `ee22ebbc44eec4221e5fdcf3117fff9a5bcdf89c` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 22: Resolve the recorded behavior or evidence gap. |
| 242 | #5266 `21e36858cb6f165f64e2888a475cc1b05cdcfb3f` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 23: Resolve the recorded behavior or evidence gap. |
| 243 | #5264 `4a638cfdec8a06d17015ea405b9bce4b818d307f` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 24: Resolve the recorded behavior or evidence gap. |
| 245 | #5250 `2178afe8494c193094bd8f1426f391c5ec85b36a` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 26: Resolve the recorded behavior or evidence gap. |
| 246 | #5246 `5c12756fa622829c1adfb06d3d85a7d0c43bb775` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 27: Resolve the recorded behavior or evidence gap. |
| 247 | #5241 `26958f5372b5a3c32eb863152d5f788d91b879ed` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 28: Resolve the recorded behavior or evidence gap. |
| 248 | #5240 `3753db1d68f15224de21f5e47daf9c2b67e42cd9` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 29: Resolve the recorded behavior or evidence gap. |
| 249 | #5239 `74f75a7712621411c5f8692aa17d432a5babe431` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 30: Resolve the recorded behavior or evidence gap. |
| 250 | #5238 `ff16d46345caa9bc28c3238a9a3b30007187bc9b` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0226-0250.md), line 31: Resolve the recorded behavior or evidence gap. |
| 253 | #5219 `2c78cccad65edfaabff3a214ee48e7fc97f3e253` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 9: Resolve the recorded behavior or evidence gap. |
| 254 | #5217 `4b20f4083d1a66c338859538844f61fc15698497` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 10: Resolve the recorded behavior or evidence gap. |
| 256 | #5206 `a78f3f454aab5a99eb025aa8819dc3c13284a1f5` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 12: Resolve the recorded behavior or evidence gap. |
| 257 | #5203 `fe601c799ea2b5fa28b98f18360ae0a48b6bfc63` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 13: Resolve the recorded behavior or evidence gap. |
| 258 | #5200 `e3df0912a7ba4e8803a7607824504a20d20c3de1` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 14: Resolve the recorded behavior or evidence gap. |
| 262 | #5163 `48df596d30eab07824581fd5ca40ae4d23198d56` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 18: Resolve the recorded behavior or evidence gap. |
| 263 | #5161 `884f5be9bf2d71f19d1d19a44833ecc99947172a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 19: Resolve the recorded behavior or evidence gap. |
| 264 | #5148 `8e14a51c3c5063aae6dc412ee6eb19261e208e6a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 20: Resolve the recorded behavior or evidence gap. |
| 265 | #5141 `78127501f43fe96eeb2a0ba265ba1db0f1cca41a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 21: Resolve the recorded behavior or evidence gap. |
| 268 | #5134 `85d2a8424d5815871900e184dc7b12691d3e383f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 24: Resolve the recorded behavior or evidence gap. |
| 269 | #5133 `27277a06a962ee2d411163668617f1c1509f7e99` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 25: Resolve the recorded behavior or evidence gap. |
| 270 | #5132 `7e6c7aec28390af0e1c905f33865898501051237` | unresolved | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 26: Resolve the recorded behavior or evidence gap. |
| 271 | #5131 `a5e28d056b875803c1867cd66f0274fbe2c0d77b` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 27: Resolve the recorded behavior or evidence gap. |
| 275 | #5124 `b1a9ba544c3d7bbb4848b4b2d3b5724455baa046` | port candidate | [Batch row](9router-freeze-pr-dispositions-0251-0275.md), line 31: Resolve the recorded behavior or evidence gap. |
| 277 | #5096 `eb851bb218b25bd9d0faa18ea3d13a9528f294c4` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 8: Resolve the recorded behavior or evidence gap. |
| 280 | #5093 `df2cf85a48d21c198ff07a10d11cf0df8846c7ae` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 11: Resolve the recorded behavior or evidence gap. |
| 292 | #5037 `107080c68bd3ed7ecc3bf1a25f74e5c8937c6924` | port candidate | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 23: Resolve the recorded behavior or evidence gap. |
| 295 | #5010 `5fbca0f1568681a0c51cd87e9e7993745d082b47` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 26: Resolve the recorded behavior or evidence gap. |
| 296 | #5009 `823db1c224314ec2919689ff78252e3767f8bd70` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 27: Resolve the recorded behavior or evidence gap. |
| 299 | #4991 `cac6299406659572f65de1da6655874dfaae1aff` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 30: Resolve the recorded behavior or evidence gap. |
| 300 | #4989 `91f0e634f82187304c96a12d2c29105a520f4cda` | unresolved | [Batch row](9router-freeze-pr-dispositions-0276-0300.md), line 31: Resolve the recorded behavior or evidence gap. |
| 301 | #4988 `16f776dddfa96d59eb91f85e79d59b4d1fa69dc3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 7: Resolve the recorded behavior or evidence gap. |
| 305 | #4970 `996dc1fe6acb60ffc3288b3f9f6cde082b68ce93` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 11: Resolve the recorded behavior or evidence gap. |
| 307 | #4968 `b0e210825836448e77d99bb77dc950f1fb3da9c6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 13: Resolve the recorded behavior or evidence gap. |
| 308 | #4967 `07478b9105557ed6012e3a9f9c691e4115190c2c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 14: Resolve the recorded behavior or evidence gap. |
| 311 | #4960 `868f9140d32d45bdb0f17ad462a0c2d93857aaa4` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 17: Resolve the recorded behavior or evidence gap. |
| 312 | #4959 `ddbf135f17316829e5dc9a74d10a2477311114d7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 18: Resolve the recorded behavior or evidence gap. |
| 314 | #4957 `5e0bb52d7d5f95d876e7e320745c5235c72f1aaf` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 20: Resolve the recorded behavior or evidence gap. |
| 322 | #4945 `923a176a0c3817caab84236bbe303d79e5f6bb34` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 28: Resolve the recorded behavior or evidence gap. |
| 324 | #4943 `81beaadbb2cbbda8cea2e7a73ee6d152ed5c83af` | unresolved | [Batch row](9router-freeze-pr-dispositions-0301-0325.md), line 30: Resolve the recorded behavior or evidence gap. |
| 327 | #4937 `15033ed69e2ad74de82e7b5e033de10dbd3f790c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0326-0350.md), line 8: Resolve the recorded source and behavior gaps. |
| 329 | #4934 `64492c7e21eff6a4130a30c46cfde0daf243bb20` | unresolved | [Batch row](9router-freeze-pr-dispositions-0326-0350.md), line 10: Resolve the recorded source and behavior gaps. |
| 333 | #4929 `c263809fda1f4e5153ee5e1aee815226509f25a6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0326-0350.md), line 14: Resolve the recorded source and behavior gaps. |
| 337 | #4887 `4aadeea762bb709da35e605e372648f77297a89f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0326-0350.md), line 18: Resolve the recorded source and behavior gaps. |
| 354 | #4850 `dac5e9a38d35b5b1e569637d7e16134f5a2239c7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 10: Resolve the recorded behavior or evidence gap. |
| 355 | #4849 `8d5a697f2198553d13064f731dde57fe8a688eb8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 11: Resolve the recorded behavior or evidence gap. |
| 365 | #4818 `bdfdb914b96c75b530eb0310c238da8f1ec0fa55` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 21: Resolve the recorded behavior or evidence gap. |
| 369 | #4800 `87372642011cc4c8aaad4e0acfae3626cfacb29c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 25: Resolve the recorded behavior or evidence gap. |
| 373 | #4776 `bcbb24ca9d2d9e76807d3ac340509bb062dc2972` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 29: Resolve the recorded behavior or evidence gap. |
| 374 | #4774 `a52768e910a8617e530bb27bc83281d45759bc52` | unresolved | [Batch row](9router-freeze-pr-dispositions-0351-0375.md), line 30: Resolve the recorded behavior or evidence gap. |
| 376 | #4769 `030d94a1c8948c8c0f676f60e21dd2a2b015886e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 7: Resolve the recorded behavior or evidence gap. |
| 378 | #4764 `a759781a502ce92108351467882734aa030923e7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 9: Resolve the recorded behavior or evidence gap. |
| 379 | #4762 `36c04cbf368cc465a4da58dd409cfaa18a12eaaf` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 10: Resolve the recorded behavior or evidence gap. |
| 380 | #4759 `238d187a753220c7fbd649c876efce18f79cbdf3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 11: Resolve the recorded behavior or evidence gap. |
| 381 | #4755 `7855c003ed76754dec5044b26e433259862bedb7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 12: Resolve the recorded behavior or evidence gap. |
| 386 | #4748 `74c325d927a6e65bd0123f6918d26de9a50b0555` | port candidate | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 17: Resolve the recorded behavior or evidence gap. |
| 387 | #4747 `4dda519a3d33b03381a1e55ad03893eab28dbd30` | port candidate | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 18: Resolve the recorded behavior or evidence gap. |
| 388 | #4746 `15461307c719017cdd63c75ed9e4c2976c493ca3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 19: Resolve the recorded behavior or evidence gap. |
| 389 | #4740 `504adfa4f35acdc0d19d7372bfa46f62c921d033` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 20: Resolve the recorded behavior or evidence gap. |
| 393 | #4719 `ac5614b0a054cedd18c20cb31e45ded56457d741` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 24: Resolve the recorded behavior or evidence gap. |
| 394 | #4718 `4b476f95a30ef15c35c716e23a959829fff4dc38` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 25: Resolve the recorded behavior or evidence gap. |
| 395 | #4717 `1d9e5dcca411d506f4f7fac3b5eb3607bb4e1544` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 26: Resolve the recorded behavior or evidence gap. |
| 397 | #4711 `4c7cf84cecb5ba87f7ba3138920b5890abd9ac70` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 28: Resolve the recorded behavior or evidence gap. |
| 400 | #4708 `81000acd4c5ba643c49390477c8fd2f971fc0210` | unresolved | [Batch row](9router-freeze-pr-dispositions-0376-0400.md), line 31: Resolve the recorded behavior or evidence gap. |
| 402 | #4704 `939bc2fcfc5e4f62b73cf1f2e9af1d1e4295d5d5` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 8: Resolve the recorded behavior or evidence gap. |
| 405 | #4698 `f1285c118a01e2386064f9006457e02e5bacc19d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 11: Resolve the recorded behavior or evidence gap. |
| 406 | #4697 `28778fb026e632aab5bcbd535a3ad714197bc684` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 12: Resolve the recorded behavior or evidence gap. |
| 410 | #4685 `4a34fd9e6b1338c5429ab4a92a04162d6d26c2dd` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 16: Resolve the recorded behavior or evidence gap. |
| 411 | #4678 `fcb772adfdab17c14322715ddc3c4ceefe6224ab` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 17: Resolve the recorded behavior or evidence gap. |
| 412 | #4676 `9080794076292766842ef127db32cf48808e64aa` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 18: Resolve the recorded behavior or evidence gap. |
| 417 | #4658 `55149ada3cc74d4a7186773eb95b6d94e324c541` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 23: Resolve the recorded behavior or evidence gap. |
| 420 | #4653 `934e03affd7e8d07e206c2791e4f0fbb90232d2a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 26: Resolve the recorded behavior or evidence gap. |
| 421 | #4652 `8ee0e7238507cc6da6ad19ddc2badf29b665188d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 27: Resolve the recorded behavior or evidence gap. |
| 422 | #4651 `2aed1bc5b5462ca08891f3e0c2a4020315e4fb4e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 28: Resolve the recorded behavior or evidence gap. |
| 425 | #4641 `1ced319a8bf8326129402ca36afd907fc26e6a83` | port candidate | [Batch row](9router-freeze-pr-dispositions-0401-0425.md), line 31: Resolve the recorded behavior or evidence gap. |
| 433 | #4625 `59724303cac440a24e7dbf1be54451c0beafb8d8` | port candidate | [Batch row](9router-freeze-pr-dispositions-0426-0450.md), line 14: Resolve the recorded behavior or evidence gap. |
| 434 | #4623 `18f52b6e9b3749195d70643c0797ab15799871bb` | unresolved | [Batch row](9router-freeze-pr-dispositions-0426-0450.md), line 15: Resolve the recorded behavior or evidence gap. |
| 439 | #4615 `3f9d96f0264c54aab4e0f4498eb506699528219f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0426-0450.md), line 20: Resolve the recorded behavior or evidence gap. |
| 440 | #4613 `65b425d37e100240dfe9f397db5c0f032e3d43a7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0426-0450.md), line 21: Resolve the recorded behavior or evidence gap. |
| 448 | #4593 `4317b4493bd31f5970444b7df25358682905548e` | port candidate | [Batch row](9router-freeze-pr-dispositions-0426-0450.md), line 29: Resolve the recorded behavior or evidence gap. |
| 458 | #4578 `a1250ee9eac67ada1bb8c473327e6788d5f6b91b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 14: Resolve the recorded source and behavior gaps. |
| 463 | #4565 `439ace559c8e6f803f01080f05abb58fdf4d3007` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 19: Resolve the recorded source and behavior gaps. |
| 464 | #4564 `279ad2c62f4495da6ff3307ff31b9ff844bd2ab4` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 20: Resolve the recorded source and behavior gaps. |
| 469 | #4546 `a5d922577dd3647a5470848848d4379b57833395` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 25: Resolve the recorded source and behavior gaps. |
| 472 | #4541 `20dd4467c1e0055b8e7fa86b27ecf6cb82c42c7b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 28: Resolve the recorded source and behavior gaps. |
| 473 | #4538 `2ffd4c7be91da6fe48e7b6ac556ea7eaf2d6636f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0451-0475.md), line 29: Resolve the recorded source and behavior gaps. |
| 477 | #4526 `aab6c6c282acfe251f2e6ef7e58a72ba38810c25` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 8: Resolve the recorded behavior or evidence gap. |
| 478 | #4525 `52e3a0ec7591d1992c8e9067eff9da0cda36f472` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 9: Resolve the recorded behavior or evidence gap. |
| 479 | #4524 `71ec1d3e49171a6b07b442fe3741e6a59fe6b511` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 10: Resolve the recorded behavior or evidence gap. |
| 482 | #4515 `625d515a5d624adf2afa688dcf27babd39c4bb01` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 13: Resolve the recorded behavior or evidence gap. |
| 483 | #4514 `f374522564fdf4b8d6c35aedf1b41a747ced2e16` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 14: Resolve the recorded behavior or evidence gap. |
| 485 | #4512 `3486f964b0407e18c6410f4a721b7c10e73525e2` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 16: Resolve the recorded behavior or evidence gap. |
| 486 | #4511 `68c18036a3a0e1b1bb7127e95e7f220a328eec28` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 17: Resolve the recorded behavior or evidence gap. |
| 487 | #4507 `91f92f32fcea15789701dcf08ee24f581a54af9c` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 18: Resolve the recorded behavior or evidence gap. |
| 488 | #4506 `24c8f0495a3cd196a787f18e416354f5cffa0a84` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 19: Resolve the recorded behavior or evidence gap. |
| 489 | #4505 `4016142114ae33839ed126a8a8213292850b5141` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 20: Resolve the recorded behavior or evidence gap. |
| 492 | #4491 `4f57645f73f0591f8c9256c2cf4122c6c4aeb89c` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 23: Resolve the recorded behavior or evidence gap. |
| 493 | #4490 `dc46d78d7add1deeea28c9c51ce74f0462d8f35b` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 24: Resolve the recorded behavior or evidence gap. |
| 496 | #4481 `5b34730e60863c2709042ee6afc26b4b7719abf5` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 27: Resolve the recorded behavior or evidence gap. |
| 497 | #4479 `75ec515efe35ee60ce38ffa35c958746ac47ac94` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 28: Resolve the recorded behavior or evidence gap. |
| 499 | #4475 `46ebf215fc1ec0098925a5cfd90794cc19c3f952` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 30: Resolve the recorded behavior or evidence gap. |
| 500 | #4474 `c5f6afbb0e9a4376141c67bf2842a224eace5b0a` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0476-0500.md), line 31: Resolve the recorded behavior or evidence gap. |
| 501 | #4472 `1d8981bf5661183af30655640f31d7103c5e61ab` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 7: Resolve the recorded behavior or evidence gap. |
| 503 | #4468 `6a0b979d4142cdc70c22a2da627d353a94e05182` | port candidate | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 9: Resolve the recorded behavior or evidence gap. |
| 512 | #4415 `2a75b1883fb0925914f1b295971454a124711000` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 18: Resolve the recorded behavior or evidence gap. |
| 513 | #4414 `037767f10dadfa32eb649a3bdfe1312b9e397a8e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 19: Resolve the recorded behavior or evidence gap. |
| 516 | #4408 `9ae837ff96e8eb61aa01fa2329f27cb898cbec92` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 22: Resolve the recorded behavior or evidence gap. |
| 521 | #4397 `abf3276a1b80c5711b00b9ea2e870d778db2ac50` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 27: Resolve the recorded behavior or evidence gap. |
| 524 | #4390 `0a83415220ca1ff93db0dd6fc8acc2203e14256d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0501-0525.md), line 30: Resolve the recorded behavior or evidence gap. |
| 534 | #4379 `c44a2fd08ccfb1812d6afd0d18f07cdd085a4aca` | port candidate | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 15: Resolve the recorded behavior or evidence gap. |
| 538 | #4374 `3de3e6a82b0c7f955c7e0ff670fb26d22fd41055` | unresolved | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 19: Resolve the recorded behavior or evidence gap. |
| 539 | #4373 `e511d6d3569c8984ce9589f0a1ec897723130382` | port candidate | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 20: Resolve the recorded behavior or evidence gap. |
| 542 | #4367 `6ffe494453db277388f9d54def80c62f3e1fb02b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 23: Resolve the recorded behavior or evidence gap. |
| 543 | #4366 `5bd5f8884043c4a2aec258ff632c18f74b561c78` | unresolved | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 24: Resolve the recorded behavior or evidence gap. |
| 546 | #4348 `7aafe589958f1618bc30b74abdb0bcefdbb40bec` | port candidate | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 27: Resolve the recorded behavior or evidence gap. |
| 550 | #4332 `5fefdd88cf781b30c5ea5ab58ba24d544409d7ef` | unresolved | [Batch row](9router-freeze-pr-dispositions-0526-0550.md), line 31: Resolve the recorded behavior or evidence gap. |
| 552 | #4324 `770aa593a7f2070e2870fed0562acc847b4f2577` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 10: Resolve the recorded source and behavior gaps. |
| 554 | #4321 `6f0d0ddf5818cc1368006ecf1a0a7a040c9066aa` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 12: Resolve the recorded source and behavior gaps. |
| 555 | #4313 `7ed9cd0abe56a79b6423df0b4966e7c929b046bc` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 13: Resolve the recorded source and behavior gaps. |
| 557 | #4303 `d05d03def843bb2249ad19c0a27f4a084387c0d5` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 15: Resolve the recorded source and behavior gaps. |
| 560 | #4292 `c83b5d778de2eeefe9a53fba3632e16f6e86bf03` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 18: Resolve the recorded behavior or evidence gap. |
| 561 | #4291 `a84bbd932de406278715b17f5bfe5b8775cb4bca` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 19: Resolve the recorded source and behavior gaps. |
| 562 | #4290 `82d964b3a6dff55b3f94808f966ff6cde3aac077` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 20: Resolve the recorded source and behavior gaps. |
| 563 | #4288 `c905c54135bcd45fa17aee838fb742064d2cce73` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 21: Resolve the recorded source and behavior gaps. |
| 566 | #4280 `d767458753d1abb64d6d993673cccc118e5c9548` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 24: Resolve the recorded behavior or evidence gap. |
| 570 | #4256 `2139deee26a6b44f7ea15879f682938f1e867b36` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 28: Resolve the recorded source and behavior gaps. |
| 571 | #4241 `05ca9ea54cd245091bdc9abd96faa0d1c6f211a7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 29: Resolve the recorded source and behavior gaps. |
| 572 | #4230 `79e37c49807c35536db080101581ac7d516ec26a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0551-0575.md), line 30: Resolve the recorded source and behavior gaps. |
| 581 | #4151 `6a86eda2c42c633145e0453904ad32740a5f56c7` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 14: Resolve the recorded behavior or evidence gap. |
| 582 | #4148 `79645231def159a5cece617e2b67588d34991a50` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 15: Resolve the recorded behavior or evidence gap. |
| 586 | #4134 `c9261c76713b0b5b713a5ae9b942e4870cc0660d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 19: Resolve the recorded behavior or evidence gap. |
| 590 | #4089 `1fd8db8573e1cee146df22b2497915393c9cdae5` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 23: Resolve the recorded behavior or evidence gap. |
| 592 | #4078 `6b0d47fff908b459616f6f5f1e65ccefa0fae237` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 25: Resolve the recorded behavior or evidence gap. |
| 594 | #4073 `42206997585253ce87315d846ffe893df1d16e04` | unresolved | [Batch row](9router-freeze-pr-dispositions-0576-0600.md), line 27: Resolve the recorded behavior or evidence gap. |
| 601 | #4060 `a5f07e1fa1f801cb775c80c9065c61443c8fb431` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 9: Resolve the recorded behavior or evidence gap. |
| 603 | #4057 `980cc7742e7785f04ed5ee191b9b655fb5864409` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 11: Resolve the recorded behavior or evidence gap. |
| 605 | #4055 `ea37f47e045aca1242855f106a18c4800d47c06b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 13: Resolve the recorded behavior or evidence gap. |
| 612 | #4041 `8cbf3eb1641b0ecbef1e9a7baf6b4010b65ed7d6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 20: Resolve the recorded behavior or evidence gap. |
| 619 | #4010 `8b3d5915a574c026716e849ba91ab9c7e90b6889` | port candidate | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 27: Resolve the recorded behavior or evidence gap. |
| 624 | #3995 `06efc0606ea4039260847d946388b8747270e19c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 32: Resolve the recorded behavior or evidence gap. |
| 625 | #3991 `6c6b64a1b08b77b7ee554aa2686955a8e76da501` | unresolved | [Batch row](9router-freeze-pr-dispositions-0601-0625.md), line 33: Resolve the recorded behavior or evidence gap. |
| 626 | #3989 `d282c3bda974874ae33e3dfc7b9ce0bbe3df0040` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 9: Resolve the recorded behavior or evidence gap. |
| 628 | #3983 `0733a570c5ac91f616a719fc9fce4e3ecb578a3a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 11: Resolve the recorded behavior or evidence gap. |
| 632 | #3971 `753bc8fe432bcf21a151afc939812d83a41564c3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 15: Resolve the recorded behavior or evidence gap. |
| 633 | #3969 `219c9e94123474cebae4a9f172a582baef92a321` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 16: Resolve the recorded behavior or evidence gap. |
| 634 | #3968 `10dd836abfc24fc7436ce37ffd6550bffc7a7d91` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 17: Resolve the recorded behavior or evidence gap. |
| 636 | #3966 `313e5ab1eae2bbabcf1d8253d0282335e96dde5e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 19: Resolve the recorded behavior or evidence gap. |
| 637 | #3965 `6730488461b0014004485ce2f9c82ffb9a30461b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 20: Resolve the recorded behavior or evidence gap. |
| 638 | #3964 `ff9f9bbf1a168c06dab331590e2fa7d58757b5e6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 21: Resolve the recorded behavior or evidence gap. |
| 640 | #3958 `ad67e39e005903f726c3f6b8b43fdc7d475da926` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 23: Resolve the recorded behavior or evidence gap. |
| 643 | #3945 `085125befa45733781f63e47849b7ed76eaeb6ea` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 26: Resolve the recorded behavior or evidence gap. |
| 646 | #3919 `40d07f625c369cf6c83e2768a48d17af9430463e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 29: Resolve the recorded behavior or evidence gap. |
| 655 | #3896 `9c1fa0d2ce1cb4ae343da9b6c473cf48574003ee` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 13: Resolve the recorded source and behavior gaps. |
| 657 | #3887 `341948e2b506de31e145d735d8eedd41d34ff552` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 15: Resolve the recorded source and behavior gaps. |
| 662 | #3880 `ed8069b622c734fbfffae0ba3accd3898bc45a72` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 20: Resolve the recorded source and behavior gaps. |
| 663 | #3879 `b75fcdd9737bab50621a153dacab07b849953422` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 21: Resolve the recorded source and behavior gaps. |
| 668 | #3871 `309f6842d618fb5f3c772620779717bafdd841d1` | port candidate | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 26: Resolve the recorded source and behavior gaps. |
| 669 | #3870 `1137fefc113c51ae68ba67de0a2f1d984d4b8702` | port candidate | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 27: Resolve the recorded source and behavior gaps. |
| 670 | #3869 `b1107b86ff35495c7c7aa3bfeca732b611898ca6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 28: Resolve the recorded source and behavior gaps. |
| 672 | #3866 `0a5306b43f832265205b72c3ac3fc2acb44a08b2` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 30: Resolve the recorded source and behavior gaps. |
| 673 | #3863 `d6c08f76276eb0113c73b867f3a46b6d55a26b76` | port candidate | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 31: Resolve the recorded source and behavior gaps. |
| 675 | #3861 `fca6da4255ecf6c4970c9c204511ee19c55964c6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0651-0675.md), line 33: Resolve the recorded source and behavior gaps. |
| 678 | #3858 `cb18678782980951a47169008464f80917661715` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 11: Resolve the recorded behavior or evidence gap. |
| 680 | #3856 `d67438d83e68af890f7954432807efd52c26933c` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 13: Resolve the recorded behavior or evidence gap. |
| 683 | #3849 `d70b1945211980c4d0b0a000df333347f20c71ee` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 16: Resolve the recorded behavior or evidence gap. |
| 685 | #3842 `2951b66518119f077465c03802fc7e2ca3b7f1b6` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 18: Resolve the recorded behavior or evidence gap. |
| 686 | #3837 `5c484cb06098fe54cdac3995ce862c4666abc895` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 19: Resolve the recorded behavior or evidence gap. |
| 687 | #3835 `80b21f80dd2e1fccf485d9640c5554e3bb1f04f3` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 20: Resolve the recorded behavior or evidence gap. |
| 691 | #3822 `243561251f65a678457f100fa5218ed73c6b2e48` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 24: Resolve the recorded behavior or evidence gap. |
| 694 | #3781 `11da4762eea2d5c5449390b4b759f5f469c752d7` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 27: Resolve the recorded behavior or evidence gap. |
| 699 | #3768 `161562214229a236d08a469c7671da109ce08d04` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 32: Resolve the recorded behavior or evidence gap. |
| 700 | #3757 `ebede84ad8f04f4877f88dd4cc9b02efb5e6fff8` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0676-0700.md), line 33: Resolve the recorded behavior or evidence gap. |
| 701 | #3754 `9c3821522af781ec77b499ed6c00952da9bf34fe` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 9: Resolve the recorded behavior or evidence gap. |
| 702 | #3748 `d9ac12e271aacd30a640ac871ec12893bd81db33` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 10: Resolve the recorded behavior or evidence gap. |
| 703 | #3746 `4a5d0a139b1012e4e8a64055d4804d9b96ae7d02` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 11: Resolve the recorded behavior or evidence gap. |
| 704 | #3745 `f7dc00c48dd7551bce20c61dd1fbb17ed6eeca1a` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 12: Resolve the recorded behavior or evidence gap. |
| 705 | #3713 `4f57d729bf8bc08080871ffa4700847cdbe3e28d` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 13: Resolve the recorded behavior or evidence gap. |
| 706 | #3705 `053e5eb39b2115fa359bdeda7610e4754c12d167` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 14: Resolve the recorded behavior or evidence gap. |
| 707 | #3703 `5ad52923c1a11df4efab9e731e231dcd84a09d2d` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 15: Resolve the recorded behavior or evidence gap. |
| 708 | #3693 `38866b5667dd7142201eb18797449c00f6a1ac57` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 16: Resolve the recorded behavior or evidence gap. |
| 709 | #3689 `3c1b3c9a0bc45d29c78b6a60ea9a1a00e06f245b` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 17: Resolve the recorded behavior or evidence gap. |
| 710 | #3683 `453a7de951e1f24cbce7b95cace2108c4a8deda2` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 18: Resolve the recorded behavior or evidence gap. |
| 711 | #3665 `3792d0facaff6dab3cb8fc410bbc41a9a5a28353` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 19: Resolve the recorded behavior or evidence gap. |
| 712 | #3664 `4dcd72599b56dd1bc6bb08b99c3b11839c37fabe` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 20: Resolve the recorded behavior or evidence gap. |
| 713 | #3663 `5c3d4b887c42f883d96b44afbe54d0167eb14149` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 21: Resolve the recorded behavior or evidence gap. |
| 715 | #3654 `a334e4dc67b90904900475b5af9555606c76d244` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 23: Resolve the recorded behavior or evidence gap. |
| 716 | #3652 `cc19c1ad35291dd5359f00f77bfdd7959349e114` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 24: Resolve the recorded behavior or evidence gap. |
| 717 | #3645 `b172570bd4423e9af67a3779281b4020febc8838` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 25: Resolve the recorded behavior or evidence gap. |
| 718 | #3639 `053737fd060baab672b47d62cf1296fab2d34c0c` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 26: Resolve the recorded behavior or evidence gap. |
| 719 | #3638 `e11b9a07914e60dddd873546e09d1cde73dd6696` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 27: Resolve the recorded behavior or evidence gap. |
| 720 | #3637 `869972d8703fd5e2754fd2c4aeb049acba7a8c81` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 28: Resolve the recorded behavior or evidence gap. |
| 721 | #3635 `3f75dac1e4d67664955eeff4b189a37d374929c9` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 29: Resolve the recorded behavior or evidence gap. |
| 722 | #3632 `b437655ffee97546bb0ab5b5d429978221013f12` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 30: Resolve the recorded behavior or evidence gap. |
| 723 | #3630 `ad645f3e6cfe170796415452929f6224fa29d2e3` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 31: Resolve the recorded behavior or evidence gap. |
| 724 | #3629 `710d67f51ddd2ae8d80cb0751a328710d2d2a86a` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 32: Resolve the recorded behavior or evidence gap. |
| 725 | #3618 `15b80b8eff6e3910b685198cad189d8479f21236` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0701-0725.md), line 33: Resolve the recorded behavior or evidence gap. |
| 726 | #3614 `18e4bcc3db1128e98a64cd5748c1cf730943c37a` | port candidate | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 7: Resolve the recorded behavior or evidence gap. |
| 731 | #3604 `bab2420763b00ba133c2d02f31e2e5d16f3adceb` | port candidate | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 12: Resolve the recorded behavior or evidence gap. |
| 733 | #3599 `0a2ca03d76aa33ee8a2c64c3f88b573ca7880ae8` | port candidate | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 14: Resolve the recorded behavior or evidence gap. |
| 734 | #3595 `5ba0f0b3db60394f2e777eef466b1325fd347654` | unresolved | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 15: Resolve the recorded behavior or evidence gap. |
| 735 | #3592 `86b0f0265f37785ebdbbec380b3a68bd4325fa40` | port candidate | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 16: Resolve the recorded behavior or evidence gap. |
| 738 | #3575 `7202bd6453a9d7c4ed34db37107c8f3538d65b2b` | port candidate | [Batch row](9router-freeze-pr-dispositions-0726-0750.md), line 19: Resolve the recorded behavior or evidence gap. |
| 753 | #3530 `476930a65ef83ae348d72b3ca4333d1e3ce5bd0f` | port candidate | [Batch row](9router-freeze-pr-dispositions-0751-0775.md), line 9: Resolve the recorded behavior or evidence gap. |
| 766 | #3512 `11ce6daac0ecda7364353f93ea5ab1ab5675e4c1` | unresolved | [Batch row](9router-freeze-pr-dispositions-0751-0775.md), line 22: Resolve the recorded behavior or evidence gap. |
| 777 | #3460 `28dcb5bebea187be2909bf4df149459efdbe6c31` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 8: Resolve the recorded behavior or evidence gap. |
| 779 | #3453 `d8f678f901643b1d2c5d35d4ddbe495cd4248bb5` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 10: Resolve the recorded behavior or evidence gap. |
| 781 | #3429 `d520beb2e26f8b84d7919ac51da56e84797d4c1a` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 12: Resolve the recorded behavior or evidence gap. |
| 784 | #3423 `fdc06837b9e25ce8dfe393f709c8a081834727b0` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 15: Resolve the recorded behavior or evidence gap. |
| 793 | #3376 `6dc2440060e7fff9282d3c87f846c1674d03fa8e` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 24: Resolve the recorded behavior or evidence gap. |
| 795 | #3366 `829f2a88ea2069d2455ef0004bf29e70e793b3c8` | Unresolved | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 26: Resolve the recorded behavior or evidence gap. |
| 796 | #3363 `b08f006324ebc5e355a871fb46f8f5bd34f1acce` | Port candidate | [Batch row](9router-freeze-pr-dispositions-0776-0800.md), line 27: Resolve the recorded behavior or evidence gap. |
| 801 | #3350 `1f45c0e7b29bede1693ca0df613da957d67826bf` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 7: Resolve the recorded behavior or evidence gap. |
| 806 | #3329 `7ef5d0f81e70fe9f5f625a1722a118b23f5fe26f` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 12: Resolve the recorded behavior or evidence gap. |
| 807 | #3325 `7da8a079165dd0fe362056a214d2196942ff1ed0` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 13: Resolve the recorded behavior or evidence gap. |
| 808 | #3321 `99e1762fa366da28ed6029d5e836724fbed7fd65` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 14: Resolve the recorded behavior or evidence gap. |
| 809 | #3319 `0cfc365641013175f8950b6f22084b3343fbb135` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 15: Resolve the recorded behavior or evidence gap. |
| 810 | #3317 `f32f9508a7cbf2e67fecad1476183dea5ad6c144` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 16: Resolve the recorded behavior or evidence gap. |
| 811 | #3316 `413dd48ee757f38636116b3df14651260cc44b5c` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 17: Resolve the recorded behavior or evidence gap. |
| 818 | #3291 `f40289ccb00ad43f8635b6ec29ef58942ffbaaa7` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 24: Resolve the recorded behavior or evidence gap. |
| 819 | #3284 `86f72462553097d758b455e6c8b762bb17bacbb7` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 25: Resolve the recorded behavior or evidence gap. |
| 820 | #3276 `0dd017857c7578151b827f73f67e5dc89b49f526` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 26: Resolve the recorded behavior or evidence gap. |
| 821 | #3272 `20e48f3573625749e5761504bf1426368bcb817f` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 27: Resolve the recorded behavior or evidence gap. |
| 822 | #3265 `df729c50163bcd5fe530e0622e8a5e41995bfd0b` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 28: Resolve the recorded behavior or evidence gap. |
| 824 | #3258 `e15b867cbe797b41629c7c27b5333fbb633ea88c` | port candidate | [Batch row](9router-freeze-pr-dispositions-0801-0825.md), line 30: Resolve the recorded behavior or evidence gap. |
| 826 | #3255 `cea5f229f61ee5a04c5b986914914982a5e3f0c9` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 7: Resolve the recorded behavior or evidence gap. |
| 827 | #3250 `78b935d89ca13fbe49f728f5b7531d08d06860d5` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 8: Resolve the recorded behavior or evidence gap. |
| 829 | #3231 `e4ee0a4c2d9f916ea903488e239f786fb9dc214f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 10: Resolve the recorded behavior or evidence gap. |
| 830 | #3222 `daf1d9a1e50a77de6f56111198ad8205ca35cf81` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 11: Resolve the recorded behavior or evidence gap. |
| 831 | #3220 `51c0ce4b73baf4e32031a7ee8634267ff898dc2e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 12: Resolve the recorded behavior or evidence gap. |
| 832 | #3219 `7e6b2b4336b14303c2ef5a3561536285c289529e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 13: Resolve the recorded behavior or evidence gap. |
| 833 | #3217 `0508e7738397355e5b9c9e25d7b480d458da77c4` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 14: Resolve the recorded behavior or evidence gap. |
| 834 | #3213 `2e6c8ad3c04cbc4bd9e8fc5b685ddd1586d0eb77` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 15: Resolve the recorded behavior or evidence gap. |
| 835 | #3211 `2fd05264317e71dd2954e7b4936acaa0d13c2160` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 16: Resolve the recorded behavior or evidence gap. |
| 836 | #3210 `daf469591997970a32cc678801246ffeb3411e5b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 17: Resolve the recorded behavior or evidence gap. |
| 837 | #3208 `13f3ea39ddf601ec343a74f1d12197e58b8c3277` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 18: Resolve the recorded behavior or evidence gap. |
| 838 | #3206 `f3ab6f4d09f0b2d1cc531276dbd274d0f8843954` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 19: Resolve the recorded behavior or evidence gap. |
| 839 | #3205 `f224d658ca4762ec3638481ed8f87efec1f84b4d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 20: Resolve the recorded behavior or evidence gap. |
| 840 | #3204 `ffdeaa41584bd81e42bd36b2f5c2a60ca1e4214a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 21: Resolve the recorded behavior or evidence gap. |
| 841 | #3203 `5c9163950b1d4b3a86acbb6f47638c3cb3c2be53` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 22: Resolve the recorded source and behavior gaps. |
| 842 | #3197 `ed7a6948a8a717e49d1ee640a46bdbce63452d44` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 23: Resolve the recorded behavior or evidence gap. |
| 843 | #3196 `056a0c5ed8e9cdf147e7de1a7864780f42f8d7d1` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 24: Resolve the recorded behavior or evidence gap. |
| 844 | #3194 `36b71238d644667840b0b57b6095e4a531d2e074` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 25: Resolve the recorded behavior or evidence gap. |
| 845 | #3192 `ef869ba1124e0c3811fd4cd9d087eaf3d0ebbb23` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 26: Resolve the recorded behavior or evidence gap. |
| 846 | #3191 `20f572a6766fd70f3b538abb3e2c7ad83ffd50b2` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 27: Resolve the recorded behavior or evidence gap. |
| 847 | #3190 `8bfc3514f167ecd2220a7485310d3fe176a05879` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 28: Resolve the recorded behavior or evidence gap. |
| 848 | #3185 `bcb2315af76b868cdab66d7ac513235d5462ac90` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 29: Resolve the recorded behavior or evidence gap. |
| 849 | #3183 `9bd53be670dd6b85124e3af0f00127bdcfe4a6d6` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 30: Resolve the recorded behavior or evidence gap. |
| 850 | #3182 `4c275fd399ca1304845e01487c6b1f0eb8485fd8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 31: Resolve the recorded behavior or evidence gap. |
| 851 | #3181 `ad54fe14c24218a82ccc3e38b4e19e9c393d741b` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 7: Resolve the recorded behavior or evidence gap. |
| 852 | #3179 `f2a98ff150eab0c7b55e7c86db534a20542a575a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 8: Resolve the recorded behavior or evidence gap. |
| 853 | #3175 `208bf0592895e4ca4f8547d50e69d2c5bbc6d19a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 9: Resolve the recorded behavior or evidence gap. |
| 855 | #3173 `1052f086fafac235fbed366f67afb56a2b10ee15` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 11: Resolve the recorded behavior or evidence gap. |
| 856 | #3172 `55a2a07658f670b6d9239a5c40e8c3ea52ee35d9` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 12: Resolve the recorded behavior or evidence gap. |
| 857 | #3171 `3cc08bbc79a495de99bf8ae6e6f74bd59ca6d0bf` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 13: Resolve the recorded behavior or evidence gap. |
| 858 | #3170 `f906331faabbb8e346a0eb68e353badbd21fc47c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 14: Resolve the recorded behavior or evidence gap. |
| 859 | #3169 `3a6d4749efa392cf6b90d394644dad1d391b441f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 15: Resolve the recorded behavior or evidence gap. |
| 860 | #3168 `9bd045492ee47d749aa8420ee0d528e11c88ef7e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 16: Resolve the recorded behavior or evidence gap. |
| 861 | #3167 `e72774277c2cfb20c2289caf3d7876ba77af813c` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 17: Resolve the recorded behavior or evidence gap. |
| 862 | #3165 `d95aa381f29d2a8852c92f702a85d28b22327642` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 18: Resolve the recorded behavior or evidence gap. |
| 863 | #3163 `6affe0b5bb8ed5b4b23fadc72a1829ebd423e4f8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 19: Resolve the recorded behavior or evidence gap. |
| 864 | #3161 `4842f75d3ea50146abbe498704240f08e6f998d3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 20: Resolve the recorded behavior or evidence gap. |
| 865 | #3143 `f2ccd04ef0a565eaa8328deaeaf026100f3fb7b8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 21: Resolve the recorded behavior or evidence gap. |
| 867 | #3125 `85a4b8fb538b6cddfb81c1480a8a38fddbecae78` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 23: Resolve the recorded behavior or evidence gap. |
| 868 | #3124 `d0fb09e894fdb59f4e6db49938d348f5505f0f6e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 24: Resolve the recorded behavior or evidence gap. |
| 869 | #3117 `76ffaf23eccc70ed93c50673bb7f85dc4b4a802e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 25: Resolve the recorded behavior or evidence gap. |
| 870 | #3114 `ed6c739e6a98afb5ab6352db8672e3c712556a8a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 26: Resolve the recorded behavior or evidence gap. |
| 871 | #3111 `6dbcb916fdac3599702f4f97b59e12cf772e1b00` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 27: Resolve the recorded behavior or evidence gap. |
| 872 | #3107 `74559cf0783b532d4bed3f4f6cbdf995b4460ece` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 28: Resolve the recorded behavior or evidence gap. |
| 873 | #3069 `abd211c52014d804c27829da7167ec5627518c05` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 29: Resolve the recorded behavior or evidence gap. |
| 874 | #3066 `d15fab0261179ce1ed5ff6b367effdad08a83e41` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 30: Resolve the recorded behavior or evidence gap. |
| 875 | #3065 `67b8fafc1f5ee5d73583f5f9655282aeaae53b43` | unresolved | [Batch row](9router-freeze-pr-dispositions-0851-0875.md), line 31: Resolve the recorded behavior or evidence gap. |
| 876 | #3064 `6ce3a10b695ca7c49341768a47be6d5e7f0ffdab` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 11: Resolve the recorded behavior or evidence gap. |
| 877 | #3062 `83319b8c67ec42dbdb1457b37ab3f10123e1b821` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 12: Resolve the recorded behavior or evidence gap. |
| 879 | #3057 `1fec611344fd56d318b363cb45bdc5e84dfb1d6f` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 14: Resolve the recorded behavior or evidence gap. |
| 880 | #3055 `91a1cc46e61ab9320f7279be64b6fae1c6af6e19` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 15: Resolve the recorded behavior or evidence gap. |
| 881 | #3054 `78a0203267be9d6e29d63bd2c7db117521ae3901` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 16: Resolve the recorded behavior or evidence gap. |
| 882 | #3048 `0ad900474cf6666f4bd6affc0c0ecdb89e211654` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 17: Resolve the recorded behavior or evidence gap. |
| 883 | #3047 `c088ba7e1175b425f30e14227781aa80c750d719` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 18: Resolve the recorded behavior or evidence gap. |
| 884 | #3042 `27eec3a4d272d822f9801769a80c6cec28260b85` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 19: Resolve the recorded behavior or evidence gap. |
| 886 | #3038 `82826557fd0a7a3245f515cd698cba6f0860104c` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 21: Resolve the recorded behavior or evidence gap. |
| 887 | #3031 `d7d1cfbfc4a818668f799f1abd3ea276de5b0023` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 22: Resolve the recorded behavior or evidence gap. |
| 888 | #3026 `76d5b41f68a79b157304738a0496980010867edc` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 23: Resolve the recorded behavior or evidence gap. |
| 890 | #3015 `fe75f5c67105a254a0cf9c9c2ad59cde844a6e60` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 25: Resolve the recorded behavior or evidence gap. |
| 891 | #3012 `c830bdaadc62e3c3a2cd2e6be4875b7ae323fa38` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 26: Resolve the recorded behavior or evidence gap. |
| 893 | #2997 `0b2ac02c9996c4ceda0d991e4ab21da6046b3367` | port candidate | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 28: Resolve the recorded behavior or evidence gap. |
| 894 | #2960 `d1e9d4d24a9710b4836b367e660e29a5adb1b6e8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 29: Resolve the recorded behavior or evidence gap. |
| 895 | #2959 `0f58c94ca4d916085cb9f8f6aa2e65605a6ad636` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 30: Resolve the recorded behavior or evidence gap. |
| 896 | #2957 `44a9cabcee8753ae234e426e871a158eafd00f71` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 31: Resolve the recorded behavior or evidence gap. |
| 900 | #2952 `d2fd11b11698795a2c4479ef6906304f22162475` | unresolved | [Batch row](9router-freeze-pr-dispositions-0876-0900.md), line 35: Resolve the recorded behavior or evidence gap. |
| 901 | #2948 `2ae96d8dd4e88bc6ea678c3c9077692360b7f352` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 11: Resolve the recorded behavior or evidence gap. |
| 904 | #2943 `bf653e7c560ce727b369b3098ab11565b7d50d9e` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 14: Resolve the recorded behavior or evidence gap. |
| 905 | #2941 `5b81b5b8145e264615e410feb12882a55b69ba11` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 15: Resolve the recorded behavior or evidence gap. |
| 906 | #2937 `9ed4470949c9522c0f8fd7f1b456eb1780f68afc` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 16: Resolve the recorded behavior or evidence gap. |
| 915 | #2908 `ecb5558384b05d27de41144477dff8110871bb84` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 25: Resolve the recorded behavior or evidence gap. |
| 916 | #2907 `ca6120f19aa2df6370642e62fc0af878f000aeb8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 26: Resolve the recorded behavior or evidence gap. |
| 919 | #2899 `d2be588a852bef059c85cdbee8b5b1e4bb523b9f` | port candidate | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 29: Resolve the recorded behavior or evidence gap. |
| 920 | #2898 `590804d50b21fed381060298902a9c6961787091` | unresolved | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 30: Resolve the recorded behavior or evidence gap. |
| 922 | #2892 `7569ff84f492139eefdddfe7710d34c07ffde4af` | unresolved | [Batch row](9router-freeze-pr-dispositions-0901-0925.md), line 32: Resolve the recorded behavior or evidence gap. |
| 930 | #2847 `5e2d86ce65a874333eb813e8c0301ac9c595d68d` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 11: Resolve the recorded behavior or evidence gap. |
| 932 | #2836 `52f6595fe7819147670e44be25e125b2a484d5a1` | port candidate | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 13: Resolve the recorded behavior or evidence gap. |
| 935 | #2829 `15032fe2ac6c1a56942278e0ad9a85f085e51376` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 16: Resolve the recorded behavior or evidence gap. |
| 936 | #2824 `f39e8ee4d115b34275683a9fde6e723e17385b14` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 17: Resolve the recorded behavior or evidence gap. |
| 941 | #2809 `1e0887bb84afd6bf994c5109055bb29a6532e1dc` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 22: Resolve the recorded behavior or evidence gap. |
| 945 | #2798 `6584cf35436c8b6ad225bcc04e06d4d4436384ad` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 26: Resolve the recorded behavior or evidence gap. |
| 948 | #2786 `f3705be2293f0f50547f1ed588e99a0909f9fad4` | unresolved | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 29: Resolve the recorded behavior or evidence gap. |
| 949 | #2784 `8b2d316ce4a668420c909a0a5a5a4ae5496f84cb` | port candidate | [Batch row](9router-freeze-pr-dispositions-0926-0950.md), line 30: Resolve the recorded behavior or evidence gap. |
| 952 | #2777 `b190399ebcb9e970d2063d4c73707a655f71d150` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 12: Resolve the recorded behavior or evidence gap. |
| 953 | #2776 `cf284cab60ddde4df387f877399b4cec10999d49` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 13: Resolve the recorded behavior or evidence gap. |
| 956 | #2770 `ea18e5653e619bbeeee190e510d1605e2d091bb8` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 16: Resolve the recorded behavior or evidence gap. |
| 957 | #2769 `11678c940e13ef544c7b454102eddcf4b1552b0e` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 17: Resolve the recorded behavior or evidence gap. |
| 959 | #2762 `44cdc4d78c43192b6c9ed784413673b2b1a47bdc` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 19: Resolve the recorded behavior or evidence gap. |
| 961 | #2760 `3d0ba4b54b107f1c9520f2d7e54ff4819a04af42` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 21: Resolve the recorded behavior or evidence gap. |
| 962 | #2756 `3ddf918f29f0772b7c1c820b0d8378f88a8ae113` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 22: Resolve the recorded behavior or evidence gap. |
| 963 | #2755 `c8d83f39f659705c23721c84aeffeb4a333ee6a2` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 23: Resolve the recorded behavior or evidence gap. |
| 964 | #2753 `60d129d83082badb63286d5efe1a096ea5240457` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 24: Resolve the recorded source and behavior gaps. |
| 965 | #2748 `ec02588cc192bdddc9581b459039f301becff112` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 25: Resolve the recorded behavior or evidence gap. |
| 967 | #2738 `48f9442d6c474b4d8aef6892759b6d75c5310a6d` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 27: Resolve the recorded behavior or evidence gap. |
| 968 | #2736 `705f1a2dddf8bfb9d8eb2d2be418d8f1dbbe18f3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 28: Resolve the recorded behavior or evidence gap. |
| 971 | #2725 `347358e808b40718375e1313845e447d78ad7144` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 31: Resolve the recorded behavior or evidence gap. |
| 972 | #2724 `858ff8267adfdcaf1c78d4bf4c5738eb98dfd242` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 32: Resolve the recorded behavior or evidence gap. |
| 973 | #2723 `dc963efaf0c60658043e663f5cb258549b257dfc` | port candidate | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 33: Resolve the recorded behavior or evidence gap. |
| 974 | #2715 `abb55af6a6ba3106bfb474a387ca0c57818890b3` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 34: Resolve the recorded behavior or evidence gap. |
| 975 | #2713 `8817537ba0a7b9b0b8dc877f832827d92933de2a` | unresolved | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 35: Resolve the recorded behavior or evidence gap. |
| 976 | #2710 `1548ea6495175f727f4b7b7144229e5e0d232bfd` | port candidate | [Batch row](9router-freeze-pr-dispositions-0976-1000.md), line 9: Resolve the recorded behavior or evidence gap. |
| 998 | #2647 `d0c5b59c5b3797a1da8286cacb96f466803b4334` | unresolved | [Batch row](9router-freeze-pr-dispositions-0976-1000.md), line 31: Resolve the recorded behavior or evidence gap. |
| 1005 | #2615 `da0b4687ea582e3ac5f301e80779ce53464ed19d` | Port candidate | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 11: Resolve the recorded behavior or evidence gap. |
| 1006 | #2605 `33090d8bf6c47ec8c43d878ac8dda52faaa3abe4` | Unresolved | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 12: Resolve the recorded behavior or evidence gap. |
| 1010 | #2576 `2e94bee72b0076aecf4f4e11bbfd8d8f975ef368` | Unresolved | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 16: Resolve the recorded behavior or evidence gap. |
| 1011 | #2575 `ea4020276e707fe82be15826ed507b18446b7a36` | Port candidate | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1017 | #2553 `d270e05dc6a3877690f210e2608ff3af6a5f78a0` | Port candidate | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 23: Resolve the recorded behavior or evidence gap. |
| 1025 | #2525 `72385571c61a6ffd0846c06b312fca6290c03e02` | Unresolved | [Batch row](9router-freeze-pr-dispositions-1001-1025.md), line 31: Resolve the recorded behavior or evidence gap. |
| 1036 | #2439 `6e1c9e8c08d147aa9e2375500a9ea4def1f0a6d5` | unresolved | [Batch row](9router-freeze-pr-dispositions-1026-1050.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1040 | #2414 `2d77831f750cd4bbe4c8677b153922a1a1d07ce5` | unresolved | [Batch row](9router-freeze-pr-dispositions-1026-1050.md), line 21: Resolve the recorded behavior or evidence gap. |
| 1043 | #2373 `a50f9d3747d63641ca6545f0fec413ad05ed415a` | unresolved | [Batch row](9router-freeze-pr-dispositions-1026-1050.md), line 24: Resolve the recorded behavior or evidence gap. |
| 1048 | #2343 `0d193f8327350d30478f5c78c555964ebc9131fd` | unresolved | [Batch row](9router-freeze-pr-dispositions-1026-1050.md), line 29: Resolve the recorded behavior or evidence gap. |
| 1059 | #2266 `5307cc599254d0e8ab8d51721385376ab4672233` | unresolved | [Batch row](9router-freeze-pr-dispositions-1051-1075.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1072 | #2172 `e72b57475f4a6ea23f49c884c45597e19df078e7` | unresolved | [Batch row](9router-freeze-pr-dispositions-1051-1075.md), line 30: Resolve the recorded behavior or evidence gap. |
| 1079 | #2140 `2cbb71bf729837f1e5235b7d6cc4f8acab866996` | unresolved | [Batch row](9router-freeze-pr-dispositions-1076-1100.md), line 10: Resolve the recorded behavior or evidence gap. |
| 1083 | #2124 `b20893ce571a7768565657a6598989155b4e9f01` | port candidate | [Batch row](9router-freeze-pr-dispositions-1076-1100.md), line 14: Resolve the recorded behavior or evidence gap. |
| 1088 | #2068 `25f5bec5f69e20e00998fe9dcc42524217adf390` | unresolved | [Batch row](9router-freeze-pr-dispositions-1076-1100.md), line 19: Resolve the recorded behavior or evidence gap. |
| 1092 | #2030 `c868dd8fb41a4cd7c6eb882466f4c9a1bd0d44d7` | port candidate | [Batch row](9router-freeze-pr-dispositions-1076-1100.md), line 23: Resolve the recorded behavior or evidence gap. |
| 1099 | #1991 `3111d850ac23f6d085583af541c30779ab5fae04` | port candidate | [Batch row](9router-freeze-pr-dispositions-1076-1100.md), line 30: Resolve the recorded behavior or evidence gap. |
| 1105 | #1938 `31fb1a4e97b05b5e12edf35df6183c35b7832ba5` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 11: Resolve the recorded behavior or evidence gap. |
| 1106 | #1936 `a506b3d40c9165326b71f64bcceda89f7e3f9413` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 12: Resolve the recorded behavior or evidence gap. |
| 1107 | #1925 `576a451cb547d1efda748c9fd06a492f880a0940` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 13: Resolve the recorded behavior or evidence gap. |
| 1111 | #1900 `d1c96fa95a3fe54611258d956cb2b346b171b68e` | port candidate | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1114 | #1883 `04ef908337a4ea802583b5eb22025fc015eebb3d` | port candidate | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 20: Resolve the recorded behavior or evidence gap. |
| 1118 | #1829 `ae32dcfebeb6cd9187e87dd8c78c3e4be3c6b082` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 24: Resolve the recorded behavior or evidence gap. |
| 1120 | #1827 `1cfe46f326fa0406870bbaeeb6e41b75ca74d2a8` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 26: Resolve the recorded behavior or evidence gap. |
| 1121 | #1825 `9055b92df8e68fe70c7ba588b188758468684933` | port candidate | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 27: Resolve the recorded behavior or evidence gap. |
| 1125 | #1819 `46226233f89601b4cd7a1596c3d613d4e3614060` | unresolved | [Batch row](9router-freeze-pr-dispositions-1101-1125.md), line 31: Resolve the recorded behavior or evidence gap. |
| 1131 | #1802 `06404a0dd0a18481537b34c26383774efee4c1c3` | port candidate | [Batch row](9router-freeze-pr-dispositions-1126-1150.md), line 12: Resolve the recorded behavior or evidence gap. |
| 1132 | #1801 `5de9e03e90e76d7e2bbf4acf67b7fa8071f06ede` | port candidate | [Batch row](9router-freeze-pr-dispositions-1126-1150.md), line 13: Resolve the recorded behavior or evidence gap. |
| 1147 | #1716 `4bc85c41031f6985d74ea6dc6cddd1013b0daab0` | port candidate | [Batch row](9router-freeze-pr-dispositions-1126-1150.md), line 28: Resolve the recorded behavior or evidence gap. |
| 1151 | #1686 `e84abdcb3aa29418306d5bd2d27817f1a19a4378` | unresolved | [Batch row](9router-freeze-pr-dispositions-1151-1175.md), line 9: Resolve the recorded behavior or evidence gap. |
| 1153 | #1681 `e38ebf3c68b7753276ebb057aeea32cec0ecabe1` | port candidate | [Batch row](9router-freeze-pr-dispositions-1151-1175.md), line 11: Resolve the recorded behavior or evidence gap. |
| 1161 | #1636 `af030cc1ed496376406ac7bab3c5e076fe0e9998` | unresolved | [Batch row](9router-freeze-pr-dispositions-1151-1175.md), line 19: Resolve the recorded behavior or evidence gap. |
| 1163 | #1615 `0d3c12ab646277669ad6c754b32210d2923c467c` | unresolved | [Batch row](9router-freeze-pr-dispositions-1151-1175.md), line 21: Resolve the recorded behavior or evidence gap. |
| 1168 | #1585 `cc86b6ed0539d6fe6090f1c8c4185d9575d7727a` | unresolved | [Batch row](9router-freeze-pr-dispositions-1151-1175.md), line 26: Resolve the recorded behavior or evidence gap. |
| 1177 | #1510 `f2f8515916b5dab758146e39f0a2eb26e89b29ea` | unresolved | [Batch row](9router-freeze-pr-dispositions-1176-1200.md), line 8: Resolve the recorded behavior or evidence gap. |
| 1178 | #1509 `e4d040049da67f6c0df9cc75c7ab72418e1914c4` | unresolved | [Batch row](9router-freeze-pr-dispositions-1176-1200.md), line 9: Resolve the recorded behavior or evidence gap. |
| 1179 | #1508 `03536b8bba498564f81ac2a6e4b3d8aa5b2925c8` | unresolved | [Batch row](9router-freeze-pr-dispositions-1176-1200.md), line 10: Resolve the recorded behavior or evidence gap. |
| 1186 | #1497 `cd3153081e49a56857ac0be731fa788423299829` | unresolved | [Batch row](9router-freeze-pr-dispositions-1176-1200.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1188 | #1478 `4e69a0c804c756acf9363603df716dc8b2625d4d` | unresolved | [Batch row](9router-freeze-pr-dispositions-1176-1200.md), line 19: Resolve the recorded behavior or evidence gap. |
| 1203 | #1418 `3e3f488b8255387221e0413ee1428b7d1a99f336` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 11: Resolve the recorded behavior or evidence gap. |
| 1207 | #1405 `acd6d204a52604dd1aba8b2ddfa599f240d4dcc7` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 15: Resolve the recorded behavior or evidence gap. |
| 1209 | #1401 `f995f152827137ef7726c7db7083402f2dba3cfd` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1211 | #1392 `539634613b769c91d8e5af63a84382bd58044363` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 19: Resolve the recorded behavior or evidence gap. |
| 1215 | #1385 `d3e543341f5edde062d100f8448bc693fc1a8580` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 23: Resolve the recorded behavior or evidence gap. |
| 1220 | #1367 `0b311735f0334c1ab0f270c953dc75cb82ecc9d1` | port candidate | [Batch row](9router-freeze-pr-dispositions-1201-1225.md), line 28: Resolve the recorded behavior or evidence gap. |
| 1231 | #1334 `46e9c14148b506bbe88b2da42d0395dbbf98d876` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 16: Resolve the recorded behavior or evidence gap. |
| 1237 | #1313 `eb93debe3e0041e9feb1fdc2e9c56681a3d1eea5` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 22: Resolve the recorded behavior or evidence gap. |
| 1241 | #1288 `5b2b6c6e1a5766aa0ed1d175a9b3e968e9c3a8a8` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 26: Resolve the recorded behavior or evidence gap. |
| 1242 | #1287 `e791b03165ad22b9447e89691614597f96aa755f` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 27: Resolve the recorded behavior or evidence gap. |
| 1243 | #1286 `cc9a35e384546e57478a6c7743de0aa19b394dc4` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 28: Resolve the recorded behavior or evidence gap. |
| 1244 | #1273 `6b5c31675ebc679117cf097ebf42b1d4686d685b` | unresolved | [Batch row](9router-freeze-pr-dispositions-1226-1250.md), line 29: Resolve the recorded behavior or evidence gap. |
| 1257 | #1195 `910880d3841f0a80a9731c433494ef086bb91f67` | unresolved | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 15: Resolve the recorded behavior or evidence gap. |
| 1258 | #1193 `73ded492b51ffaeef58a055f914d2af83caf16b2` | unresolved | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 16: Resolve the recorded behavior or evidence gap. |
| 1259 | #1185 `5fbb4bdca1857036bbda7d83eaf84140f9d0b162` | port candidate | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1260 | #1176 `6213d5fb8ad39698128845611c41d2e8b28aeb58` | port candidate | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 18: Resolve the recorded source and behavior gaps. |
| 1264 | #1161 `d56de78edd56308265edd2e2671b6a1084f16d83` | port candidate | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 22: Resolve the recorded behavior or evidence gap. |
| 1269 | #1140 `77ba3d86a2065a3be0ef59a06e66edfaf4fdfa77` | unresolved | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 27: Resolve the recorded behavior or evidence gap. |
| 1271 | #1127 `a407f87381bd5618c9b4c1780501dcda6612bd94` | port candidate | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 29: Resolve the recorded behavior or evidence gap. |
| 1274 | #1107 `cdb6ea5fe8722aee4f66d9e3d3195f35dd7b1f05` | unresolved | [Batch row](9router-freeze-pr-dispositions-1251-1275.md), line 32: Resolve the recorded behavior or evidence gap. |
| 1292 | #931 `d9ae59ea182b0e3a0d287b60647ec652d8a9c9da` | port candidate | [Batch row](9router-freeze-pr-dispositions-1276-1300.md), line 25: Resolve the recorded behavior or evidence gap. |
| 1294 | #918 `3955df14a582f77e8089c273039517a7273811af` | unresolved | [Batch row](9router-freeze-pr-dispositions-1276-1300.md), line 27: Resolve the recorded behavior or evidence gap. |
| 1296 | #891 `aeda622b57a8360bb394b03b04fe9222c61425de` | unresolved | [Batch row](9router-freeze-pr-dispositions-1276-1300.md), line 29: Resolve the recorded behavior or evidence gap. |
| 1304 | #864 `e1fc5ee65d86418a4caa81c1b76f41857a6ede28` | port candidate / partial | [Batch row](9router-freeze-pr-dispositions-1301-1325.md), line 12: Resolve the recorded behavior or evidence gap. |
| 1305 | #854 `881426e79c3ace95bc833ef5056de49cafce022f` | port candidate | [Batch row](9router-freeze-pr-dispositions-1301-1325.md), line 13: Resolve the recorded behavior or evidence gap. |
| 1308 | #794 `ba9761558b0a9800e00b7cfbacded17998b262b2` | unresolved | [Batch row](9router-freeze-pr-dispositions-1301-1325.md), line 16: Resolve the recorded behavior or evidence gap. |
| 1309 | #758 `ba58e5a38fb4e8615107d8ad08b9d9e6166e001d` | unresolved / partial | [Batch row](9router-freeze-pr-dispositions-1301-1325.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1326 | #646 `0eb6d47b49d19ceee2f81b20c068af190aac27cf` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 9: Resolve the recorded behavior or evidence gap. |
| 1330 | #641 `61146c0889dd948b04e900a88c5dc92867c11ebd` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 13: Resolve the recorded behavior or evidence gap. |
| 1331 | #640 `480efa89029415e787c239bdebedceecc0d22db2` | unresolved | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 14: Resolve the recorded behavior or evidence gap. |
| 1335 | #629 `c43e2599e548a198aa964769c3f4daf762cba999` | unresolved | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 18: Resolve the recorded behavior or evidence gap. |
| 1337 | #621 `79983d50d9e2e9215b2e701747830def7fd87f5d` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 20: Resolve the recorded behavior or evidence gap. |
| 1339 | #586 `78950cfbd0697a07c0e3cd82d68d40fbc40e37c1` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 22: Resolve the recorded behavior or evidence gap. |
| 1340 | #584 `8dde23ff579c511affbbb14366b8e378cfbbb9f2` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 23: Resolve the recorded behavior or evidence gap. |
| 1342 | #576 `9a2226ed64d911a4755ae02ba3ed7ef8b7e714a4` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 25: Resolve the recorded behavior or evidence gap. |
| 1343 | #568 `2efb0ca22a684f1dfc4e187993863837dc517707` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 26: Resolve the recorded behavior or evidence gap. |
| 1344 | #534 `e7d82df272dbf636b8979d037f7a21d296ad2432` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 27: Resolve the recorded behavior or evidence gap. |
| 1346 | #513 `ad6a288c2cafa199b3096aa90f45e53b675a4380` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 29: Resolve the recorded behavior or evidence gap. |
| 1349 | #474 `2de02805c233fe2c67cd1809e8bba6407d2d29a9` | port candidate | [Batch row](9router-freeze-pr-dispositions-1326-1350.md), line 32: Resolve the recorded behavior or evidence gap. |
| 1352 | #467 `6fe61f20fad0017c3dba515327191f1b69fd227d` | port candidate | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 10: Resolve the recorded behavior or evidence gap. |
| 1359 | #412 `71976748ece2fa57eb8b9aec7ecfcd61475e26c1` | port candidate | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 17: Resolve the recorded behavior or evidence gap. |
| 1361 | #407 `9feaedf548100d4623331915df6092c95b820559` | unresolved | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 19: Resolve the recorded behavior or evidence gap. |
| 1362 | #392 `3a597f067f9359180dab5cb1c2e3fde9a0755433` | unresolved | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 20: Resolve the recorded behavior or evidence gap. |
| 1365 | #297 `d6169bb8568775bccdd45a33b7ac351d46ab71e8` | unresolved | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 23: Resolve the recorded behavior or evidence gap. |
| 1372 | #130 `9dcd41701cd3fd1eea374bbb05af53d79a62bb67` | unresolved | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 30: Resolve the recorded behavior or evidence gap. |
| 1373 | #112 `e3a68651603ed064689e9e7c2bca9040edb140ca` | port candidate | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 31: Resolve the recorded behavior or evidence gap. |
| 1374 | #111 `81429aafb872780e1e840ec87a5727e8433daafa` | port candidate | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 32: Resolve the recorded behavior or evidence gap. |
| 1375 | #1 `9221ef691a48550e68739c9c434314d253b39f29` | unresolved | [Batch row](9router-freeze-pr-dispositions-1351-1375.md), line 33: Resolve the recorded behavior or evidence gap. |

### Additional source-proof flags

These rows contain retrieval-failure or title-only language but have another recorded label. The phrase may describe an earlier attempt rather than a remaining failure. Read the complete row and its cited receipt before treating it as terminal; a failed attempt by itself does not overturn a later successful pinned comparison.

| Snapshot row | Frozen PR and head | Recorded label | Evidence |
| ---: | --- | --- | --- |
| 639 | #3960 `d2d795aadf70197f073e8993518f6861dfd50ae3` | already present | [Batch row](9router-freeze-pr-dispositions-0626-0650.md), line 22 |
| 828 | #3238 `39093a01b45060eb283a8f932948963fe526e82f` | already present | [Batch row](9router-freeze-pr-dispositions-0826-0850.md), line 9 |
| 955 | #2774 `a9065970b332c84d9bea82793011faa45f8924b4` | already present | [Batch row](9router-freeze-pr-dispositions-0951-0975.md), line 15 |

### Assigned report index

Each link covers its named contiguous snapshot slice. The worklist above links directly to the primary rows; terminal-label details and downstream PR citations remain in the corresponding batch rows.

| Snapshot rows | Report |
| --- | --- |
| 1–25 | [9router-freeze-pr-dispositions-0001-0025.md](9router-freeze-pr-dispositions-0001-0025.md) |
| 26–50 | [9router-freeze-pr-dispositions-0026-0050.md](9router-freeze-pr-dispositions-0026-0050.md) |
| 51–75 | [9router-freeze-pr-dispositions-0051-0075.md](9router-freeze-pr-dispositions-0051-0075.md) |
| 76–100 | [9router-freeze-pr-dispositions-0076-0100.md](9router-freeze-pr-dispositions-0076-0100.md) |
| 101–125 | [9router-freeze-pr-dispositions-0101-0125.md](9router-freeze-pr-dispositions-0101-0125.md) |
| 126–150 | [9router-freeze-pr-dispositions-0126-0150.md](9router-freeze-pr-dispositions-0126-0150.md) |
| 151–175 | [9router-freeze-pr-dispositions-0151-0175.md](9router-freeze-pr-dispositions-0151-0175.md) |
| 176–200 | [9router-freeze-pr-dispositions-0176-0200.md](9router-freeze-pr-dispositions-0176-0200.md) |
| 201–225 | [9router-freeze-pr-dispositions-0201-0225.md](9router-freeze-pr-dispositions-0201-0225.md) |
| 226–250 | [9router-freeze-pr-dispositions-0226-0250.md](9router-freeze-pr-dispositions-0226-0250.md) |
| 251–275 | [9router-freeze-pr-dispositions-0251-0275.md](9router-freeze-pr-dispositions-0251-0275.md) |
| 276–300 | [9router-freeze-pr-dispositions-0276-0300.md](9router-freeze-pr-dispositions-0276-0300.md) |
| 301–325 | [9router-freeze-pr-dispositions-0301-0325.md](9router-freeze-pr-dispositions-0301-0325.md) |
| 326–350 | [9router-freeze-pr-dispositions-0326-0350.md](9router-freeze-pr-dispositions-0326-0350.md) |
| 351–375 | [9router-freeze-pr-dispositions-0351-0375.md](9router-freeze-pr-dispositions-0351-0375.md) |
| 376–400 | [9router-freeze-pr-dispositions-0376-0400.md](9router-freeze-pr-dispositions-0376-0400.md) |
| 401–425 | [9router-freeze-pr-dispositions-0401-0425.md](9router-freeze-pr-dispositions-0401-0425.md) |
| 426–450 | [9router-freeze-pr-dispositions-0426-0450.md](9router-freeze-pr-dispositions-0426-0450.md) |
| 451–475 | [9router-freeze-pr-dispositions-0451-0475.md](9router-freeze-pr-dispositions-0451-0475.md) |
| 476–500 | [9router-freeze-pr-dispositions-0476-0500.md](9router-freeze-pr-dispositions-0476-0500.md) |
| 501–525 | [9router-freeze-pr-dispositions-0501-0525.md](9router-freeze-pr-dispositions-0501-0525.md) |
| 526–550 | [9router-freeze-pr-dispositions-0526-0550.md](9router-freeze-pr-dispositions-0526-0550.md) |
| 551–575 | [9router-freeze-pr-dispositions-0551-0575.md](9router-freeze-pr-dispositions-0551-0575.md) |
| 576–600 | [9router-freeze-pr-dispositions-0576-0600.md](9router-freeze-pr-dispositions-0576-0600.md) |
| 601–625 | [9router-freeze-pr-dispositions-0601-0625.md](9router-freeze-pr-dispositions-0601-0625.md) |
| 626–650 | [9router-freeze-pr-dispositions-0626-0650.md](9router-freeze-pr-dispositions-0626-0650.md) |
| 651–675 | [9router-freeze-pr-dispositions-0651-0675.md](9router-freeze-pr-dispositions-0651-0675.md) |
| 676–700 | [9router-freeze-pr-dispositions-0676-0700.md](9router-freeze-pr-dispositions-0676-0700.md) |
| 701–725 | [9router-freeze-pr-dispositions-0701-0725.md](9router-freeze-pr-dispositions-0701-0725.md) |
| 726–750 | [9router-freeze-pr-dispositions-0726-0750.md](9router-freeze-pr-dispositions-0726-0750.md) |
| 751–775 | [9router-freeze-pr-dispositions-0751-0775.md](9router-freeze-pr-dispositions-0751-0775.md) |
| 776–800 | [9router-freeze-pr-dispositions-0776-0800.md](9router-freeze-pr-dispositions-0776-0800.md) |
| 801–825 | [9router-freeze-pr-dispositions-0801-0825.md](9router-freeze-pr-dispositions-0801-0825.md) |
| 826–850 | [9router-freeze-pr-dispositions-0826-0850.md](9router-freeze-pr-dispositions-0826-0850.md) |
| 851–875 | [9router-freeze-pr-dispositions-0851-0875.md](9router-freeze-pr-dispositions-0851-0875.md) |
| 876–900 | [9router-freeze-pr-dispositions-0876-0900.md](9router-freeze-pr-dispositions-0876-0900.md) |
| 901–925 | [9router-freeze-pr-dispositions-0901-0925.md](9router-freeze-pr-dispositions-0901-0925.md) |
| 926–950 | [9router-freeze-pr-dispositions-0926-0950.md](9router-freeze-pr-dispositions-0926-0950.md) |
| 951–975 | [9router-freeze-pr-dispositions-0951-0975.md](9router-freeze-pr-dispositions-0951-0975.md) |
| 976–1000 | [9router-freeze-pr-dispositions-0976-1000.md](9router-freeze-pr-dispositions-0976-1000.md) |
| 1001–1025 | [9router-freeze-pr-dispositions-1001-1025.md](9router-freeze-pr-dispositions-1001-1025.md) |
| 1026–1050 | [9router-freeze-pr-dispositions-1026-1050.md](9router-freeze-pr-dispositions-1026-1050.md) |
| 1051–1075 | [9router-freeze-pr-dispositions-1051-1075.md](9router-freeze-pr-dispositions-1051-1075.md) |
| 1076–1100 | [9router-freeze-pr-dispositions-1076-1100.md](9router-freeze-pr-dispositions-1076-1100.md) |
| 1101–1125 | [9router-freeze-pr-dispositions-1101-1125.md](9router-freeze-pr-dispositions-1101-1125.md) |
| 1126–1150 | [9router-freeze-pr-dispositions-1126-1150.md](9router-freeze-pr-dispositions-1126-1150.md) |
| 1151–1175 | [9router-freeze-pr-dispositions-1151-1175.md](9router-freeze-pr-dispositions-1151-1175.md) |
| 1176–1200 | [9router-freeze-pr-dispositions-1176-1200.md](9router-freeze-pr-dispositions-1176-1200.md) |
| 1201–1225 | [9router-freeze-pr-dispositions-1201-1225.md](9router-freeze-pr-dispositions-1201-1225.md) |
| 1226–1250 | [9router-freeze-pr-dispositions-1226-1250.md](9router-freeze-pr-dispositions-1226-1250.md) |
| 1251–1275 | [9router-freeze-pr-dispositions-1251-1275.md](9router-freeze-pr-dispositions-1251-1275.md) |
| 1276–1300 | [9router-freeze-pr-dispositions-1276-1300.md](9router-freeze-pr-dispositions-1276-1300.md) |
| 1301–1325 | [9router-freeze-pr-dispositions-1301-1325.md](9router-freeze-pr-dispositions-1301-1325.md) |
| 1326–1350 | [9router-freeze-pr-dispositions-1326-1350.md](9router-freeze-pr-dispositions-1326-1350.md) |
| 1351–1375 | [9router-freeze-pr-dispositions-1351-1375.md](9router-freeze-pr-dispositions-1351-1375.md) |

The review lane retains all OmniRoute implementation and the merge lock. Any subsequent implementation, review and release work remains subject to the repository contributor contract and protected production boundaries. No provider calls, source retrieval, tests of product behavior, or changes to frozen/published heads were performed for this reconciliation.
