# Headroom restart route policy correction

Trigger: integration batch at `1057226fbc678205bba340af600c285cb7ff4e5a`
failed with exit 1 in `unit/review-r-origin-helpers.test.js:65`.
Source witness: `.orq/units/integration/head-1057226fbc67.log` in the parent
orchestration checkout. The restart route introduced by port 5423 appeared in
the default-session inventory because its route-policy entry was missing.

The correction adds only `/api/headroom/restart` to the existing `local-only`
process/host-secret prefix list beside start and stop. This is the actual class
used by start/stop; the separate `always-protected` JWT/CLI list is unchanged.
The existing guard still requires CLI credentials or a loopback peer with the
normal dashboard login policy, plus same Origin for browser mutations. An API
key does not replace that local-only authorization. Matching, decoding,
methods, fail-closed handling, and all other policy entries remain unchanged.

## Focused evidence

Base source SHA: `780d917b083f125f9b2486e1adfdd9aa83b7325c`.
Both runs used a fresh private directory from `mktemp -d /var/tmp/dd-orq.XXXXXX`
with `home`, `data`, `tmp`, and `cache` children. The child environment was
cleared with `env -i`, passing only PATH, LANG=C.UTF-8, LC_ALL=C.UTF-8, TZ=UTC,
CI=1, HOME, DATA_DIR, TMPDIR, and XDG_CACHE_HOME. No provider credentials were
passed. Dependencies were linked from the prepared parent checkout.

Exact test command, from `tests/`:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/headroom-restart-route-policy.test.js unit/review-r-origin-helpers.test.js --maxWorkers=2
```

- Initial setup attempt: exit 1, missing `tests/node_modules/vitest/vitest.mjs`;
  no tests collected. Prepared dependency links before retrying the same command.
- Before correction: exit 1, two files failed, 13 assertions failed and six
  passed. The strict inventory reported the extra `/api/headroom/restart` at
  line 65; new classification fixtures expected `local-only` but got `session`.
  Logs retained at `/var/tmp/headroom-policy-before.log`.
- After correction: exit 0, two files passed, all 19 tests passed. Logs retained
  at `/var/tmp/headroom-policy-after.log`.

The new fixtures call the real policy and dashboard proxy using the established
mocked guard harness. They compare start, stop, and restart across seven HTTP
methods and login-disabled, login-enabled, unauthenticated, API-key, JWT, CLI,
and Origin cases. No lifecycle handler, process operation, service, network,
or port 11434 is invoked. The strict inventory test is unchanged.

## Gate follow-up

The selected-tests gate rejected commit
`5f2a61cb5e5550e6c61b7a45cd6367ab50542318` with exit 1 in the frozen
route-policy oracle. A narrow reproduction used the same private environment
and command above with only `unit/review-x-route-policy.test.js` selected.
It exited 1 with 11 failed and eight passed assertions. The exact differences
were restart, its trailing slash, its child, and its malformed-encoding child.
Raw evidence is retained at `/var/tmp/headroom-oracle-before.log`.

The follow-up records those four literal intentional differences in
`review-x-route-policy.test.js`, matching the existing provider-models delta
pattern. The frozen pre-table lists remain unchanged. Classification and
local-only membership must match the exact delta; public, management, other
classes, and traits retain their prior assertions. The malformed child was
previously classified management by the fail-closed decoder and now matches
the earlier local-only prefix, just like start/stop.

Final focused command, from `tests/`, uses the same private environment:

```sh
timeout 295 node node_modules/vitest/vitest.mjs run unit/headroom-restart-route-policy.test.js unit/review-r-origin-helpers.test.js unit/review-x-route-policy.test.js --maxWorkers=2
```

Final focused result: exit 0, three files and all 38 tests passed. Raw evidence
is retained at `/var/tmp/headroom-oracle-after.log`.

Remaining review: independent review of this narrow correction and its exact
oracle delta belongs to the parent. This evidence is not approval of all
port 5423 changes or the project. No broad suite, build, browser, account,
host-setting, push, PR, or merge operation was performed.
