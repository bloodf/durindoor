# Visibility Chromium launch investigation

Candidate source: `5f92da744186aff65ccd05bda51aa2f3cda7552a`. The earlier report-only continuation is `2f1dd50a416a287c9628ed6da3ac1bba2ffd627b`; it records a failed checks stage whose retained tail omits the Chromium launch error. This investigation started at `4b15bd8ebf366269e51ffb420bf30428da05c48e`.

The candidate browser failure did not reproduce. On this host `/etc/fonts/fonts.conf` exists, so `fontEnvironment` in `tests/utils/chromiumLaunch.mjs` returns an empty object. Its font configuration fallback would not change this launch environment. The fixture's executable resolution differs from the helper's, but the successful run provides no evidence that either difference caused the original failure. No fixture or helper change is justified by this result. Obtain the original complete checks log and its environment to identify the failed launch before selecting a correction.

The first attempt from this checkout could not start Vitest because `tests/node_modules/vitest/vitest.mjs` is absent. Node exited 1 with `Error: Cannot find module '/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-nov28-visibi-6e23af10639da354/tests/node_modules/vitest/vitest.mjs'` and `code: 'MODULE_NOT_FOUND'`. The shell subsequently rejected assignment to its read-only `status` variable. No Chromium launch was reached.

For the actual candidate run, `git archive 5f92da744186aff65ccd05bda51aa2f3cda7552a` was extracted to `/tmp/visibility-proof-candidate.Tp05nC/source`. Its root and tests `node_modules` were symlinked to existing installations in `/home/cortexos/.local/share/t3-cortexos/worktrees/durindoor-sync/orq-tp5znk-resume-stage-3803b9e081a9b9ce`. No packages or system libraries were installed. Commands ran from the archived `source/tests` directory, using an empty inherited environment, private HOME, DATA_DIR, TMPDIR and XDG cache, and a 300-second ceiling:

```sh
run_dir=/tmp/visibility-proof-candidate.Tp05nC
timeout 300s env -i PATH="$PATH" HOME="$run_dir/home" DATA_DIR="$run_dir/data" TMPDIR="$run_dir/tmp" XDG_CACHE_HOME="$run_dir/cache" CI=1 node node_modules/vitest/vitest.mjs run unit/visibility-dashboard-production-controls.test.js --maxWorkers=2 > "$run_dir/vitest.log" 2>&1
```

Exit 0: one file, 27 tests passed, including all seven Chromium tests. There was no launch error to capture. Full output is in `/tmp/visibility-proof-candidate.Tp05nC/vitest.log` while that temporary directory exists.

The sibling and readiness controls used separate private directories:

```sh
run_dir=/tmp/visibility-proof-candidate.Tp05nC
timeout 300s env -i PATH="$PATH" HOME="$run_dir/control-home" DATA_DIR="$run_dir/control-data" TMPDIR="$run_dir/control-tmp" XDG_CACHE_HOME="$run_dir/control-cache" CI=1 node node_modules/vitest/vitest.mjs run unit/provider-detail-sibling-key-isolation.test.js unit/provider-readiness-switch.test.js --maxWorkers=2 > "$run_dir/controls.log" 2>&1
```

Exit 0: two files, 17 tests passed. The readiness test logs its expected simulated offline connection error. Full output is in `/tmp/visibility-proof-candidate.Tp05nC/controls.log` while that directory exists. These focused results do not establish PR readiness or explain the earlier gate failure.
