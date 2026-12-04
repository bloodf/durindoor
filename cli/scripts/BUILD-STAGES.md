# Opt-in staged build (`--stage`)

`node scripts/build-cli.js` with no arguments is the full build and is unchanged:
it syncs the version, wipes `.next-cli-build`, runs `scripts/build-app.mjs`
(Next compile plus standalone materialization) and then packages. It never reads
or writes a stage marker.

A caller that needs each step to fit its own command budget can opt in to the
same pipeline split into separately runnable stages. Nothing else changes: there
is no environment switch, no path argument and no new dependency.

## Flags

| Entry point | Accepted argument |
| --- | --- |
| `cli/scripts/build-cli.js` | `--stage=compile`, `--stage=materialize`, `--stage=package` |
| `scripts/build-app.mjs` | `--stage=compile`, `--stage=materialize` |

Any other argv is rejected with exit code 2 before the first write: an unknown
flag, a bad value, a duplicate `--stage`, or a positional argument. The check
runs at the top of each main-entry guard, so it happens before the build-home
`mkdir`, before the version sync and before the dist removal.

## What each stage does

- `compile` runs the existing version sync and the existing dist cleanup, then
  the existing `next build --webpack` child spawn with the existing child
  environment (`HOME`, `NEXT_DIST_DIR`, `NEXT_TRACING_ROOT_MODE`). No Next
  internals are called directly. It writes the marker last. `build-cli.js`
  exits after this step; it does not package.
- `materialize` validates the `compile` marker and the compile artifacts,
  clears the validated marker, then runs the existing materialization block
  unchanged: standalone dependency materialization, static, public, the
  packaging-manifest sidecars, the sql.js assets and the undici resolution
  check. It writes a `materialize` marker last. `build-cli.js` exits after
  this step; it does not package.
- `package` validates the `materialize` marker, the materialized artifacts and
  the version equality, clears the validated marker, then runs the existing
  packaging steps 2 onward. It never wipes the dist dir and never rebuilds.

## Caller responsibility: `DURINDOOR_BUILD_ID`

Staged mode requires `DURINDOOR_BUILD_ID` to be set to a **content-derived**
build ID, using the grammar `next.config.mjs` already enforces:
`/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/`. An unset or malformed value fails before
any write.

The caller, not this repository, chooses the derivation. `nix/package.nix`
already derives it from the store hash of the filtered source. A local caller
must supply an equally content-derived value; a constant or a timestamp would
make two different trees look like one artifact.

The value must equal both the `BUILD_ID` file Next actually wrote and the
`buildId` recorded in the marker.

Staged runs also require the fixed stage environment:
`NEXT_DIST_DIR=.next-cli-build` and `NEXT_TRACING_ROOT_MODE=workspace`.

## Marker

The marker lives at `.next-cli-build/durindoor-stage.json`, relative to the dist
dir, so an immutable artifact stays relocatable. It is written only in staged
mode. Parsing is strict: the JSON must be an object whose key set is exactly

`schema` (1), `stage` (`compile` or `materialize`), `buildId`,
`inputFingerprint`, `distDir` (literal `.next-cli-build`), `tracingRootMode`
(literal `workspace`), `standaloneRel`, `nodeVersion`, `originCwd`.

`originCwd` records where the artifact was produced. It is **provenance only**
and is never compared, which is what lets a later stage run in a different
working directory. There is no shared mutable build directory and no absolute
compile-cwd requirement.

## Input fingerprint

A SHA-256 over a fixed, sorted list:

`package.json`, `pnpm-lock.yaml`, `cli/package.json`, `cli/pnpm-lock.yaml`,
`next.config.mjs`, `scripts/packaging-manifest.json`, the resolved Next package
version, `process.version`, and `platform-arch`.

It is computed after the compile version sync. Later stages recompute it and
compare it against the marker without rewriting any manifest. No stage walks or
hashes a whole tree.

Because `package.json` is a fingerprint input, a `materialize` or `package` run
must be given a tree whose version already matches `cli/package.json`. Only
`compile` may sync it; the other stages refuse to rewrite it.

## Validation before a stage writes

Every consuming stage proves all of the following first, and any mismatch is
fatal. There is no fallback to rebuilding, and an invalid marker is never
deleted along with the inputs it references.

- The marker is a regular file (`lstat`, not a symlink, not a directory).
- Its `stage` is the exact predecessor: `materialize` needs `compile`, `package`
  needs `materialize`. Re-running a stage is refused.
- `buildId` equals the environment value **and** the actual `BUILD_ID` file
  contents; `inputFingerprint`, `nodeVersion`, `distDir` and `tracingRootMode`
  all match the current run.
- `standaloneRel` is a relative POSIX path with no `..`, no backslash and no
  empty segments, and its resolved realpath stays inside the dist dir's
  realpath.
- `BUILD_ID`, `required-server-files.json`, `static/` and
  `<standaloneRel>/server.js` exist. `package` additionally requires the
  standalone `static/`, `open-sse/` and
  `node_modules/sql.js/dist/sql-wasm.wasm`.
- `package` requires `package.json` version to equal `cli/package.json` version,
  without rewriting either.

## Failure and retry

A mutating stage removes the validated marker before it mutates anything and
writes the new marker last, through a private temp file and an atomic rename in
the same directory. A stage that fails therefore leaves no valid marker, so a
half-written tree can never be mistaken for a completed stage.

`package` is terminal: it consumes the `materialize` marker and writes none.

## Relocation

A consumer may copy the immutable `.next-cli-build` output of one stage into a
fresh, writable private build directory and run the next stage there. Identity
is content-derived, so the different working directory is fine. Never write into
the Nix store and never keep a fixed mutable work directory between derivations.

## Known limits

- The staged contract does not reduce the cost of `next build` itself. If the
  compile stage alone does not fit the admitted resources, the build stays
  capacity-blocked; splitting does not waive that.
- `next build` (16.4.5) writes absolute compile-cwd values into its own output,
  and this contract does not rewrite them:
  - `.next-cli-build/required-server-files.json`: `appDir` and
    `config.outputFileTracingRoot` (and the copy Next places under the
    standalone directory).
  - `.next-cli-build/<standaloneRel>/server.js`: the inlined `nextConfig`,
    including `outputFileTracingRoot`.

  Neither the materialize stage nor the package stage reads these values.
  Materialization resolves the `.nft.json` traces, which hold paths relative to
  each trace file, against the current dist dir, and resolves runtime packages
  from the current working directory. The full build ships the same values
  today, so a relocated staged build packages the same kind of output as an
  unstaged one. A consumer that needs those two files free of the compile cwd
  must handle them itself.
