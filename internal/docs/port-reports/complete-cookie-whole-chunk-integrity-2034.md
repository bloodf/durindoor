# Whole-plus-chunk session integrity (#2034)

Base: `3d6f25092f560b5198464984c13ff51be3b15b34` (includes the
`3c767167d43` chunk-hole and HAR-expiry protections, unchanged here).
Source freeze: 2026-11-27T23:49:25.752045Z. No upstream fetch was performed.
Product scope: `extensions/provider-cookie-capture/capture.js` only, plus docs and tests.
`src/**`, `open-sse/**`, `providers.js` and `manifest.json` are untouched.

## The gap this closes

`buildNextAuthSessionCookie` (`src/lib/providers/webCookieAuth.js`, read, not
changed) keeps every `__Secure-next-auth.session-token.N` chunk sorted by index
and drops the unchunked cookie as soon as any chunk is present. The server
import (`composeCookieHeader`) does the same. So a whole cookie never stands in
for a broken chunk set.

Before this change, with the whole cookie present, the extension read chunks
from `.0` only up to the first gap and stopped at 16 cookies in total. Two
results followed:

- whole + `.0` + `.2`: only `.0` was sent. The server accepted it as a
  contiguous set, and the stored, effective cookie was `.0` alone, which is a
  truncated session.
- whole + `.0`…`.15`: the cookie ceiling stopped the probe at `.14`, so `.15`
  was silently lost and the stored session was truncated.

## Behavior now

- NextAuth families (ChatGPT Web, ChatGPT Web Codex, Perplexity Web): with or
  without the whole cookie, the extension reads every exact name `.0`…`.15`
  plus the `.16` sentinel, which is at most 18 `cookies.get` calls per family.
  An approved chunk after a hole, or at `.16`, refuses the capture with
  `incomplete_cookies` before any POST. The pairing stays unspent and nothing
  is stored. There is no `cookies.getAll` and no foreign or unapproved name.
- Arena (`arena-auth-prod-v1.`, Supabase chunks): its consumer reads from `.0`
  up to the first gap, so with the whole cookie present the extension keeps
  first-gap reading. The existing `cookie-flow-lmarena-2034` orphan-after-gap
  case stays positive and unchanged. The probe now continues to `.15` and
  checks `.16` once `.0`…`.15` are all present. It is no longer cut short by
  the cookie count.
- At the ceiling: when the whole cookie plus its chunks exceed 16 cookies, the
  whole copy that the chunks supersede is left out, so all 16 chunks are sent.
  The effective cookie is the same one `buildNextAuthSessionCookie` would build
  from the browser's own jar. A set that still does not fit 16 cookies, or the
  unchanged 32 KiB body ceiling, is refused before any POST. No other
  precedence was introduced.
- Unchanged: selected tab, tab cookie store, origin, secure/domain filtering,
  server-side expiry rejection, redaction, one POST, and grant cleanup.

A missing last chunk with no higher index present still cannot be detected by
the extension or the server. Exact-name `cookies.get` returns one cookie per
name, so this work makes no claim about detecting duplicate domains.

## Tests

New: `tests/unit/complete-cookie-whole-chunk-integrity-2034.test.js` (35 cases).
It uses the real capture, the real pairing and import routes, isolated SQLite,
and the real `buildNextAuthSessionCookie`. The browser is mocked, and every
outbound fetch throws.

- Whole + `.0`+`.2`, `.1` only, `.0`+`.15`, `.0`…`.16` and `.16` alone are each
  refused for all three NextAuth providers. These cases check that no POST,
  network call or row is made, that the read list is bounded, and that the
  pairing can still be used.
- Whole-only, whole + 2 contiguous chunks, and whole + 16 chunks each store the
  full intended session. For each, the result is checked with
  `buildNextAuthSessionCookie`.
- 16 large chunks beside a whole cookie are refused (32 KiB limit).
- Insecure or foreign chunk metadata counts as absent, so a later chunk makes a
  hole. An expired chunk is still refused by the server, and nothing is stored.
