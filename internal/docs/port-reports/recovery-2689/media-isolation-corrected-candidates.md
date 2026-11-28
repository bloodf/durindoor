# #2034 / #2689 corrected private recovery candidates

Status: **NOT READY**. Mechanical source-only assembly records; no gate, qualification, runtime, review, or acceptance claim. No dependencies were installed and no tests or package gates were run.

## Lifecycle correction applied to A

The source prerequisite is the final report and head `1b5aa091263a26fe20efab3327207d69387838d8` in `internal/docs/port-reports/media-registration-clock-isolation.md`. Its source-only correction is authored commit `44c6f78954aff52f10ea0a9add58a5f85a31c85f`. The separate documentation follow-up was not picked. No source report containing execution attribution was copied into a candidate.

| Artifact | Base | Head | Tree | SHA-256 (`git diff --binary base..head`) |
| --- | --- | --- | --- | --- |
| A2 `auth/2034-media-test-isolation-corrected` | `0ada8bccba30a5e0211ce7b9c08afb09863abe71` | `911d99aa72368b5076d57d88b31aaa6aac948e3b` | `ba13026f15ca83b758483122aa18b15d571a1a61` | `295f0dcf60abc75ba6156c424c023a0e3ade0673dfa1bddf416719b49dac8d1b` |

A2 is a clean cherry-pick of the exact source correction. Its complete change is 167 additions and 13 removals across only these paths:
Its source-to-pick mapping is `44c6f78954aff52f10ea0a9add58a5f85a31c85f` → `911d99aa72368b5076d57d88b31aaa6aac948e3b`; both have stable patch ID `43f37fb83c44d9495a40f7710244bd1ef5a197d8`.

| Path | Added | Removed |
| --- | ---: | ---: |
| `tests/unit/helpers/closeAdapterWithin.js` | 17 | 0 |
| `tests/unit/register-native-01-adapter-lifecycle.test.js` | 135 | 0 |
| `tests/unit/register-native-01.test.js` | 15 | 13 |

The existing A test blob was retained as the cherry-pick base; only the authored lifecycle hunk was applied. The diff adds the helper import, adds `removeOwnedStorage()` and uses it before deleting the case directory, then closes in `afterAll` before removal and restores `DATA_DIR` in `finally`. It removes the old close-and-swallow cleanup. The import and lifecycle hooks changed; the existing test cases/assertions/deadlines were not rewritten. The new lifecycle file contains six cases (including the two `it.each` rows). No model-list or later native cases were transplanted.

## Recovery candidates

Each candidate is based directly on A2. B2 takes the six authored commits from unqualified old B `3d37942f6c118bffd62105ee17839d02655f88c3`; C2 and D2 take only their six provider commits mapped in their completed assembly reports. No old-A ancestry or native integration ancestry was imported.

| Candidate | Base | Head | Tree | SHA-256 (`git diff --binary base..head`) | Scope |
| --- | --- | --- | --- | --- | --- |
| B2 `auth/recovery-2689-tts-stages-02-corrected` | A2 `911d99aa72368b5076d57d88b31aaa6aac948e3b` | `375c54797482bb8a6544adb8b048f803b4787a48` | `3bb11493ce026c171aea55a1122b531c6f5084b0` | `d4dd50476ffa4f0f330746053fb69568bec9bd069f7f7cc91145b056fa4afd70` | 29 additions |
| C2 `auth/recovery-2689-stt-stages-03-corrected` | A2 `911d99aa72368b5076d57d88b31aaa6aac948e3b` | `9c55eef81963b0775db5c017c2d501e07688b7b9` | `6167348c4a107e1e1c7a5a0df77608ce4dd959df` | `8f92cb96dae50e30853c22c0fc174884cb76548928365f4ffc6b7a943b158069` | 27 paths |
| D2 `auth/recovery-2689-speech-stages-04-corrected` | A2 `911d99aa72368b5076d57d88b31aaa6aac948e3b` | `2109e1132783af5337e06e4c676483353ad4ac5e` | `dec799c7d99e413bc6dd5e40f11807948748211e` | `90201fcb5f66a5be7d47dd7b6b15fd8ba234af3f762b5e7b8c6c9101adfb8e35` | 27 paths |

### Pick mapping

Stable patch IDs below were computed from each exact source commit; the resulting picks retain matching patch IDs.

