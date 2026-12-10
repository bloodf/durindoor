# Copy helper contract (`copyRecursive`)

`cli/scripts/build-cli.js` exports `copyRecursive`, the helper that materializes
runtime payloads into the CLI and standalone packages. It is also the helper the
offline packaging tests use to prove that a packaged asset tree runs on its own.

## What it copies

- Regular files keep their bytes and their mode. `fs.copyFileSync` preserves the
  source mode, so an executable asset stays executable.
- Directories are walked recursively. `node_modules` is not copied file by file:
  it is resolved as a runtime package graph (`copyRuntimeModules`), which hoists
  each physical package once, skips excluded runtime packages (including `@next/swc-*`
  while keeping `@next/env`), skips optional `peerDependencies`
  (`peerDependenciesMeta[name].optional === true`), and keeps only version conflicts
  below consumers.
- Excluded names never enter a package or get their transitive dependencies hoisted:
  `.build-home`, `.env`, `.env.local`, `.env.*.local`, `*.log`, `tmp`, `.DS_Store`,
  `@img`, `sharp`, `detect-libc`, `better-sqlite3`, `wreq-js`, and `@wreq-js` (step 3b
  still retains post-copy cleanup as defense-in-depth). `.nft.json` traces are preserved.
- `scripts/build-app.mjs` and `next.config.mjs` further prune build-time optional packages,
  client-only UI seed packages, source maps, `.d.ts` declarations, markdown docs (keeping
  `LICENSE*`, `NOTICE*`, and `package.json`), unused package payloads (`sql.js/dist/*`
  outside `sql-wasm.js`/`sql-wasm.wasm`, `tls-client-node/bin/`,
  `react-dom/cjs/*.{development,profiling}.js`, `gpt-tokenizer/{dist,src}/`,
  `pxpipe-proxy/dist/node.js`, non-target `koffi` trees), and untraced `next` files.
- A symlink whose target leaves `sourceRoot` is rejected with
  `Copy link escapes its runtime bundle` instead of being followed, so a copy can
  never pull in shared dependencies or ancestors from outside the bundle. A
  symlinked directory is rejected as well.

## Relative-import dependency closure

A copied module keeps the import statements it was written with. When only part
of a tree is copied, the copied modules can then import a file that was left
behind, and the packaged asset fails at runtime with
`ERR_MODULE_NOT_FOUND`.

`copyRelativeDependencies` closes that gap. Copy the payload with
`copyRecursive` first, then close the graph of what was copied:

```js
const { copyRecursive, copyRelativeDependencies } = require("./build-cli.js");

copyRecursive(sourceDir, destinationDir);
// Then close the relative-import graph of the copied payload.
copyRelativeDependencies(sourceDir, destinationDir, {
  dependencySourceRoot: "<root the dependency sources must stay inside>",
  dependencyDestRoot: "<root the dependency destinations must stay inside>",
});
```

The closure then works like this:

- Every relative import specifier of every copied module (`import`, `export … from`,
  dynamic `import()` and `require()`) is resolved the way Node resolves it from
  the importing file.
- The resolved dependency is copied to exactly the path the importing copied file
  looks for it at, so the packaged module resolves it without a rewrite.
- Dependencies of dependencies are followed as well. The walk is cycle safe.
- Both roots are mandatory. A dependency whose source or destination leaves them
  is rejected with `Runtime dependency escapes its source bundle` or
  `Runtime dependency escapes its destination bundle`, and nothing is copied.
  A missing root is rejected before the first copy.
- The closure copies the source bytes and mode unchanged, and it applies the
  same exclusion list, so it never introduces a credential file.

`copyRecursive` itself is unchanged: the tree is copied as it is, and the
closure is a separate, explicit step.

## Offline packaging check

`tests/unit/deepseek-web-source-parity-2034.test.js` uses the closure to prove
that the packaged DeepSeek proof-of-work worker runs without the source tree.
The fixture copies `open-sse/executors/deepseek-web` into a temporary runtime
root; the worker's real relative dependency (`open-sse/utils/typeChecks.js`)
arrives through the closure, exactly where the copied worker resolves it.

The test then proves that the fixture is closed and not merely present:

- the copied worker and its dependency exist, with unchanged bytes and mode;
- the copied worker resolves its dependency to the fixture's own copy and not
  to the source tree file, whatever the fixture location is;
- every file in the fixture is a regular file inside the fixture, and no copied
  file carries a source-tree path;
- the copied worker executes on its own over the fixture and returns the
  expected nonce;
- the packaged runtime lookup that the solver prefers resolves to the copied
  worker and not to the source tree.
