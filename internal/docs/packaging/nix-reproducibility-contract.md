# Nix packaging: reproducibility contract (#1147)

Research recorded 2026-12-04 for [#1147](https://github.com/bloodf/durindoor/issues/1147) (P3), amended the same day with ORQ ask2 advice. Sections 1 to 7 are the source review and design. Section 8 records the package that followed (`flake.nix`, `nix/`) and its verification state. The npm package `durindoor` and the Docker image remain the supported installation paths.

Defaults marked as recommended come from that advice. They are recommendations only, not binding owner policy.

Baseline: `10cb93aae0e0229ba6927e530d4b470e731f1f8e` (tree `d396c8cde54f66db67cb0cc71fc275863b7f38be`), reviewed in a checkout whose only later change is an unrelated internal design document. Lock digests (SHA-256 of the file, not Nix hashes):

- `pnpm-lock.yaml`: `6abb56ca665e379d8902783db3f50d5c8ba27ced950ffe3d20d85e21e716dfaa`
- `cli/pnpm-lock.yaml`: `d1fd808f114a3f7893bdbcdee346d3be0c02abfde76227603a474640a4eae7d3`

Decision at review time: **do not add a flake yet.** No Nix capability existed where this review ran, and several behaviors below needed a code change first. Those three product changes have since landed (section 8).

## 1. Upstream state

| Item | State observed 2026-12-04 |
| --- | --- |
| [9router PR #1405](https://github.com/decolua/9router/pull/1405), Nix flake source build | **Open, unmerged**, `mergeable: false` (`dirty`), no reviews, last updated 2026-09-24 |
| PR head | `acd6d204a52604dd1aba8b2ddfa599f240d4dcc7` (`levonk/9router:feat-nix-package-manager-install`), matches the branch ref |
| PR base | `39e36d3d0c849e0e01dfeacddf111edf892448fc` (`decolua/9router:master`), also the head commit's only parent |
| [9router issue #4631](https://github.com/decolua/9router/issues/4631), request for an official Nix package | **Open**, opened 2026-10-06, no comments |
| `decolua/9router:master` | `5ae63d22847e07042e235b40e1d926b65e509013` (`# v0.5.123`, 2026-11-23); has no `flake.nix` |
| `ikhsannf/9router:feat/nix-package-output`, prototype the PR credits | `4a2c688be1b616daa0620c50de5164dba982e62d`; observed head only, source not reviewed |

Frozen scope versus current proposal: `5ae63d22…` is also the last `master` commit dated on or before the 2026-11-27 cut (derived by commit date, not an owner-recorded pin). The frozen source therefore ships **no** Nix packaging. PR #1405 is a proposal, not shipped behavior, and its head has not moved since before the cut, so there is no later revision to reconcile. Under the ticket's delivery contract it is not a port source.

License: the 9router repository and the PR head repository report MIT; DurinDoor's `LICENSE` is MIT with "Copyright (c) 2024-2026 decolua and contributors". Copying code would still require keeping the notice and crediting authors. Nothing was copied.

### 1.1 What PR #1405 changes (head `acd6d204`)

Thirteen files: `flake.nix`, `flake.lock`, `package.nix`, `default.nix`, `devbox.json`, `devbox.lock`, `nix/modules/hm-module.nix`, `nix/modules/nixos/default.nix`, `.github/workflows/nix.yml`, `package-lock.json`, `cli/package-lock.json`, `.gitignore`, `README.md`.

The author reports a source build and a headless smoke on x86_64-darwin and a workflow run under `act`. Those are upstream claims that were not repeated. The PR cannot be applied to DurinDoor:

| PR choice | DurinDoor at baseline |
| --- | --- |
| `fetchNpmDeps`, committed npm lockfiles, `npm ci` | pnpm 12.18.0 with two pnpm lockfiles and workspace overrides that npm does not read |
| `nodejs_22` | `engines.node` is `>=24.22.2 <25` |
| Patches out a `next/font/google` build-time fetch | `src/app/layout.js` already uses `next/font/local` with files under `public/fonts` |
| `--ignore-scripts` for everything | `pnpm-workspace.yaml` allows scripts that provision native code |
| Hand-listed `installPhase` copy | `scripts/packaging-manifest.json` and `cli/scripts/build-cli.js` own the runtime layout |
| NixOS unit sets `WorkingDirectory` to the data directory | `getAppVersion` and the PostgreSQL worker lookup read `process.cwd()`; do not reuse without a runtime check |
| Smoke check tests that files exist | Insufficient; see section 5 |

An earlier DurinDoor draft (#1809) survives on branch `preserve-review/20261109-f0e08e79ff8b-a1b02e402f76` at `e6da200160deb3118c35432afdafa6f8490ed523`. The owner records on #1147 that it was never built, uses npm and `nodejs_26`, and carries a fake hash. Use it for structure only.

### 1.2 Dependencies of this ticket

[#1143](https://github.com/bloodf/durindoor/issues/1143) (Node support) is closed: Node 24 chosen, runtime evidence for Linux x64 only. [#1144](https://github.com/bloodf/durindoor/issues/1144) (installed-artifact closure) is closed with the standalone and packed-CLI smoke. Neither covers Nix, macOS runtime, or Linux ARM64 for the current Node 24 tree.

## 2. Toolchain: pinned, observed and available

| Tool | Repository contract | Observed on the review host | nixpkgs `nixos-unstable` at `c555305170f8bdcc9d420912c04cdf3d6d61d08c` |
| --- | --- | --- | --- |
| Node | `.nvmrc`, Dockerfile, workflows: **24.22.2**; manifests accept `>=24.22.2 <25`; no `.node-version` | 24.22.3 | `nodejs_24` = 24.22.3 |
| pnpm | `packageManager`: **12.18.0** | 12.18.0 | `pnpm_12` = 12.9.0 |
| Nix | none | not installed (`command -v nix` exit 1, no `/nix`); Ubuntu 26.04.1 x86_64 | not applicable |

24.22.3 satisfies `engines` but is **not** a repository pin: outside lockfiles, only dated port and gate records name it. The host and the observed channel having it does not change the contract.

## 3. Input, lock and hash design

Nothing in this section has been evaluated. A hash is recorded only after the build that produces it; never commit `fakeHash`, `fakeSha256`, a placeholder, or a hash copied from PR #1405.

### 3.1 Immutable inputs

| Input | Pin |
| --- | --- |
| nixpkgs | One full revision in `flake.lock` with its `narHash`. No channel or branch name as the effective pin |
| DurinDoor source | The flake's own revision, filtered to tracked build inputs. Never `node_modules`, `.next*`, `cli/app`, `.env*` or a data directory. Fix the source directory name, because workspace tracing nests output under it |
| Node | Exactly the `.nvmrc` value, asserted in the expression. Recommended: keep the existing 24.22.2 repository pin, taken from a pinned nixpkgs revision that has it (`c9ac69f57bc72a09b492f89870c3f17fd778c026` does by source read; it was not checked for binary-cache coverage or security status), or from an override of `nodejs_24`. Packaging does not move the repository pin |
| pnpm | Exactly 12.18.0. Recommended: the `@pnpm/exe.linux-<arch>@12.18.0` executable archive from the registry, verified by the integrity already tracked in `pnpm-lock.yaml`, then patched for the Nix loader. Loader compatibility is unverified. A source build of pnpm is not required by this design |
| npm dependencies | `fetchPnpmDeps` with explicit `fetcherVersion` (5 is supported at the revision above), one fixed-output derivation for the root and one for `cli/` |
| Native downloads | One `fetchurl` per platform and file, from a versioned release URL, never `latest` |

pnpm integrities already tracked, usable as real input hashes:

- linux-x64 (glibc): `sha512-OJ+X2wcraldCwj75pCIerWARQSRpdfj0eBTs/2ODyhfeW46ylOnjTIE/GKra6Mn6E72/gBmXS8igrUioa+F9fQ==`
- linux-arm64 (glibc): `sha512-2dpyVBCHT+FfpuQh9i+7MXAqNWYLCvD5vYr5p6Eimxoga8USLnjbUgyj72AOrO0hjc5ri3TEFP3jiyBHjkSZpQ==`

### 3.2 Hashes per platform

First target: `x86_64-linux` glibc. `aarch64-linux` follows only after its own native build and runtime check. Darwin and musl are out of scope until requested; PR #1405's four-system list is not evidence for this tree.

The nixpkgs fetcher installs with `--force`, which is intended to fetch every platform's optional packages, so the two dependency hashes may be shared across systems. Treat that as unproven until two systems produce the same hash. Record separately per system: pnpm binary, any native library, and the output's `narHash`.

### 3.3 Network and install-script policy

Only fixed-output derivations may use the network. Build derivations run in the sandbox with no network and install with `--offline --frozen-lockfile --ignore-scripts`, then run only the following, each as an explicit step:

| Package | Locked | Upstream install step | Nix handling |
| --- | --- | --- | --- |
| `better-sqlite3` | 12.11.1 | `prebuild-install \|\| node-gyp rebuild` | `node-gyp rebuild` from the locked source against the pinned Node headers; no prebuild download |
| `koffi` | 2.16.3 | `cnoke --prebuild` | Tarball carries `linux_x64` and `linux_arm64` (glibc and musl) `koffi.node` files; keep the target one, patch if needed, prove it loads. Provenance is "prebuilt binary", not source build |
| `esbuild` | 0.28.2 (root), 0.25.12 (`cli/`) | selects platform binary | Use the locked platform package; confirm both versions execute |
| `tls-client-node` | 0.2.0 | downloads **latest** release from GitHub | `TLS_CLIENT_SKIP_DOWNLOAD=1`; see 4.3 |
| `unrs-resolver` | 1.12.2 | native resolver | Lint only; not needed in the package build |
| `puppeteer` | 25.18.1 | disabled (`allowBuilds: false`, `.puppeteerrc.cjs`) | Stays disabled |

Other prebuilt binaries enter through optional packages and must be listed in the provenance record: `@next/swc-*`, `@tailwindcss/oxide-*`, `lightningcss-*`, `@wreq-js/binding-*`, `@esbuild/*`. The list is a starting point; derive the real one from the built closure.

### 3.4 Build environment

- `HOME`, `TMPDIR`, `DATA_DIR` inside the sandbox; `NEXT_TELEMETRY_DISABLED=1`; no provider, publisher or database variables. `scripts/build-environment.mjs` already redirects state to a temporary root.
- `DURINDOOR_BASE_PATH` is compiled in. Ship the empty default; a different value is a different package.
- `NEXT_PUBLIC_BASE_URL` and `NEXT_PUBLIC_CLOUD_URL` leave unset and record that.
- `TZ=UTC`, `LANG=C.UTF-8`, `SOURCE_DATE_EPOCH` from the source revision. Setting the epoch does not by itself make Next.js output stable.
- Next worker count follows available CPUs (`experimental.cpus`). Fix it through the build sandbox and test whether it affects output.
- `build-cli.js` may rewrite the root `package.json` version to the CLI version. Require them to match in the source instead of relying on the rewrite.

### 3.5 Known obstacles to bit-for-bit reproducibility

Read from source, not measured:

- No `generateBuildId` is configured, so Next 16.4.5 uses a random ID.
- Next 16.4.5 generates a server-actions encryption key and preview-mode keys per build when none are cached. These are written into the output. In a Nix store they are world-readable, as they are in any distributed prebuilt artifact.
- `build-app.mjs` uses a randomly named temporary directory; check outputs for that path.
- Concurrent copies and symlink creation should not change NAR content, but this needs the comparison in 5.2.

A deterministic build ID (derived from the source revision) is a small product change. The random keys have no setting verified here. Until two builds compare equal, describe the package as **pinned-input source build**, not "reproducible".

### 3.6 Provenance and license

Record for each output: source revision, `flake.lock`, both lock digests, dependency hashes, every prebuilt binary with URL, version, hash and license, and the derivation path.

Keep these three license facts separate in that record:

- DurinDoor is MIT.
- `tls-client-node` is **Apache-2.0 with the Commons Clause**, which restricts selling. nixpkgs would not treat that as a free license, so `meta.license` cannot claim plain MIT for the closure.
- The underlying `bogdanfinn/tls-client` library repository reports BSD-3-Clause. This does not replace the terms of the `tls-client-node` wrapper.

A full closure license inventory was not done. This record is provenance, not legal clearance.

## 4. Source-build and runtime closure

### 4.1 Build order

1. Root offline install, native steps from 3.3, then `cli/` offline install.
2. `node scripts/build-cli.js` from `cli/`. It runs `build-app.mjs` with `NEXT_DIST_DIR=.next-cli-build` and workspace tracing, then stages `cli/app`.
3. Install `cli.js`, `src`, `hooks`, `app`, `package.json`, `README.md`, `LICENSE` (the `files` list) **plus** the CLI production dependencies, including optional `wreq-js`, in a parent directory that `app/` resolves through.

`build-cli.js` deletes `better-sqlite3` and `wreq-js` from `cli/app` on purpose, because npm installs get them elsewhere. A Nix package must supply them deliberately.

### 4.2 Required contents

| Area | Owner in source | Package requirement |
| --- | --- | --- |
| Server and sidecars | `packaging-manifest.json`, `standaloneSidecars.js` | Consume the manifest; no second hand-written list. `custom-server.js` is the only supported entry |
| Static and public | `build-app.mjs`, `build-cli.js` steps 4 to 6 | `.next-cli-build/static`, `public/` including fonts, vendor chunks |
| `open-sse`, MITM | manifest, `buildMitm.js` | Copied sources plus bundled `src/mitm/server.js`. The MITM entry check requires a regular, non-symlink file inside the installed module directory, so symlink-farm layouts fail |
| Updater files | `build-cli.js` step 7b | Present for imports; self-update disabled (4.4) |
| SQLite migrations | `src/lib/db/migrations/` | Verify a fresh database migrates from the packaged build |
| PostgreSQL | `pgSyncWorker.cjs`, `migrations/postgres/` | Worker file present and found with the app directory as working directory |
| SQLite drivers | `src/lib/db/driver.js` | Order is `better-sqlite3`, `node:sqlite`, `sql.js`. Ship the Nix-built native module **and** `sql-wasm.js`/`.wasm`. A silent fallback must fail the package check |
| Runtime packages | `materializeStandaloneDependencies` | Required `dependencies`, non-optional `peerDependencies`, and non-build-time `optionalDependencies` (`better-sqlite3`, `wreq-js`), with non-runtime/build-time files pruned and `next` materialized from `.nft.json` traces (full fallback when empty); no link may escape the output |

Runtime-only exclusion and pruning contract (`scripts/build-app.mjs`, `cli/scripts/build-cli.js`, `next.config.mjs`):
- `scripts/build-app.mjs` excludes build-time optional packages (`@next/swc-*`, `sharp`, `@img/*`, `detect-libc`, `@babel/core`) and optional `peerDependencies` (`peerDependenciesMeta[name].optional === true`), filters client-only UI packages (`@dnd-kit/*`, `@monaco-editor/react`, `monaco-editor`, `@simplewebauthn/browser`, `@xyflow/react`, `material-symbols`, `marked`, `prop-types`, `react-is`, `recharts`, `zustand`, `express`, `selfsigned`) from the `runtimePackages` seed (while preserving `.nft.json` recovery if ever server-imported), materializes `next` at file granularity from `.nft.json` traces (falling back to full package copy when no files are traced), and prunes source maps, TypeScript declarations, markdown docs (preserving `LICENSE*`, `NOTICE*`, and `package.json`), unused `sql.js/dist/*` variants (keeping `sql-wasm.js` and `sql-wasm.wasm`), `tls-client-node/bin/`, `react-dom/cjs/*.{development,profiling}.js`, `gpt-tokenizer/{dist,src}/`, `pxpipe-proxy/dist/node.js`, and non-target `koffi` source/vendor/doc/prebuilt trees.
- `better-sqlite3` and `wreq-js` stay in `.next/standalone` (for Docker), while `cli/scripts/build-cli.js` excludes `better-sqlite3`, `wreq-js`, `@wreq-js`, `@next/swc-*`, `sharp`, `@img`, `detect-libc`, and optional `peerDependencies` during `copyRuntimeModules` before scanning or hoisting transitive dependencies. `next.config.mjs` reinforces this with `outputFileTracingExcludes` for dev/build tools, `.map`, and `.d.ts`.

### 4.3 Optional and native runtimes

| Runtime | Behavior at baseline | Contract |
| --- | --- | --- |
| `wreq-js` | Optional; falls back to native fetch | Include the locked platform binding and test that it loads |
| `tls-client-node` library | `buildNativeTlsClientOptions` sets only `runtimeMode` and `downloadDir`; without a file in `DATA_DIR/tls-client/bin` it downloads the **latest** GitHub release at first use | **Unpinned executable code at runtime.** Needs a code change that passes `nativeLibraryPath` (the library supports the option) from a pinned store file. Until then, declare the download or mark these providers unsupported |
| Playwright / Chromium | No download at install; auto-install only with `DURINDOOR_BROWSER_AUTO_INSTALL=1` | Default package has no browser. A browser variant needs Chromium matching `playwright-core` 1.63.0. `CHATGPT_WEB_CHROME_PATH` covers only that path; other executors launch Playwright's own browser. Keep auto-install off. Headed use needs a display |
| `systray2` 2.1.4 | Not in any lockfile; `npm install` into `DATA_DIR/runtime` in tray mode on macOS and Linux | Unsupported: no tray in the first package |
| `cloudflared` | Downloads pinned 2026.11.1 with a SHA-256 check into the data directory | Runtime download of a prebuilt binary; document it. Whether it runs on NixOS is unverified |
| Tailscale | Dashboard can run system installers with sudo | Unsupported; NixOS manages it declaratively |
| Headroom, `npx` MCP servers | Create Python environments or fetch packages at use | Host prerequisites, outside the package closure |
| `ffmpeg`, Xvfb | Docker image installs them | Declare as wrapper inputs or document features that need them |
| MITM mode | Needs port 443, CA trust and hosts changes | Unsupported in the first package; NixOS trust and hosts are declarative |

### 4.4 Immutable store versus writable data

All code lives read-only in the store. All state goes to `DATA_DIR` (default `~/.9router`, shared with existing installs; never move, rewrite or delete it). MITM redirect state has its own global directory.

Paths that would write or install at runtime, and what the package must do:

- **CLI launch:** the normal path installs `better-sqlite3` with npm into `DATA_DIR/runtime` in the background and may check for updates. `--foreground` skips both. `ensureSqliteRuntime` still creates `DATA_DIR/runtime`. Place the Nix-built `better-sqlite3` where normal `node_modules` resolution finds it. If it is exposed only through `NODE_PATH`, a copy left in `DATA_DIR/runtime` by an npm install comes first and may have a different ABI.
- **Dashboard update:** `POST /api/version/update` stops the app and runs `npm i -g`. No setting that disables it was found. A package needs a product guard (a proposed install-method flag) before it can be offered, because `--skip-update` covers only the CLI check.
- **Kiro MITM debug log** is development-only and fails silently; no production change is needed for it.
- **Next cache:** image disk cache is already disabled. Check for other writes under `.next-cli-build` with a read-only install.
- **Data directory fallback:** an unwritable configured `DATA_DIR` falls back to the default directory. A service wrapper must create it with correct ownership and fail on mismatch.

Secrets never enter a derivation, wrapper or store path. Pass them from a runtime environment file.

### 4.5 Entry points

- `durindoor-server`: `node custom-server.js` from the app directory, loopback by default, explicit `DATA_DIR` and `PORT`.
- `durindoor`: the CLI launcher. Document `--foreground` for managed use. `admin` subcommands must keep their argument order, so do not inject flags blindly.

NixOS and home-manager modules, overlays and `devShells` are not part of the first package.

## 5. Future validation contract

Nothing below has run. `node scripts/check-docs.mjs` checks documentation links only and is **not** Nix qualification.

Runs use a disposable builder and synthetic data: no real `HOME` or `~/.9router`, no credentials, providers or tenants, loopback only.

### 5.1 Build

- `nix flake check` and `nix build` from a clean store path set with `sandbox = true` and no sandbox fallback.
- Dependency fixed-output derivations realized once; the application derivation then builds with networking and substituters for its own output disabled.
- Changing either lockfile without updating its hash must fail.

### 5.2 Reproducibility

- `nix build --rebuild` on the same machine, then a second independent builder with the same inputs.
- Compare NAR hashes; on mismatch keep a recursive diff and classify each difference. Do not relabel a mismatch as reproducible.
- Search the output for build paths, temporary directory names, hostnames and timestamps.

### 5.3 Isolated runtime

- Output mounted read-only; private `DATA_DIR`; outbound network denied.
- Reuse `scripts/smoke-installed-artifact.mjs` (health, auth rejection, static assets, empty provider list) against the installed `custom-server.js`.
- Assert the logged driver is `better-sqlite3`; separately prove the `node:sqlite` and `sql.js` fallbacks and fresh migrations.
- Load `koffi`, `wreq-js` and any pinned TLS library without making requests.
- Load the bundled MITM file without starting interception.
- Run `durindoor --version` and `--help`, then a `--foreground` start; assert no npm process and no writes outside `DATA_DIR`.
- PostgreSQL, browsers and live providers stay unclaimed unless separately qualified.

### 5.4 Updates

A release bump changes the source revision, then lockfiles, then dependency hashes, then rebuilds and reruns 5.1 to 5.3. Toolchain bumps (`.nvmrc`, `packageManager`, nixpkgs revision) are explicit reviewed changes. nixpkgs security updates need a revision bump on their own cadence. Users update through their Nix tooling; the default npm path and its updater stay unchanged.

## 6. Required capability and successor

### 6.1 Verification placement needed from the coordinator

- A disposable `x86_64-linux` host or VM with Nix installed by its owner, flakes enabled, a writable `/nix` store served by the Nix daemon, and a working build sandbox (`sandbox = true`, user namespaces or daemon build users).
- Network for fixed-output fetches and the binary cache only.
- Disk, memory and build time: not measured.
- The 300-second per-command ceiling in `AGENTS.md` is binding for Nix work too. No coordinator discretion or unilateral timeout extension applies. Legitimate build stages (separate derivations with their own outputs) and verified cache inputs (pinned hashes or signed substitutes) may let each command fit. Backgrounding or restarting one command to gain time is not a stage. If a required step cannot fit, including a Node source build or the Next.js build, report the capability as blocked.
- Later, an `aarch64-linux` builder for the second target.

### 6.2 Proposed CODE successor (reservation only)

Bounded scope: `x86_64-linux`, server and CLI package, no tray, browser, MITM or modules.

Resolved recommended defaults (ORQ ask2 advice; recommendations only, not binding owner policy):

| Topic | Default |
| --- | --- |
| Node | Keep the 24.22.2 repository pin through a pinned nixpkgs revision or override. No unrelated pin bump |
| pnpm | The 12.18.0 executable archive with its tracked integrity (3.1). Loader compatibility is unverified; if it cannot be made to load, report that as blocked. No source-toolchain approval is a prerequisite |
| Licenses | Record the MIT, Apache-2.0 with Commons Clause and underlying BSD-3-Clause facts separately (3.6). No plain-MIT claim for the closure and no claim of legal clearance. This report asks for no new owner license, security or terms approval |

Prerequisites, in order:

1. Verification host from 6.1 assigned.
2. Each required command shown to fit the 300-second ceiling on that host; otherwise the unit is blocked.
3. Product changes reserved as their own unit with focused tests and docs: disable self-update for managed installs; pinned TLS library path; deterministic build ID.

Proposed paths for the packaging unit:

- `flake.nix`, `flake.lock` (new; `flake.lock` generated by Nix, never written by hand)
- `nix/package.nix`, `nix/pnpm.nix` (new)
- `nix/README.md` (new, maintainer notes and provenance)
- `internal/docs/packaging/nix-reproducibility-contract.md` (update with measured results)

Proposed paths for the prerequisite unit, to be confirmed by its own review: `src/app/api/version/update/route.js`, `open-sse/services/tlsClientDownloadDir.js`, `next.config.mjs`, their tests and the affected `docs/` page.

This report is source-only. It claims no working Nix build, runtime or reproducibility, and the npm path is unchanged.

Public installation documentation under `docs/` is added only after a build and runtime check pass. Nothing in the successor changes `package.json` publishing, `cli/` packaging behavior or the default npm path.

## 7. Open questions

- Does Next.js 16.4.5 output compare equal after fixing the build ID? Unknown.
- Do the prebuilt `.node` files load under the Nix loader without patching? Unknown.
- Are the pnpm dependency hashes identical across systems? Unknown.
- Does any module read or write relative to the install tree at runtime beyond those listed? This was a targeted review, not a whole-repository audit.
- Is there an owner for ongoing nixpkgs updates and a binary cache? Not decided.

## 8. Package implementation

Files: `flake.nix`, `nix/toolchain.nix`, `nix/deps.nix`, `nix/node-modules.nix`, `nix/package.nix`, `nix/runtime-check.nix`, `nix/pnpm-offline.sh`, `nix/pnpm-deps-hashes.json`. Build stages, each its own derivation for the 300-second ceiling: `node-modules` (offline install, prebuilt ELF files patched), `better-sqlite3` (node-gyp build), `durindoor-app-compile`, `durindoor-app-materialize` and `durindoor-app` (`build-cli.js --stage=compile|materialize|package`, section 8.5), `durindoor` (install layout, production dependencies, wrappers) and `checks.x86_64-linux.runtime`. A first offline `node-modules` build that also compiled `better-sqlite3` and ran the generic fixup exceeded 300 seconds (8.2), which is why those steps are split. Maintainer notes: [nix/README.md](../../../nix/README.md).

It consumes the three prerequisite runtime contracts:

| Contract | Source | Package use |
| --- | --- | --- |
| Managed installs refuse the npm updater | `src/app/api/version/update/route.js` | Both wrappers set `DURINDOOR_INSTALL_METHOD=nix` |
| Pinned TLS library | `open-sse/services/tlsClientDownloadDir.js` | Both wrappers set `DURINDOOR_TLS_NATIVE_LIBRARY_PATH` to the tls-client 1.18.1 store file |
| Opt-in build ID | `next.config.mjs` | `DURINDOOR_BUILD_ID` is `src-` plus the store hash of the filtered source tree |

Choices that differ from section 3.1:

- Node is the official 24.22.2 linux-x64 binary (hash from `SHASUMS256.txt`), patched with `autoPatchelfHook`, instead of a nixpkgs revision that packages 24.22.2. This keeps one nixpkgs pin and avoids an uncached Node source build. Provenance is "prebuilt binary".
- pnpm 12.18.0 is the `@pnpm/exe.linux-x64` executable, as recommended. pnpm 12 is a native executable; the npm `pnpm` package only selects one of these.
- The licence of `tls-client-node` is declared non-free in `meta.license`, so evaluation needs an explicit unfree opt-in. The flake does not accept it for the user.

Verification state: **inputs fetched with Nix (pnpm dependency hashes refreshed under native sandboxed Nix 2.26.3 in 8.6); `tlsClientLibrary`, `node-modules` and `better-sqlite3` built against the current lockfiles under the sandbox (8.7); the compile stage timed out at the 300-second ceiling in two attempts (2 CPUs in 8.7, 4 CPUs in 8.8). A later single attempt with a 900-second builder budget then completed `durindoor-app-compile` (8.9), so the compile stage is proven. The materialize stage then completed in one further 900-second attempt (8.10). The package stage, `durindoor` and the runtime check each passed once at a 270-second builder budget for source `d9ef74d` only (8.11). Runtime closure contents, PostgreSQL, the current HEAD and full #1147 acceptance remain unverified.** `flake.lock` (8.1) and the current pnpm dependency hashes (8.6) come from real Nix fetcher output. No earlier record (8.3, 8.5, 8.7 to 8.10) shows a passing package, `durindoor` or runtime-check build; 8.11 records one passing run of each for `d9ef74d` only. Treat any other source as unverified until its own record shows passing builds against its lockfiles.

### 8.1 Input acquisition record (2026-12-04)

Scope: lock and fixed-output inputs only. It does not cover an app build, the runtime closure, an offline build or another system.

| Item | Value |
| --- | --- |
| Source | `9e5569476833ada349c80564a4882b339cb41b27`, tree `91491b6c4eacef44330ae0b16164e1e4d72af433`, clean checkout, flake ref `git+file://` |
| Host | Disposable x86_64-linux verification copy on Cortex, private temp directory only |
| Image | `docker.io/nixos/nix@sha256:746280551ddc1c72177d1a597c05eacac86dfaa18d5d649bf86411278bcd5470`, `nix (Nix) 2.36.0` |
| Container | uid 1000, `--cap-drop ALL`, `no-new-privileges`, no published ports, no Docker socket or host credentials. Only the private work directory is mounted, with a copy of the image's `/nix` (made with `--network none`) at `/nix` |
| Nix config | `experimental-features = nix-command flakes`, `sandbox = false`, single-user non-root store |
| Network | Bridge mode during acquisition: fixed-output fetches and substitutes from `cache.nixos.org` |
| Ceiling | Every command ran under `timeout 300` |

Commands (`nix` subcommands through the runner):

| Step | Command | Exit | Time |
| --- | --- | --- | --- |
| lock | `nix flake lock` | 0 | 37 s |
| root, null hash | `nix build -L --no-link .#pnpm-deps-root` | 1 (expected hash mismatch) | 127 s |
| cli, null hash | `nix build -L --no-link .#pnpm-deps-cli` | 1 (expected hash mismatch) | 21 s |
| root, recorded | `nix build -L --no-link --print-out-paths .#pnpm-deps-root` | 0 | 7 s |
| cli, recorded | `nix build -L --no-link --print-out-paths .#pnpm-deps-cli` | 0 | 4 s |
| root, re-fetch | `nix build -L --no-link --rebuild --print-out-paths .#pnpm-deps-root` | 137 at a 6 GiB container memory cap, then 0 at 12 GiB | 68 s, 87 s |
| cli, re-fetch | `nix build -L --no-link --rebuild --print-out-paths .#pnpm-deps-cli` | 0 | 11 s |
| toolchain | `nix build -L --no-link --print-out-paths .#nodejs .#pnpm .#tlsClientLibrary` | 0 | 6 s |

One earlier attempt with a diverted store (`--store local?root=...`) failed with exit 1, because that host does not provide the kernel namespaces a diverted store needs. It was replaced by the mounted store copy above and produced no hash.

Results:

- `flake.lock`: nixpkgs `c555305170f8bdcc9d420912c04cdf3d6d61d08c`, `narHash` `sha256-P2MPChVGraSc3Lt8RCUpTwu07reSinLxqmVV/rzq2io=`, written by `nix flake lock`.
- `pnpm-deps-root`: `sha256-p0kYyDmSqit6jjH4gLkoQCQhSfxjD1VoiPJOPnoCqw0=` (the `got:` value of the mismatch), output `/nix/store/b4hn4m4hxvb95v3kapxx149xi20hxnl0-durindoor-root-pnpm-deps`. The `--rebuild` re-fetch returned the same output.
- `pnpm-deps-cli`: `sha256-tVkr08T5r4zBX7vu0RyLilZLk6Qg1l2OpEIcqCbgCX4=`, output `/nix/store/p446z834bbc68yy4cz4lr4g41abl629d-durindoor-cli-pnpm-deps`. The `--rebuild` re-fetch returned the same output.
- Toolchain: the upstream digests in `nix/toolchain.nix` matched. The outputs are `nodejs-official-bin-24.22.2` (`yx8l3h53…`), `pnpm-exe-12.18.0` (`6wwmml6b…`) and `tls-client-library-1.18.1` (`vjvgz05b…`). The Node and pnpm version install checks passed.
- No expression changed. Only `flake.lock` and the two values in `nix/pnpm-deps-hashes.json` are new.

Not verified here: sandboxed builds (the fixed-output hashes do not depend on the sandbox), evaluation or builds with `--network none`, `node-modules`, `durindoor`, the runtime check, closure contents, bit-for-bit reproducibility, peak memory of the root fetch, and any system other than `x86_64-linux`. Changing `package.json`, either lockfile, `pnpm-workspace.yaml` or `patches/` invalidates the matching hash, which must then be regenerated the same way.

### 8.2 Offline evaluation and first node-modules attempt (2026-12-04)

Scope: expressions as of `4ba2fc8a6d49663f337637d52d5ab133544522f1` (tree `d3b27a7f49b9d9aaed2c78b594e9aed38c3cef5c`), before the stage split. Same Cortex image, Nix 2.36.0, container posture and store copy as 8.1. Memory cap 12 GiB, 4 CPUs, `timeout 300` on every command. Network-none steps also passed `--option substitute false`.

| Step | Network | Exit | Time |
| --- | --- | --- | --- |
| `nix eval --raw .#node-modules.drvPath` | none | 0 | 3 s |
| `NIXPKGS_ALLOW_UNFREE=1 nix eval --impure --raw .#durindoor.drvPath`, and `checks.x86_64-linux.runtime.drvPath` | none | 0, 0 | 6 s, 6 s |
| `nix eval --raw .#durindoor.drvPath` without the opt-in | none | 1, expected: `Refusing to evaluate package 'durindoor-4.11.0' … because it has an unfree license` | 1 s |
| Build-time inputs of `node-modules` and `durindoor`, `^*` | bridge | 0; 19 paths substituted from `cache.nixos.org`, nothing built, no pnpm store refetched | 18 s |
| `nix build -L --no-link .#node-modules` | none, `--option fallback false` | **124** (timeout) | 312 s |

Evaluation needed no network. The flake ref of a shallow clone needs `?shallow=1`. In the timed-out build, `buildPhase` (offline install plus the `better-sqlite3` node-gyp build) took 3 min 20 s and the generic fixup 1 min 28 s. The install check had printed `node-modules native load OK: better-sqlite3, koffi`, and autoPatchelf reported `0 dependencies could not be satisfied`, but `timeout` stopped Nix before it registered the output, so no store path, size or reference set exists for that attempt. The stage split in section 8 is the response; it was not run here.

### 8.3 Split-stage offline builds at `4086e4149` (2026-12-04)

Scope: `4086e414974a0af9f294fae45bce524895f07a63` (tree `bfa4be4a42baaea748b0db89b959f36bc41e3d25`), BUILD_ID `src-lzxfywknrhp50zzp3iir79z2mh8mc5nc`. Same Cortex image, Nix 2.36.0, container posture and store copy as 8.1, 12 GiB, 4 CPUs, `timeout 300` per command. Offline steps used `--network none --option substitute false --option fallback false`.

| Step | Network | Exit | Time |
| --- | --- | --- | --- |
| Evaluate `.drvPath` of all five stages and `durindoor-app.passthru.buildId` | none | 0 | ≤ 9 s each |
| `durindoor` without the unfree opt-in | none | 1, expected refusal | 1 s |
| Missing build inputs (`procps` and its libraries only) | bridge | 0, substituted, nothing built, no pnpm store or toolchain refetched | 2 s |
| `nix build .#node-modules` | none | 0, `/nix/store/s7i86ra6kcvw8zxggrn1vdra0dbbln57-durindoor-node-modules-4.11.0`, 1.3 GiB, `native load OK: koffi` | 45 s |
| `nix build .#better-sqlite3` | none | 0, `/nix/store/vl8pc3fprpq5xx6j4fryzg3973lm0xgb-durindoor-better-sqlite3-4.11.0`, 49.3 MiB, `better-sqlite3 native load OK` | 122 s |
| `nix build .#durindoor-app` | none | **1**: `FATAL ERROR: Ineffective mark-compacts near heap limit … JavaScript heap out of memory` in `next build` at ~1.95 GB | 167 s |

`durindoor`, the runtime check and closure inspection were not run. The `durindoor-app` stage now sets `NODE_OPTIONS=--max-old-space-size=6144`. A throwaway copy with that change got past compilation (3.1 min), then failed collecting page data with `uv_os_get_passwd returned ENOENT`: `src/mitm/manager.js` calls `os.userInfo()` at import, and the verification container's uid 1000 had no `/etc/passwd` entry. A sandboxed Nix build and a normal installation both give the build user a passwd entry, so the verification container must provide one too; the package does not change for it.

### 8.4 Staged app consumer retired, pending fresh implementation (2026-12-04)

Commit `2be0d355f13a3c3507e052cf18541f393d33dec3` wired the opt-in `--stage` build contract (`cli/scripts/build-cli.js`, `cli/scripts/buildStageMarker.js`, `scripts/build-app.mjs`, [BUILD-STAGES.md](../../../cli/scripts/BUILD-STAGES.md)) into `durindoor-app-compile`, `durindoor-app-materialize` and `durindoor-app-package` derivations. That consumer delta (`flake.nix`, `nix/package.nix`, `nix/runtime-check.nix`, `nix/README.md` and this document) was reverted to its parent `2603e1e5578d5a363899efe45b322518a6030be2` because it could not be reviewed. The build-stage producer stays in the source.

At the time of that revert the Nix package built `durindoor-app` as one derivation, with the limits recorded in 8.3. Section 8.5 replaces that with a fresh implementation; nothing from the reverted commit or its branch was merged, cherry-picked or copied.

### 8.5 Staged app consumer, fresh implementation (2026-12-04)

`nix/package.nix` now builds the app with the shipped producer contract ([BUILD-STAGES.md](../../../cli/scripts/BUILD-STAGES.md)) in three derivations, written from current `main` (`a221e7f6a`):

| Derivation (flake attribute) | Runs | Consumes | Output |
| --- | --- | --- | --- |
| `durindoor-app-compile` | `build-cli.js --stage=compile` | source only | `.next-cli-build` with the compile marker, minus `cache/` and `<standaloneRel>/node_modules` |
| `durindoor-app-materialize` | `build-cli.js --stage=materialize` | copy of the compile output | `.next-cli-build` with the materialize marker |
| `durindoor-app` | `build-cli.js --stage=package` | copy of the materialize output | npm `files` layout, as the unstaged derivation produced |

What stays as before: the filtered source and its exclusions, `DURINDOOR_BUILD_ID` (`src-` plus the store hash of that source, shared by all three stages), the pinned toolchain, both pnpm dependency hashes, the `node-modules` and `better-sqlite3` derivations, the offline installs, the default-value `unset`, the final `durindoor` derivation (layout, production dependencies, ELF patching, wrappers, link checks, unfree opt-in) and the runtime check. `build-cli.js` with no argument is unchanged and still the npm and Docker build; the flake no longer calls it.

How the handoff stays immutable and relocatable:

- Each stage unpacks the source into its own build directory and rebuilds the writable dependency tree there from store inputs. A predecessor's output is only read: its `.next-cli-build` is copied in and made writable. No stage writes into the store or shares a mutable directory with another derivation.
- The producer performs all marker validation (predecessor stage, build ID against the environment and the `BUILD_ID` file, input fingerprint, Node version, dist dir, tracing mode, `standaloneRel` containment, required artifacts). The consumer adds only fail-closed checks around it: a non-fresh workspace or a predecessor without a marker is refused; a published stage must carry a marker for that stage and build ID, re-read with the producer's parser; the package stage must have consumed its marker, and no marker may reach the installed app. Every output must keep its symlinks inside itself.
- The two items pruned from the compile output are never read later. `cache/` is Next's build cache. `<standaloneRel>/node_modules` is deleted and rebuilt by materialize before anything reads it, and NFT may leave it as a link into the build directory's dependency pool, which must not reach the store.

Regression: `tests/unit/nix-staged-consumer-v5.test.js` extracts the `stageHandoff` shell text from `nix/package.nix` and runs it, with the real `nix/pnpm-offline.sh` helpers, around the real `build-cli.js`, `build-app.mjs` and `buildStageMarker.js`. Inert fixtures replace `next build`, the dependency pool and the MITM bundler. Each stage runs in a different directory against a read-only predecessor copy. The test covers relocation (a relative trace resolved in the new directory, predecessor trees unchanged), refusal of missing, non-fresh, wrong-stage, re-run, other-build-ID, changed-input and missing-artifact predecessors, a failed producer stage publishing nothing, and the final installed layout. Recorded run: `npx vitest run unit/nix-staged-consumer-v5.test.js` from `tests/`, 13 of 13 passed. This is evidence for the handoff mechanics only, not for a Nix or Next.js build.

Unproven, and owed before #1147 can be accepted, after all source changes are final:

- Nix evaluation of the new derivations, and offline builds of all three app stages, each within the 300-second command ceiling. `next build` alone took about 3.1 minutes in 8.3 before page-data collection; staging does not make it cheaper, so the compile stage may still be capacity-blocked.
- That `next build` under Nix leaves `<standaloneRel>/node_modules` in a shape materialize rebuilds as expected, and that the materialized and packaged output equals what the unstaged build produced.
- `durindoor`: ELF patching, production dependencies, wrappers, and `checks.x86_64-linux.runtime` (now also asserting the content-derived `BUILD_ID` and the absence of stage markers in the package).
- Closure contents and references (the compile output keeps the absolute build-directory paths Next writes, as BUILD-STAGES.md records), and any reproducibility claim.

### 8.6 Sandboxed pnpm dependency hash refresh after lockfile updates (2026-12-05)

Scope: fixed-output `pnpm-deps-root` and `pnpm-deps-cli` hashes for `x86_64-linux` only, following security dependency updates to `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/glob@14.0.6.patch`, `cli/pnpm-lock.yaml`, and `cli/pnpm-workspace.yaml`. It does **not** verify `node-modules`, `better-sqlite3`, staged app derivations, `durindoor`, native bindings, `checks.x86_64-linux.runtime`, closure contents, PostgreSQL, `--rebuild` reproducibility, or any system other than `x86_64-linux`.

| Item | Value |
| --- | --- |
| Source archive (clean base) | `093972993edc23eb5277ddaad0e1e3dcffde4011`, tree `fa244c9a88d69fd31aa92b40d948785601fbbc52`: the unmodified committed tree. Its `nix/pnpm-deps-hashes.json` holds the earlier values `root` `sha256-p0kYyDmSqit6jjH4gLkoQCQhSfxjD1VoiPJOPnoCqw0=` and `cli` `sha256-tVkr08T5r4zBX7vu0RyLilZLk6Qg1l2OpEIcqCbgCX4=`, which the runs below replace. This commit is not the literal input of either run |
| Branch input equivalence | Verified 0-byte diff between `093972993edc23eb5277ddaad0e1e3dcffde4011` and `090206cdc1e5c53627af38d8e4f219b552fb5f2d` (tree `71df866195d7e4e14c99a3bca2ac50b21feb9aa2`) across all `nix/`, `flake.nix`, `flake.lock`, `.nvmrc`, manifests, lockfiles, workspaces, and `patches/` |
| Environment | Isolated disposable `x86_64-linux` VM, native Nix 2.26.3, private credential-free environment, no host mounts, no lock writes (`--no-write-lock-file`) |
| Nix options | `--extra-experimental-features "nix-command flakes" --option sandbox true --option sandbox-fallback false --option max-jobs 1 --option cores 2` |
| Ceiling and order | `timeout 300` per command, serial execution (`pnpm-deps-root` then `pnpm-deps-cli`) |
| Toolchain inputs | Node 24.22.2 (prerequisite drv `/nix/store/xmipwd72rjxrwkjsg2jq8jx7gnh25q76-nodejs-official-bin-24.22.2.drv` -> `/nix/store/yx8l3h53h3xpx3wyc3q8jxf4xr9sayca-nodejs-official-bin-24.22.2`, reused without rebuild), pnpm 12.18.0 (`/nix/store/1y6nvplpljskicf4gslxkxyfpvx0x8bq-pnpm-exe-12.18.0.drv` -> `/nix/store/6wwmml6bi0hgb54629c8mqw941wjds2w-pnpm-exe-12.18.0`, `auto-patchelf: 0 dependencies could not be satisfied`, `installCheckPhase` passed), nixpkgs `c555305170f8bdcc9d420912c04cdf3d6d61d08c` (`flake.lock` unchanged), `fetchPnpmDeps` `fetcherVersion = 5`, DurinDoor `4.11.0` |

Input states for the two runs. Each run used the clean base archive above with one change, to `nix/pnpm-deps-hashes.json`, and no other tracked file differed:

- **Discovery state:** the clean base archive with `root` and `cli` set to `null`. Nix reported the zero-hash placeholder as `specified` and the computed hashes as `got` (table below). Discovery patch: SHA-256 `e34d3fc13ee3a59280b4a46d8367c0075ccdb94a4c14d2deb421fa082c3804b8`.
- **Confirmation state:** the clean base archive with `root` set to `sha256-wUnTl8vRdhAnAJI/YdF1BgkUPo5VvuuGMRhADdz27c0=` and `cli` set to `sha256-2cxevG/8hMRqs1ncAA94pHVyP6zN7DPdx5ZsufUJhPk=`, the values recorded below and in `nix/pnpm-deps-hashes.json`. Confirmation patch: SHA-256 `170023dcbf1eff37624960003819267e09b978a048948a24e5888d46d21304ba`.

Only those two JSON entries differ from the clean base archive in either state. The root and CLI fetcher filesets were the same in both states. The confirmation state is an uncommitted working copy with no commit or tree identity, and this document does not assign one. The patch files are private evidence and are not part of the repository.

Fetcher input digests (SHA-256 of tracked files, identical across `093972993` and `090206cdc`):

- `package.json`: `d94a4202dd69e66e523e9d616545ca5a9a8a8084f0e2381c110a71f1a73cc4a0`
- `pnpm-lock.yaml`: `8ba9962c905a91dad0fba461f12a3f2f7c72205818683093ef7d55137dd2b1ee`
- `pnpm-workspace.yaml`: `5a1fbfbad9ee5df737516e71829aec606bfa957f8e75067f29163feb735b4fbf`
- `patches/glob@14.0.6.patch`: `2b89d37b981e468d37e38fd7bcc7d4ffb7107d1173f794de5967b1ff36251cd4`
- `cli/package.json`: `a30a0259a18f7995f92bda009cf056de51133a7f8b59f4d9a8c6b07d48d1828b`
- `cli/pnpm-lock.yaml`: `2d2384ae45e7f2434fc9155a2383ea0378c7bc281b9cb651f8d74cd0069e44e5`
- `cli/pnpm-workspace.yaml`: `eaf43e7f4f16c76b5ef9361869031c23e2e73c0a7249c8faccdf4f7e4d205675`
- `.nvmrc`: `9185b9f67843cabfa8054f65ce47ce0b52036b0bfe07ae5a6b834d97cc127140`
- `flake.nix`: `ab6e3558e5c5f92b2296b0ce11c95c9dd93964d8f431e323bdb2f11c89eb34d4`
- `flake.lock`: `3ae6aa797b111d0d9d358e30270190b899e16b5a7d718bbb284635b31289f634`
- `nix/deps.nix`: `f39e56f79a4d8063ff2a2399291d48a6df3bb430d1a40f6173f00dcafafe07ad`
- `nix/toolchain.nix`: `6237e0f8f2ebe1d3f91c3809951fceba8602624e344989bf0f9da52c7d16ef9e`

Commands (each run under `timeout 300` with the Nix options above, `-L --no-link --print-out-paths`):

| Step | Target | Exit | Derivation and result |
| --- | --- | --- | --- |
| Discovery (`null` hashes) | `.#pnpm-deps-root` | 1 (expected FOD mismatch) | `/nix/store/i63vay3swjvzhpi94axb17lwyndm52ff-durindoor-root-pnpm-deps.drv`, fileset source `/nix/store/k06mvqxcj06ibzhllq4g2zkimlfq9hlx-source`, 1091 packages (`installPhase` 51 s, `fixupPhase` 43 s); `specified: sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`, `got: sha256-wUnTl8vRdhAnAJI/YdF1BgkUPo5VvuuGMRhADdz27c0=` |
| Discovery (`null` hashes) | `.#pnpm-deps-cli` | 1 (expected FOD mismatch) | `/nix/store/v3jrsk38b45kp83cb2i59shnz6qhm4bm-durindoor-cli-pnpm-deps.drv`, fileset source `/nix/store/0i9zj54gwg6y9gwykf88ldlh2v81r7p1-source`, 76 packages (5.4 s); `specified: sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`, `got: sha256-2cxevG/8hMRqs1ncAA94pHVyP6zN7DPdx5ZsufUJhPk=` |
| Confirmation (recorded hashes) | `.#pnpm-deps-root` | 0 | Confirmation drv `/nix/store/2zl5izpxlmlncw63m1ga3jfx8532lmgx-durindoor-root-pnpm-deps.drv` (same fileset source `k06mvqxc…`) -> `/nix/store/ky8r6dgl8zr22x2f455927b665l4sdsr-durindoor-root-pnpm-deps` (`narHash` `sha256-wUnTl8vRdhAnAJI/YdF1BgkUPo5VvuuGMRhADdz27c0=`, `narSize` 1,495,782,496 bytes, `references` `[]`, `ca` `fixed:r:sha256:1kgdyvf0sh0q663fpgjmiqz18286fp8n2gwj00ki0xnirfbx6jf1`) |
| Confirmation (recorded hashes) | `.#pnpm-deps-cli` | 0 | Confirmation drv `/nix/store/5nhyjprgnmy4z0adhwz2nfvipb30znq2-durindoor-cli-pnpm-deps.drv` (same fileset source `0i9zj54g…`) -> `/nix/store/wdbswiivkn2s9h656y7dfc8p03w3k41s-durindoor-cli-pnpm-deps` (`narHash` `sha256-2cxevG/8hMRqs1ncAA94pHVyP6zN7DPdx5ZsufUJhPk=`, `narSize` 133,229,576 bytes, `references` `[]`, `ca` `fixed:r:sha256:1yc417svjv4nqzfk7v6dmhzp4xd4g07h1p2rndmc917wdyy5xk6r`) |

Recorded hashes in `nix/pnpm-deps-hashes.json` (`x86_64-linux`):

- `root`: `sha256-wUnTl8vRdhAnAJI/YdF1BgkUPo5VvuuGMRhADdz27c0=`
- `cli`: `sha256-2cxevG/8hMRqs1ncAA94pHVyP6zN7DPdx5ZsufUJhPk=`

Confirmation limitation: both confirmation runs exited `0` with empty build logs because Nix matched each confirmation derivation's fixed-output store path and `narHash` to the local store object already registered during the discovery step (`nix path-info` therefore records the historical discovery derivers `i63vay3s…` and `v3jrsk38…`, while the evaluated confirmation derivations are `2zl5izpx…` and `5nhyjprg…`). This verifies derivation evaluation, identical fileset inputs, and fixed-output hash matching, **not** a second fresh network re-fetch (`--rebuild`).

Still unproven against these updated lockfiles: `node-modules`, `better-sqlite3`, `durindoor-app-compile`, `durindoor-app-materialize`, `durindoor-app`, `durindoor`, native bindings, `checks.x86_64-linux.runtime`, closure contents, PostgreSQL, `--rebuild` reproducibility, and any system other than `x86_64-linux`.

### 8.7 Staged build acceptance attempt: prerequisites built, compile stage timed out (2026-12-05)

Scope: one serialized acceptance run of the staged package against the lockfiles hashed in 8.6. **Result: blocked at `durindoor-app-compile`.** Three prerequisite stages built and passed their install checks. The compile stage hit the 300-second ceiling. Materialize, package, `durindoor` and the runtime check were not run. This is not Nix acceptance of #1147.

| Item | Value |
| --- | --- |
| Source built | `d9ef74d573820f6f290e2bfac3110590122560ed`, tree `9e61722563ac49db5b4977a4eb9b901ad09c5b30`, clean `git archive` (SHA-256 `460200ab26f55faeafe4c821a786758ac1d85742fcc88cee9d430da96a5df1f5`), flake ref `path:` |
| Flake source | `narHash` `sha256-VDwg38tVeemexLoP0pViUmi6M3V1rQ61+wdZJVscjbw=`; nixpkgs `c555305170f8bdcc9d420912c04cdf3d6d61d08c` from `flake.lock` |
| Build ID | `src-bd10dhs3yaavm5i1iv3169cyrc5mysq1` |
| Environment | Isolated disposable `x86_64-linux` VM (2 CPUs, 7.7 GiB RAM, no swap), native Nix 2.26.3, private credential-free environment, no host mounts, no lock writes |
| Nix options | `sandbox = true`, `sandbox-fallback = false`, `max-jobs = 1`, `cores = 2` (read back with `nix config show`) |
| Ceiling and order | `timeout 300` per command, one build at a time in the order of the [maintainer notes](../../../nix/README.md) |
| Lock digests | SHA-256 of `flake.lock` (`3ae6aa79…f634`) and `nix/pnpm-deps-hashes.json` (`2d8d8868…cead5`) identical before and after the run |

Preparation (exit 0 each): Nix version and config readback, flake metadata, evaluation of every stage's `.drvPath` and of the build ID, a dry run, then substitution of the six missing build inputs from `cache.nixos.org` (`die-hook`, `lz4` lib, `make-shell-wrapper-hook`, `procps` 4.0.7 and its `-dev` output, `systemd-minimal-libs`). The dry run listed ten derivations to build. The Node, pnpm, `pnpm-deps-root` and `pnpm-deps-cli` outputs from 8.6 were reused and not rebuilt.

Evaluated derivations:

| Attribute | Derivation |
| --- | --- |
| `tlsClientLibrary` | `/nix/store/s11mjv1v79ngj3nxlx6p3nc53aybwfkl-tls-client-library-1.18.1.drv` |
| `node-modules` | `/nix/store/arnkgf7wfkg0rxgafp3zgmmlg58k6xwr-durindoor-node-modules-4.11.0.drv` |
| `better-sqlite3` | `/nix/store/x85kdgpfk9mi6vx0q9w993464i7cp2rd-durindoor-better-sqlite3-4.11.0.drv` |
| `durindoor-app-compile` | `/nix/store/jhk2jdhnqhs9x4qyqb9623lv9d0mpym2-durindoor-app-compile-4.11.0.drv` |
| `durindoor-app-materialize` | `/nix/store/4i3bfvag4jqql7wak8lqj5nlg9adiypn-durindoor-app-materialize-4.11.0.drv` |
| `durindoor-app` | `/nix/store/0sy7fxii7lmprwghkglyyhg3bbqspazc-durindoor-app-package-4.11.0.drv` |
| `durindoor` | `/nix/store/hwnaj1b4gg5im33pycyarfa0r56d872f-durindoor-4.11.0.drv` |
| `checks.x86_64-linux.runtime` | `/nix/store/3kg9qkwxjfjhfnijr98nklav6h3cvw29-durindoor-runtime-check-4.11.0.drv` |

Builds (`nix build -L --no-link --print-out-paths .#<attribute>`, options above):

| Step | Exit | Time | Result |
| --- | --- | --- | --- |
| `tlsClientLibrary` | 0 | 8 s | `/nix/store/vjvgz05b5xaqnc72v62183amk9v9kwg0-tls-client-library-1.18.1`, `narHash` `sha256-dCIsa+KGsCsPKlYJ632ktMAfCZ1+JWEVZust7okmlyM=`, no references, `auto-patchelf: 0 dependencies could not be satisfied` |
| `node-modules` | 0 | 86 s | `/nix/store/f975806451rqdyh40i8mpvxnm8vflnzk-durindoor-node-modules-4.11.0`, `narHash` `sha256-Yfp8JFLjVpvZ+kqnZ9dXNXeqATBZ70B9Z3tOK7TKTC0=`, `narSize` 1,331,908,752 bytes; 863 packages installed offline, 18 ELF files patched, `0 dependencies could not be satisfied`, `node-modules native load OK: koffi` |
| `better-sqlite3` | 0 | 164 s | `/nix/store/vk2qf7rpnvhx14ybl8qi0zdabdii4qk3-durindoor-better-sqlite3-4.11.0`, `narHash` `sha256-tNhmrq2Xv9+X+0Y82BFeKh9FkG5799m5IeDuN+zd8eM=`, `narSize` 2,473,720 bytes, references only `gcc-16.2.0-lib` and `gcc-16.2.0-libgcc`; `better-sqlite3 native load OK` |
| `durindoor-app-compile` | **124** (timeout) | 300 s | No output. Last line of the build log: `Creating an optimized production build ...` (Next.js 16.4.5, webpack) |
| `durindoor-app-materialize`, `durindoor-app`, `durindoor`, `checks.x86_64-linux.runtime` | not run | | Blocked by the failed compile stage |

The compile log (`nix log` of `jhk2jdhn…`, exit 0) shows the unpack, the offline `cli/` install (42 packages), the version sync and the start of `next build`. `next build` had not finished compiling when `timeout` stopped the client; Nix then printed `error: interrupted by the user`, its standard message for a signal, not an operator action. No compile marker or stage output exists, so nothing about the stage handoff, the `<standaloneRel>/node_modules` shape or the runtime check is proven by this run. A process snapshot after the timeout showed no remaining build, `node`, Next.js or `timeout` process; only the system `nix-daemon` was running. Memory before the compile stage: 6.9 GiB available.

For comparison, 8.3 recorded `next build` getting past compilation in about 3.1 minutes on 4 CPUs and 12 GiB. This run had 2 CPUs with `cores = 2`, and compilation alone did not finish within 300 seconds. The two runs differ in more than CPU count, so the comparison does not establish why this run timed out. The measurement does not say how much longer compilation needs here.

Still unproven: `durindoor-app-compile`, `durindoor-app-materialize`, `durindoor-app`, `durindoor`, `checks.x86_64-linux.runtime`, the materialized and packaged output against the unstaged build, closure contents, PostgreSQL, `--rebuild` reproducibility, and any system other than `x86_64-linux`. This run proves only that `durindoor-app-compile` did not finish within 300 seconds. The cause of the timeout and the change needed for a passing compile stage remain undetermined. Another attempt needs a specific, justified, authorized change to the build inputs or environment; repeating the same command is not one.

### 8.8 Staged build capacity attempt at 4 CPUs: compile stage timed out again (2026-12-05)

Scope: one separately authorized, compile-only attempt. It ran the same `durindoor-app-compile` derivation as 8.7 on a 4-CPU VM, with the same source, lockfiles and 300-second ceiling, and with `cores = 4`. **Result: blocked at `durindoor-app-compile` again (exit 124 at 300 seconds).** Materialize, package, `durindoor`, and the runtime check were not run. This is not Nix acceptance of #1147. The 8.7 record (2 CPUs, exit 124) stands as its own historical receipt; this attempt does not replace it.

| Item | Value |
| --- | --- |
| Source | `d9ef74d573820f6f290e2bfac3110590122560ed`, the same source as 8.7. The build unpacked `/nix/store/bd10dhs3yaavm5i1iv3169cyrc5mysq1-source`, the same source path (build ID `src-bd10dhs3yaavm5i1iv3169cyrc5mysq1`) as 8.7 |
| Derivation | `/nix/store/jhk2jdhnqhs9x4qyqb9623lv9d0mpym2-durindoor-app-compile-4.11.0.drv`, the same as 8.7 |
| Environment | Isolated disposable `x86_64-linux` VM, 4 CPUs, 7.7 GiB RAM, no swap (`resources.before`). The target label was 8 GiB; the VM reported 7.7 GiB |
| Nix options | `sandbox = true`, `sandbox-fallback = false`, `max-jobs = 1`, `cores = 4` (`config.out`) |
| Ceiling | `timeout 300` for the compile attempt. `exit.txt` records `compile exit=124 seconds=306`: 306 seconds of wall time, including about 6 seconds of termination after the 300-second timeout |
| Lock digests | SHA-256 of `flake.lock` (`3ae6aa79…f634`) and `nix/pnpm-deps-hashes.json` (`2d8d8868…cead5`) identical before and after the run (`locks.before`, `locks.after`) |
| Evidence | `capacity4-evidence.tar`, SHA-256 `8b5033cb89c6ffb0c43c00c66210c8dbd0f9bc5dacf3afb0b5e52b90bf9e796f`, 40960 bytes, holding 13 files under `capacity4/`. Its members match the raw evidence directory in content; only the uid and gid recorded in the archive differ |

| Step | Exit | Time | Result |
| --- | --- | --- | --- |
| `durindoor-app-compile`, compile-only | **124** (timeout) | 300 s ceiling, 306 s wall | No output. Last progress line: `Creating an optimized production build ...` (Next.js 16.4.5, webpack). Nix printed `error: interrupted by the user`, as in 8.7 |
| Build log read with `nix log` of `jhk2jdhn…` | not recorded | | Written to `nix-log.out` and `nix-log.err`; stderr reads `got build log … from 'local'`. The command line of the compile attempt itself is not in the evidence files |

The compile log shows the same stages as 8.7: the unpack, the offline `cli/` install (42 packages, `configurePhase completed in 42 seconds`), the version sync and the start of `next build`. No compile marker or stage output exists, so nothing about the stage handoff, the `<standaloneRel>/node_modules` shape or the runtime check is proven by this run. Before the compile stage the VM had 7.3 GiB available memory, no swap and 32 GB free on the root filesystem.

Process snapshots: `processes.after`, taken after the timeout, and `processes.confirmed-stopped`, taken after the build log was read, each list ordinary operating-system services and kernel threads, including the system `nix-daemon`. Each also lists the process that captured it (an interactive `bash` in the first, a `sh -c` wrapper around the `nix log` command in the second) and the `ps` command itself. Neither file lists a build, `node`, Next.js, `timeout` or `nixbld` build process. The verified claim is that no residual candidate builder process remained after the timeout and after the log was read.

Capacity comparison: the source, derivation, lockfiles, Nix options other than `cores` and the 300-second ceiling match 8.7. Compilation did not finish within 300 seconds with 2 CPUs (`cores = 2`, 8.7) or with 4 CPUs (`cores = 4`, this section); both VMs had 7.7 GiB of RAM. 8.3 recorded `next build` getting past compilation in about 3.1 minutes on 4 CPUs and 12 GiB. That comparison also differs in memory, so it does not establish why this run timed out or how much capacity compilation needs. Neither attempt measured compile time beyond the ceiling.

The cause of the timeout and the remedy remain undetermined. This section makes no CPU-bound diagnosis and no claim about package, runtime, PostgreSQL or reproducibility. The VM was restored to 2 CPUs after the run; that restore is not in the evidence files.

Still unproven: `durindoor-app-compile`, `durindoor-app-materialize`, `durindoor-app`, `durindoor`, `checks.x86_64-linux.runtime`, the materialized and packaged output against the unstaged build, closure contents, PostgreSQL, `--rebuild` reproducibility, and any system other than `x86_64-linux`. This run proves only that `durindoor-app-compile` did not finish within 300 seconds with 4 CPUs. Another attempt needs a specific, justified, authorized change to the build inputs or environment; repeating the same command is not one.

### 8.9 Compile stage: one 900-second builder attempt passed (2026-12-05)

Scope: one owner-authorized compile of `durindoor-app-compile` with a 900-second Nix builder budget. It proves that this derivation produced its compile output once, at the source below. It does not prove the materialize or package stages, `durindoor`, the runtime check, closure contents, PostgreSQL, `--rebuild` reproducibility, or #1147 acceptance. The exception applied to this attempt only. No global timeout, gate, pin, product setting, lock, hash or source change was made.

Budgets: the Nix builder budget was 900 seconds, measured from builder start. The client cap was 935 seconds (inner `timeout`, minimum 930 seconds), and the outer harness stop was 948 seconds (TERM) with a kill at 953 seconds. These are separate overhead budgets for client startup and teardown, not a 900-second total.

| Item | Value |
| --- | --- |
| Source | `d9ef74d573820f6f290e2bfac3110590122560ed`, tree `9e61722563ac49db5b4977a4eb9b901ad09c5b30`, the source of 8.7 and 8.8; source path `/nix/store/bd10dhs3yaavm5i1iv3169cyrc5mysq1-source` |
| Build ID | `src-bd10dhs3yaavm5i1iv3169cyrc5mysq1` |
| Derivation | `/nix/store/jhk2jdhnqhs9x4qyqb9623lv9d0mpym2-durindoor-app-compile-4.11.0.drv`, the same as 8.7 and 8.8 |
| Output | `/nix/store/y71lhrhh50ylb8smsaijyhr3dqnij7f3-durindoor-app-compile-4.11.0`; `narHash` `sha256-G69xJT+fAe/a335pCqyLjSpnL0g14z6+83dzhqAjKsI=`; `narSize` 140,043,304 bytes; `closureSize` 267,804,168 bytes; `references` the source path only |
| Nix | 2.26.3; `sandbox = true`, `sandbox-fallback = false`, `max-jobs = 1`, `cores = 2`, `substitute = false`, `fallback = false`, `allow-import-from-derivation = false`, `keep-failed = true`, `timeout = 900` |
| Fetcher inputs | `flake.lock` `3ae6aa79…f634` and `nix/pnpm-deps-hashes.json` `2d8d8868…cead5`, identical before and after the run |
| Result | Nix client exit 0 after 581.941 seconds; at-use checks before the build took 0.257 seconds |
| Compile log | `Compiled with warnings in 5.9min`; `buildPhase completed in 8 minutes 54 seconds`; `Stage compile completed` |
| Stage marker | `durindoor-stage.json`: schema 1, stage `compile`, the build ID above, `distDir` `.next-cli-build`, `tracingRootMode` `workspace`, `standaloneRel` `standalone/source`, `nodeVersion` `v24.22.2` |
| Residue | No builder process after the run; cache file digest unchanged; no truncation of the build log or telemetry |

Evidence: raw archive with SHA-256 `46c903203ab80f3f19ec27c6e501e9701b4c1bf939c896d34b9ce07f408a1e3c`, 39 members. It holds the full `-L` build log, 2-second host telemetry, process snapshots before and after the run, Nix config readbacks, the output trace and trace-build (the 19.7 MB Next trace is retained, not quoted here), and an output `nix path-info --json` record (`output-path-info.json`).

Limits:

- The archive does not record the exit status of the `path-info` query, and the runner marked output validity as unproven when it finished. This section therefore does not claim a verified read-only store check of the output.
- The proof is for source `d9ef74d`, as built into the immutable derivation and output recorded above. It is a historical record of that build only. It does not show that any later commit, including the current HEAD, has been built or verified.
- The compile log contains warnings. They were not analysed here.
- The output keeps the absolute compile directory (`originCwd` `/build/source`), as BUILD-STAGES.md records.
- No reproducibility, closure or PostgreSQL claim is made.

Earlier receipts, unchanged: a 270-second attempt (raw archive with SHA-256 `ef5e1511c4b2bf8523d0352a4e48e252e0fb20bdcd0230e9d22149ed401fac8e`) ended with Nix's timeout message after 270 seconds. The 300-second attempts in 8.7 (2 CPUs) and 8.8 (4 CPUs) ended with exit 124. This attempt does not replace them, and no cause is inferred from the difference in budgets, CPU counts or outcome.

### 8.10 Materialize stage: one 900-second builder attempt passed (2026-12-05)

Scope: one serialized run of `durindoor-app-materialize` (B4) with the same 900-second Nix builder budget as 8.9, on the compile output recorded in 8.9. **Result: passed, Nix exit 0.** It proves that this derivation produced its materialize output once, at the source below. It does not prove the package stage, `durindoor`, the runtime check, closure contents, PostgreSQL, `--rebuild` reproducibility or #1147 acceptance. No global timeout, gate, pin, product setting, lock, hash or source change was made.

| Item | Value |
| --- | --- |
| Source | `d9ef74d573820f6f290e2bfac3110590122560ed`, source path `/nix/store/bd10dhs3yaavm5i1iv3169cyrc5mysq1-source`, the same as 8.7 to 8.9 |
| Predecessor | `durindoor-app-compile`, `/nix/store/jhk2jdhnqhs9x4qyqb9623lv9d0mpym2-durindoor-app-compile-4.11.0.drv`, output `/nix/store/y71lhrhh50ylb8smsaijyhr3dqnij7f3-durindoor-app-compile-4.11.0`. The predecessor check found it valid and bound, with `narHash` `sha256-G69xJT+fAe/a335pCqyLjSpnL0g14z6+83dzhqAjKsI=` matching the 8.9 receipt |
| Derivation | `/nix/store/4i3bfvag4jqql7wak8lqj5nlg9adiypn-durindoor-app-materialize-4.11.0.drv` |
| Output | `/nix/store/i6jyqvc82slvm9qv769z5mgp3z419kr2-durindoor-app-materialize-4.11.0`; `narHash` `sha256-v8J+V0rynmFlGBFNHt3wRNy6VkvYOKC15ftrLVeWPOQ=`; `narSize` 830,765,408 bytes; deriver equal to the derivation above; references `gcc-16.2.0-lib`, `gcc-16.2.0-libgcc`, the source path and `durindoor-node-modules-4.11.0` (`/nix/store/f975806451rqdyh40i8mpvxnm8vflnzk-…`) |
| Nix | 2.26.3; `--offline`, `--no-write-lock-file`; `sandbox = true`, `sandbox-fallback = false`, `max-jobs = 1`, `cores = 2`, `substitute = false`, `fallback = false`, `keep-failed = true`, `allow-import-from-derivation = false`, `timeout = 900`. Client cap 935 s, which covers startup and teardown and is not a 900-second total |
| VM | 2 CPUs (`cpu0`, `cpu1` in telemetry); `MemTotal` 8,062,640 kB (about 7.7 GiB), no swap. The VM label was 8 GiB, as in 8.8 |
| Locks | `flake.lock` `3ae6aa79…f634` and `nix/pnpm-deps-hashes.json` `2d8d8868…cead5`, identical before and after the run |
| Result | Build elapsed 68.715 s, exit 0. Unpack and offline `pnpm` install of 42 packages ran in order; the log ends with `Stage materialize completed`. The stage log has no warning lines. The `Next.js build completed` line that the log also contains is printed by the producer wrapper in `cli/scripts/build-cli.js` after `scripts/build-app.mjs` returns. That script runs `next build` only when the stage is not `materialize`, so the line is not evidence of a fresh Next.js compile in this stage. The compiled output comes from the predecessor in 8.9 |

Verification by read-only checks after the build: the output's `nix path-info --json` query exited 0 and its `narHash` equals the build summary's `narHash`; no residual builder process remained; the bound fetcher cache digest (`5c11b364…bad9c`) was unchanged; the lock digests were unchanged. The runner's stage marker in the archive is the log line, not a marker file read from the output.

Comparison with the failed 270-second attempt below: the derivation, source, predecessor and lock digests are the same. Only the Nix builder budget (270 to 900 seconds) and the client budget changed. The B4 runner is the 270-second runner with a header line and four budget constants changed (`NIX_TIMEOUT` 270 to 900, `TOTAL` 289 to 947, `CLIENT_MAX` 280 to 935, `MIN_CLIENT` 272 to 930); the rest of the code is identical.

Evidence: raw archive, SHA-256 `a399235e1c9ea62cffa00c557381ca473a43911d8d02cb933d99e3ef302b913e`, 43 members. Runner SHA-256 `0e9421a4132c73952a92e8aa3e9266b1df0833207ba055c9db6c9c32061fccb9`. Verify-summary SHA-256 `a9a4d4c328803909cb9ffba56c14f369b8676f1ba57461c279e05363f91f9b36`, with `pass: true`, `build_returncode: 0`, `build_elapsed: 68.715` and `nar_hash` as above.

Earlier 270-second failure, kept as its own receipt (raw archive, SHA-256 `4b855f4174f51627a153f04abfe99498f294a63fbcf341e58e08e0ecff68b593`): the same derivation under a 270-second Nix budget (client cap 278.484 s) reported `timed out after 270 seconds` as its last log line, at 273.74 s, and the client exited 1 after 271.223 s elapsed. The unpack phase took 4 minutes 1 second (source at 244.40 s) and the configure phase began at 244.80 s; the build timed out before `buildPhase` was reached. No materialize output existed. No residual builder process remained, and the locks and cache were unchanged. This receipt is not replaced by 8.10.

No causal claim is made. The 900-second pass does not show why the 270-second attempt failed, and no conclusion is drawn about CPU, memory or disk latency. The compile results 8.7 to 8.9 are unchanged.

Still unproven at this point (since superseded for `d9ef74d` by 8.11): `durindoor-app-package`, `durindoor`, `checks.x86_64-linux.runtime`, the packaged output, closure contents, PostgreSQL, `--rebuild` reproducibility, and any system other than `x86_64-linux`. This section concerns only source `d9ef74d` and does not show that any later commit, including the current HEAD, has been built or verified.

### 8.11 Package, `durindoor` and runtime stages: one 270-second attempt each passed (2026-12-05)

Scope: three serialized Nix builds at source `d9ef74d`, each consuming its predecessor's output: the package stage (B5), the `durindoor` derivation (B6) and `checks.x86_64-linux.runtime` (B7). Each ran once with Nix exit 0 under a 270-second builder budget (client budget 280 s). This is a historical component proof for the immutable source `d9ef74d` only. It does not prove a build of the current HEAD, a full end-to-end run, production use, PostgreSQL integration, `--rebuild` reproducibility or full #1147 acceptance. No gate, pin, product setting, lock, hash or source change was made.

| Item | B5 package | B6 `durindoor` | B7 runtime check |
| --- | --- | --- | --- |
| Derivation | `/nix/store/0sy7fxii7lmprwghkglyyhg3bbqspazc-durindoor-app-package-4.11.0.drv` | `/nix/store/hwnaj1b4gg5im33pycyarfa0r56d872f-durindoor-4.11.0.drv` | `/nix/store/3kg9qkwxjfjhfnijr98nklav6h3cvw29-durindoor-runtime-check-4.11.0.drv` |
| Output | `/nix/store/r3klp2x004x7wb54qamgm2naynmj05s2-durindoor-app-package-4.11.0` | `/nix/store/m2k486kf6gssqwwdvz3adcsxsvjblw2a-durindoor-4.11.0` | `/nix/store/b7c8a9vdb54b2y3nyv0vx4mvcx1pr4gk-durindoor-runtime-check-4.11.0` |
| `narHash` | `sha256-VFDOGd8sZ1Z5SeJlPkVCm9NjgFU7YJtNcSLOQgjUlo8=` | `sha256-s9wGbNOlThtOEd++GNjfUEPPl6yR4BUyMCyHA0ftxto=` | `sha256-oG5Q6vTcE26veLdWjVTREQ90sLk38/knNsug9Abu7SU=` |
| `narSize` | 699,623,816 bytes | 721,515,904 bytes | 6,312 bytes |
| Build | 52.208 s, exit 0 | 25.491 s, exit 0 | 10.547 s, exit 0 |
| Predecessor, checked valid and bound | 8.10 materialize output `/nix/store/i6jyqvc82slvm9qv769z5mgp3z419kr2-durindoor-app-materialize-4.11.0`; receipt SHA-256 `a9a4d4c3…` | B5 output above; receipt SHA-256 `47020947…` | B6 output above; receipt SHA-256 `85a47747…` |
| Verify-summary SHA-256 | `47020947d97eeb7709fddf48dfa481e8ec2b20aa57c8b6e470df40162e40156f` | `85a47747951bdeeda01c9245454ad57f2280d6dfc39a22d7c17aea3d3cc8d6e6` | `0cee143d79a8ba3e8799776e19553bf4e03fac8c0ba0fa51459ac559f34a814a` |
| Stage result | `pass: true`; output valid | `pass: true`; output valid | `pass: true`; `result_ok: true` |

Notes on the record:

- **Source binding.** The B5 and B6 outputs reference the store source path `bd10dhs3yaavm5i1iv3169cyrc5mysq1-source`, the same source as 8.7 to 8.10. B7 references only the B6 output. The load-check sub-derivation (`durindoor-load-check.mjs`) was also built and reported valid.
- **Settings.** The three `nix build` argument lists are identical apart from the derivation and the per-run `--build-dir`: `--offline --no-link --no-write-lock-file`, `sandbox true`, `sandbox-fallback false`, `max-jobs 1`, `cores 2`, `substitute false`, `fallback false`, `keep-failed true`, `allow-import-from-derivation false`, `timeout 270`. Nix is 2.26.3. Each environment record has `impure: false` and `evaluation: false`, and lists the `NIXPKGS_*` and `NIX_*` variables it requires to be absent.
- **Drift and residuals.** `flake.lock` (`3ae6aa79…f634`) and `nix/pnpm-deps-hashes.json` (`2d8d8868…cead5`) are identical before and after each run. The bound fetcher cache (`5c11b364…bad9c`) is unchanged. `cache_changed` and `lock_drift` are false, and no residual builder PID is recorded.
- **Runtime check (B7).** The result file reads `runtime check OK` for the B6 output. The archived `result.txt`, `cli-foreground.log`, `server.log`, `help.txt` and `data-dir.txt` are all present and untruncated. The build log records a successful load check of `better-sqlite3`, the `sql.js` assets, `koffi` with the pinned tls-client 1.18.1 library, and `wreq-js`. The server log shows Next.js 16.4.5 ready on a loopback address, the `better-sqlite3` driver, and 39 SQLite migrations applied: #1 to #18, #20 to #28 and #30 to #41. There is no log line for #19 because it is a PostgreSQL-only migration (`migrations/postgres/019-pg-cutover-log.js`), and #29 does not exist in the SQLite migration registry. The server log has no provider request lines. The runtime check found no `npm`/`npx` invocation, no file in the private HOME and nothing written into the package output; the private DATA_DIR received the expected runtime writes (the SQLite database and its WAL files, the MITM alias file and `runtime/package.json`), which `data-dir.txt` records.
- **Warnings kept as observed, not fixed.** (a) `MODULE_TYPELESS_PACKAGE_JSON`: Node reparsed `open-sse/utils/proxyFetch.js` as an ES module because the app `package.json` has no `"type"` field; it appears in the server and CLI logs. (b) `[startup] exposure check skipped: [DB] adapter not initialized`, in both logs. (c) `[KimchiUA] Error … getaddrinfo EAI_AGAIN api.github.com`: the app attempted to fetch the latest release from `api.github.com` and the lookup failed in the network-disabled sandbox. This records two failed attempts, one in the server log and one in the CLI log, one per start. It does not establish a successful external contact, and it is not evidence that no external attempt was made.
- **Timing.** The 270-second budget is the same budget as the failed materialize attempt in 8.10. This record does not explain why this run fit within it, and draws no causal conclusion from the timings (52.208 s, 25.491 s, 10.547 s).

Evidence: raw archive of 135 members, SHA-256 `f56eb2d5cb4d6cd3414c5ebd72ca504aa63446a3e82af92eb4deeee54d428bf6`. The verify-summary SHA-256 values are in the table; the B7 value was computed from the archived file.

Limits, unchanged from 8.10 unless stated: the proof covers source `d9ef74d` only. The current HEAD has a different Nix source path, because the source filter in `nix/package.nix` includes `docs/` and `internal/docs/` and later commits changed those files. The app source was unchanged as of this historical record (it describes the recorded `d9ef74d` state, not the current HEAD, whose app source has since changed); this record does not bind the current HEAD's inputs or `DURINDOOR_BUILD_ID`. The runtime check uses synthetic `HOME` and `DATA_DIR` and loopback only; it does not exercise providers, browsers, tray or MITM. Not proven: a build of the current HEAD, full end-to-end or production use, PostgreSQL, `--rebuild` reproducibility, closure contents beyond the recorded references, any provider call with credentials, systems other than `x86_64-linux`, and full #1147 acceptance.