| Candidate | Source commit | Candidate commit | Stable patch ID |
| --- | --- | --- | --- |
| B2 | `2add0ddb1915fcd83e64bda6ab9d42ccfcb1fdea` | `f54f267022e16d3bd3a4f8662a5de9ae6d418108` | `0c5117e2171876c403aacbe3e6a88a5c0e60311e` |
| B2 | `0248f12e1e029fab40dc5681bc7be3c85ad9a1a9` | `80d4448566aee3d53651491884b4838e8aea9f3a` | `0e8138bf956528e96df068aea1599f7130fee9e9` |
| B2 | `d9d20d0e7aaf79838b8e1cf66ed14e2b2f0aa9b2` | `7b152ba8d9ffab83933bc513e007c0bb8a046e2b` | `8756b1ba300bb17d5cc529d60c2256b700ab2000` |
| B2 | `bb63df483f5a2e08dd70b4d6898e0018ebaee07e` | `0ca96705f7e270c664a38dfcad143356dd2c1641` | `7495bc4a9148e5ce6eacefaf06ceb0c3b89aab56` |
| B2 | `8741fffe85818c8f6235fc405e320b9f25ddbd90` | `5e7be3ed296b1898680638c1a40eabced7becff5` | `d6eb0ae7ea230f7e9f6be022bab5d3028dfe961d` |
| B2 | `3d37942f6c118bffd62105ee17839d02655f88c3` | `375c54797482bb8a6544adb8b048f803b4787a48` | `f5e0ee3e6870b2c498f153a1e132a8163f5ae288` |
| C2 | `79031b556833730d5bcb2ae0f40a628624434aea` | `4784d751f511f566984eb9e472ddfda3197bfb77` | `0c68c71b9a47868b3987bdc881ab146f673e518f` |
| C2 | `26c0c13a906969607f4ce200828d5035d6e98078` | `9974ad833f56c0f385886fbea002e20a12ee518e` | `31b836cfdb08483c7806b07e9f19c32a8eb68f3f` |
| C2 | `4d50305dbceb612e5ad130a32b572a01f6572c33` | `b2d6a71a3e4d30458913843cbd742b06d95bf7b3` | `c6c31fd39431cce2f13890ef8a5ed863f1ddde78` |
| C2 | `81cda84059b861fd0ef8ea2f42c2a436d8a93b66` | `89da7b41b81a0652d858dc891b69f9a35bce3ed1` | `02ea1f020a74d66278d055cf5eda4d789ea527be` |
| C2 | `c11f9cd7157b791ca5691749b556120a50f40a56` | `a3b1cabf27fdcdb7d2b9dc9dc305e25ce436ae18` | `02957fa0a72d66894b38729d9c60de3d4984c94e` |
| C2 | `4cb7cc093e6724f1fe62227e6fd522d90c0f1302` | `9c55eef81963b0775db5c017c2d501e07688b7b9` | `664b8fae0ad52061b97505f22285bc649e78f2e4` |
| D2 | `7af8734e52eb462f8042dd3df4e46053337190f9` | `d3113207e6945130f71df005d4489cee905466c7` | `f99c86f0fcbcd5ed4850c02ca06c5cd7625b5b76` |
| D2 | `3799fa4bdb1d331253077570b1e399d6dfde1ee0` | `d64b6f21865fd9990d10953429a0baddfebfb558` | `f2441c74e9d83771b8a3df5c9118ffbe0335a8af` |
| D2 | `68cb5a218c15f96b7ceb842837b3a0632dc01d2a` | `5c1a7e6b2db00686b4f4293adf536d81c4ca8251` | `fb8083372ebed5e36aeaeec41302f233047a6905` |
| D2 | `b2e14f59c814acea0ed82135b325af46ec497bdc` | `be20a6b5cd8d959139e6000115b93b9851874de3` | `4bbd5cdd995d71d4a3a2dc4fcf68c6ed5dcb2542` |
| D2 | `e65ded03c87cc2d19629d90c2a81ce9dfb8a2a2e` | `bcf3fa64bdb99f911dc36a40bf13302d5403f81c` | `696fb4f2c05ad1334c1595654150e2c9a6d6c451` |
| D2 | `9c1b4373082c50b0ce85962140a4e0be2e583d4b` | `2109e1132783af5337e06e4c676483353ad4ac5e` | `ab224dfc747db089e27668283cfb979a7e05d430` |

### Blob and static closure evidence

B2 has exactly the 29 provider paths from old B `228c9e2741ed7ec33161fe56cc2cb1c9b0acc376`; all 29 blobs match. The two A setup-test files are not counted among those provider paths and remain based on A2. C2 and D2 retain the provider blobs and source-patch identities recorded in their respective completed assembly reports; only their mapped six provider commits were picked here.

The correction helper resolves from `register-native-01.test.js`; the lifecycle regression's relative imports resolve to the helper and existing SQL.js adapter. The imported provider module and test closure counts reported by the completed C2 and D2 assembly records remain unchanged because their source files are unchanged. This is static path evidence only, not runtime qualification.

The tracked author set is recorded only as `authorSet: opaque`. Private execution identity and family information is excluded. No gate, READY, or live acceptance claim is made.
