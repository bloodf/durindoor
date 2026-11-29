# #5393 passkey browser dependency

Frozen 9router #5393 declares `@simplewebauthn/browser` `^14.0.0` next to `@simplewebauthn/server` `^14.0.3`. This slice pins the browser package only. It does not add client imports, Auth services, settings, or install scripts.

## Locked dependency

Root `package.json` pins `@simplewebauthn/browser` at `14.0.0`. `@simplewebauthn/server` stays `14.1.0`. Root `typescript` stays `6.0.3`.

`14.0.0` is the only published 14.x release of `@simplewebauthn/browser` (npm `versions` ends at `14.0.0`; there is no `14.1.0`). It satisfies upstream `^14.0.0`. The exact pin matches the server package. The package has no runtime dependencies.

`pnpm-lock.yaml` lockfileVersion 9.0 records:

- `@simplewebauthn/browser@14.0.0` integrity `sha512-1odWVqeEBTl7lJ9zMKLEsmTlnyrDO5iRcTvfMKKk1WThUnp/i8JJdffdj2icP+tty159s4PgwE3BiMoEW9NFow==`
- snapshot `@simplewebauthn/browser@14.0.0: {}`
- `@simplewebauthn/server@14.1.0` integrity unchanged: `sha512-HPRRBR4Vzr45+RVvbmf6JuCfGdYYcSs4Pnnnp9YSY2IABa4JKnG+wxybczoB7rmdLCOMS/mbBa2ZL/Bcz58UlA==`

Published `esm/index.js` re-exports `startAuthentication` and `startRegistration`. Both take `{ optionsJSON }` from the matching server helpers (`generateAuthenticationOptions` and `generateRegistrationOptions`). That is the 14 browser API the login page and Passkeys card already call through the dynamic import seam.

## Verification

Dependency commit `8863957d3ecf06d60e7bde2514d131095b070bd0` on `orq/tp5znk/port-5393-passkey-browser-dependency-a1-l2`, parent `ca8351c814d1e0705b504e8b1f199bdaa7cff40d`. The frozen install ran on that clean commit. This report does not change `package.json` or `pnpm-lock.yaml`.

`pnpm add @simplewebauthn/browser@14.0.0 --lockfile-only --ignore-scripts` exited 0. The lockfile diff is the new importer entry, resolution, and empty snapshot: 8 insertions. `package.json` gained one dependency line. The unrelated `comment_better_sqlite3` escape was restored after pnpm rewrote it.

Private `HOME=/tmp/passkey-browser-5393/home`, `DATA_DIR=/tmp/passkey-browser-5393/data`, `TMPDIR=/tmp/passkey-browser-5393/tmp`, `XDG_CACHE_HOME=/tmp/passkey-browser-5393/cache`, `env -i`, 295 second ceiling:

```
pnpm install --frozen-lockfile --ignore-scripts
```

Exit 0. pnpm v12.18.0, Node v24.22.2. "Lockfile is up to date, resolution step is skipped". Packages: resolved 865, reused 864, downloaded 1, added 865, done in 1.3s. The install linked `@simplewebauthn/browser@14.0.0` and `@simplewebauthn/server@14.1.0`, and devDependency `typescript@6.0.3`. pnpm reported its store at `/home/cortexos/.local/share/t3-cortexos/.pnpm-store/v11`. Tracked files stayed clean.

From the repository root, ESM and CJS both resolve callable exports:

- `require.resolve("@simplewebauthn/browser")` -> `node_modules/.pnpm/@simplewebauthn+browser@14.0.0/node_modules/@simplewebauthn/browser/script/index.js`
- package version read from that install: `14.0.0`
- server package version read from its install: `14.1.0`
- `typeof startAuthentication` and `typeof startRegistration` are `function` on both the ESM import and `require("@simplewebauthn/browser")`
- calling each with an `{ optionsJSON }` argument throws `WebAuthn is not supported in this browser`

That throw is Node without a WebAuthn implementation. It shows the exported functions run. It is not a passkey ceremony.

## Still owed

Live browser and UI qualification stay with the UI unit: Chromium virtual authenticator, enrollment, login, and the dynamic `@simplewebauthn/browser` import seam. No production activation, public push, or account work is claimed here.