- A broken tab store never falls back to a complete session in another store. A
  broken update leaves the stored session as it was. A good update replaces only
  the paired connection and keeps its proxy pool and priority, and the sibling
  account is not touched.
- Arena: whole + 16 chunks are sent untruncated, whole + 17 are refused, and the
  first-gap orphan stays ignored.
- The afterEach hook checks that no log line contains a synthetic value or a
  pairing secret.

Against the pre-change `capture.js`, 29 of the 35 cases fail. The 6 that pass
cover behavior that was already correct.

### Fixture migrations

Only read-list expectations, with no assertion dropped:

- `cookie-flow-chatgpt-web-2034` and `cookie-flow-chatgpt-web-codex-2034`: the
  positive whole + 2 chunks case keeps the same 3 cookies, account, permissions
  and stored-credential assertions. Its read list grows to the validated
  `.0`…`.16`.
- `provider-cookie-capture-extension`: the "never exceeds the ceiling" jar (every
  name present, so whole + `.0`…`.16`) now proves refusal before any POST. The
  ceiling assertion over every sent body is kept.
- `complete-cookie-chunks-har-integrity-2034`: two `reads` lines only. The
  whole-only and the 2-chunk-plus-stale-whole cases change from the old
  first-gap list to `.0`…`.16`. A whole + `.0` + `.2` refusal is impossible
  while still asserting a stop at the first gap, because that gap is where the
  later chunk must be looked for. Every other prior integrity case is
  unchanged and passes.

### Runs

All commands ran under `env -i` with a private `/var/tmp` HOME, DATA_DIR,
TMPDIR, cache and pnpm store. Each run had a 300 s ceiling and `--maxWorkers=2`.

- New file: 35/35 pass.
- The 41 unit files that import `capture.js` (the new file plus lmarena,
  perplexity, HAR integrity, HAR expiry and the others), run in two batches:
  1644 of 1645 tests pass. The one failure,
  `cookie-flow-promptql-2034` "bounds token-exchange bodies", happened under
  parallel load. It passed in 2 of 2 isolated runs with this change, and in
  1 isolated run with the original `capture.js`. That provider has no chunk family.
- `eslint src`, the anti-slop gate and eslint on the changed files: all clean.

### Rerun after the PromptQL clock fix

The change was recovered without edits as `9d23231c1d9`, a cherry-pick of
`c3028954b62` onto `bbe9b860887`. That head already contains the
`fix-promptql-keepalive-test-clock` change (`26308974961`). The only conflict
was in the neighbouring README table row: this head adds Z.ai Web `token` to
the localStorage row. The resolution keeps this change's cookie row and the
head's localStorage row. Every file delta is identical to `c3028954b62`.

The suites ran under `env -i` with a private `/var/tmp` HOME, DATA_DIR, TMPDIR
and cache. Dependencies were installed with a frozen install into a private
`--store-dir`, and the `better-sqlite3` binding listed in `allowBuilds` was
built in this checkout. Every command had a 300 s ceiling and used
`--maxWorkers=2`.

- The same 41 capture-importing files, in two fixed batches of 21 and 20
  files: 846/846 and 892/892 pass, 1738/1738 in total. The total is higher
  than the earlier 1645 because this head adds cases to suites such as
  PromptQL. `cookie-flow-promptql-2034` passes all 175 of its cases, including
  "bounds token-exchange bodies". The new file passes 35/35, the HAR integrity
  file 30/30, the HAR expiry file 20/20 and Arena 30/30.
- One more file imports `capture.js` at this head,
  `register-cookie-repairs-02-2034`. Run on its own, it passes 44/44.
- `eslint src` reports 0 errors. Its 348 warnings are all in `src`, which this
  change does not touch. The anti-slop gate reports 0 diagnostics, and eslint
  on the changed files is clean.

These results come from offline verification only. Nothing was checked against
a live provider site.
