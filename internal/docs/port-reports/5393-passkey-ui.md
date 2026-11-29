# Passkey UI source port 5393

Source: immutable 1fe586bb1cf35e1ed0cb2150a8ef7d1db040b21d..ad2f7f1313346ebf6d7e101f878c55e879fc1273.
Decisions 15 and 18 govern the fork adapters. Only seven released UI/test/report files change.
Login uses raw options and `{response}`, preserves safe-next/password/SSO, and continues required MFA through the existing `{code}` endpoint. Server success alone authorizes redirect.
Profile reuses Card, Input, Button and Modal. Manage passkeys explicitly loads the credential DTO. Mounting profile or switching unrelated settings causes no credential request or passkey alert.
The passkey entry validates list/mode/limit/reason fields, including the source's nullable reason. Missing old-server DTOs show an availability error and Retry within the card.
Enrollment sends currentPassword and optional mfaCode, then response and optional name. Rename/delete/mode preserve canonical paths and bodies. Only public credential metadata remains in state.
Sensitive fields clear on cancel/success. Cancellation, expiry, unsupported contexts, lockout, reauthentication, empty/limit states and protected deletion errors remain visible.
Browser imports run at ceremony time through literal `import("@simplewebauthn/browser")` expressions. The bundler resolves the pinned browser package installed by the separate dependency unit. Exported ceremony objects remain mockable in unit tests. No manifest changes in this slice.

Recovery evidence at base 12a153ebe01700187c0a4180bc17f5b087a2c697:
Restored UI from 96d1905ee01b218fe04f6a3c328fa00d2d7177a1 reproduced exactly three failures in the unchanged profile suites: undefined passkeys.map masked diagnostics-save and settings-recovery assertions.
Command: timeout 295 node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/port9r-profile-toggle-1825.test.js tests/unit/ui-production-profile.test.js tests/unit/v5-int-19-settings.test.js --maxWorkers=2.
Exit 1, 3 failed / 38 passed; raw command/SHA/assertions: /var/tmp/dd-orq.w1Mm1n/reproduce.log and sibling sha/exit files.
Initial dependency attempts failed before collection; corrected local dependency links, without changing selectors or repository manifests.
After the loading-boundary fix, the same three suites plus both passkey suites passed 59/59; /var/tmp/dd-orq.OGh5zq/tests.log.
Added mounted tests for no eager HTTP, malformed DTO/retry, pending entry loading and nullable source reason. Final committed-head scoped tests and lint are recorded in the worker handoff.
Anti-slop recovery: /var/tmp/dd-orq.4oAtxK/lint.log exited 1 on no-runtime-typeof in the reason guard. Replaced the representation guard with frozen source reason values null/override/sso/no-remote-passkey and corrected the literal fixture.
All checks use disposable private HOME/DATA_DIR/cache, stripped environment, timeout 295 and at most two test workers. HTTP and ceremonies are mocked.

Remaining: actual table 40/API/session/MFA/revocation coupling; real Chromium virtual-authenticator enrollment/login/MFA/rename/delete/revoked login and mode restrictions against disposable synthetic-origin data.
Project-end registration inventory, visual/mobile/accessibility/browser coverage remain required. No browser, app build, full suite, server or production account proof is claimed.

Collection recovery at 9764d893e184c4b2b6efb64845a5a03f8da0b542: gate exited 1 before tests because browser is absent from the actual manifest. Prior proof used another worktree dependency link and did not establish clean-install collection.
Reproduced without browser installed: /var/tmp/dd-orq.HG2VS7/tests.log; literal-import vite-ignore also failed at /var/tmp/dd-orq.dXNXEf/tests.log. Deferred module resolution restores the existing ceremony boundary without altering tests, selectors or manifests. Runtime dependency resolution and built-browser proof remain required.
Recovery proof with browser absent: five unchanged scoped suites passed 60/60, exit 0, /var/tmp/dd-orq.M3NUtx/tests.log. Scoped ESLint exited 0 with one existing warning; repository anti-slop passed 0 diagnostics, /var/tmp/dd-orq.GedMxF/lint.log. All commands retained private stripped environments and 295-second ceilings.


## Package-resolution completion, 2026-11-29

Base: `677be009ae` (full SHA below), after dependency proof `ec7d808f184e3be9fbd4bf8ed5cdfc5b3e70a825` and package pin `8863957d3ecf06d60e7bde2514d131095b070bd0`.
Retained candidate: `2587b72fd590686812cba55fa43e42b84a70eaf0`. Only its seven owned UI/test/report files were restored. The two opaque browser imports were replaced with literal imports; no `@vite-ignore`, resolution shim or test-only production branch remains. The panel still loads credentials only on explicit entry, contains malformed/old-server DTO errors, offers Retry, and leaves incumbent profile settings requests alone.

All five regression suite files are byte-identical to the retained candidate. Root, CLI and tests packages were installed here with `pnpm install --frozen-lockfile --ignore-scripts`, `pnpm -C cli install --frozen-lockfile --ignore-scripts` and `pnpm -C tests install --frozen-lockfile --ignore-scripts`, all exit 0. The recorded regression run followed all three installs. No dependencies from another worktree were linked. Manifests and lockfiles stayed unchanged.

Commands used `env -i` with only PATH and private HOME, DATA_DIR, XDG_CACHE_HOME and TMPDIR under `/var/tmp/passkey-ui-resolution`; each command had a 295-second ceiling. Evidence is local under `/var/tmp/passkey-ui-resolution/reports/`.

- Regression gate, exit 0: `node tests/node_modules/vitest/vitest.mjs run --config tests/vitest.config.js tests/unit/passkey-login-ui-5393.test.js tests/unit/passkey-management-ui-5393.test.js tests/unit/port9r-profile-toggle-1825.test.js tests/unit/ui-production-profile.test.js tests/unit/v5-int-19-settings.test.js --maxWorkers=2`. Five files, 60/60 tests passed. `tests.log` contains the complete output.
- Package resolution, exit 0: `node /var/tmp/passkey-ui-resolution/bundle.mjs`. Vite production build used both actual UI source entry files, the standard repository `@` alias, and JSX transformation. No browser package mock, externalization, special browser resolver, or development server was used. Output includes the real `@simplewebauthn/browser/esm/` modules in `assets/esm-BnlobYRE.js`; no unresolved browser import remains. `bundle.log` and `bundle-modules.json` record the result. The proof script uses write:false and is not a full Next.js application build. Third-party use-client directive warnings are present.
- Scoped ESLint, exit 0: `node node_modules/eslint/bin/eslint.js src/app/login/page.js src/app/login/LoginView.js 'src/app/(dashboard)/dashboard/profile/PasskeysCard.jsx' 'src/app/(dashboard)/dashboard/profile/SecuritySettingsSection.jsx'`. One existing react-hooks/set-state-in-effect warning, zero errors. See `lint.log`.
- Repository anti-slop, exit 0: `node scripts/build-anti-slop-plugin.mjs && node scripts/check-anti-slop.mjs`. Zero diagnostics. See `anti-slop.log`.
- `git diff --check` passed. No backend API/settings, manifest/lockfile or generated Storybook inventory changes. No baseline changes, production activation or public push.

Still pending: live WebAuthn enrollment/login/MFA/rename/delete/revocation and recovery ceremonies, real browser visual/mobile/accessibility qualification, and a full application/CLI build. No browser session, service, production account, full-inventory suite or full-build proof is claimed. These checks remain subject to the applicable browser/build approval limits and project-end gate.

### Exact source evidence

SHA-256 values cover the verified source and unchanged five suites. The report is committed with that source; commit identity is available from git history without embedding a self-referential report hash.

Base full SHA: `677be009ae9029250f581f2d731858fb1ab1237c`.

```text
78635ed41b5161105441649fc4e44f17f0d1cadbbf84ef17b13d24b9999dc811  src/app/login/page.js
77209fad29681a047fc52591d96b4d732b4041322075c5113e0ae915af9e13b9  src/app/login/LoginView.js
5cbb8d08c57a3be68bd480b0d5cc1c81bef3b38a0f0fb9450b17aa13712b0a40  src/app/(dashboard)/dashboard/profile/PasskeysCard.jsx
7ff7ccc7d0ab4ddb76506d5d1e7abc31a6d7a6f49b926c09219091286461f8d0  src/app/(dashboard)/dashboard/profile/SecuritySettingsSection.jsx
d36f5a3a680bc41e949facebd8e89f31fd61dedbab24a45f3133190f72cbef51  tests/unit/passkey-login-ui-5393.test.js
f8bf28ae32a76281400ef6a73ad2c9262caadf13c3a58d552f72d0be0e11734e  tests/unit/passkey-management-ui-5393.test.js
6a1923c4fe7e5c08ce3a8a5e2673bbcbb53cfa729f38ae67015d0d5d313c51e8  tests/unit/port9r-profile-toggle-1825.test.js
99d0ebc992526d87d3c016482c3eac1ab258711220ff412c0e93dfed06d03ba2  tests/unit/ui-production-profile.test.js
217472b067d6c53982f43117e811c00998919a7bf08bf60afd9ac20876ed4e1a  tests/unit/v5-int-19-settings.test.js
```

### Reproducible bundle proof

The local verification script is reproduced here. It does not change production code or package resolution.

```js
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
const root = process.cwd();
const require = createRequire(resolve(root, 'tests/package.json'));
const vitePath = require.resolve('vite', { paths: [dirname(require.resolve('vitest/package.json'))] });
const { build, transformWithOxc } = await import(vitePath);
const result = await build({
  configFile: false,
  root,
  resolve: { alias: { '@': resolve(root, 'src') } },
  plugins: [{ name: 'jsx-source', enforce: 'pre', async transform(code, id) {
    if (id.startsWith(resolve(root, 'src')) && /\.jsx?$/.test(id)) return transformWithOxc(code, id, { lang: 'jsx', jsx: { runtime: 'automatic' } });
  } }],
  build: { write: false, minify: false, rollupOptions: {
    input: { login: resolve(root, 'src/app/login/page.js'), profile: resolve(root, 'src/app/(dashboard)/dashboard/profile/PasskeysCard.jsx') },
    preserveEntrySignatures: 'strict'
  } }
});
const outputs = result.output;
const browser = outputs.filter(item => item.type === 'chunk' && Object.keys(item.modules).some(id => id.includes('@simplewebauthn/browser/esm/')));
if (!browser.length) throw new Error('Browser package implementation was not bundled');
if (outputs.some(item => item.type === 'chunk' && (item.imports.concat(item.dynamicImports)).includes('@simplewebauthn/browser'))) throw new Error('Unresolved browser import');
writeFileSync('/var/tmp/passkey-ui-resolution/reports/bundle-modules.json', JSON.stringify(outputs.filter(x => x.type === 'chunk').map(x => ({ fileName: x.fileName, imports: x.imports, dynamicImports: x.dynamicImports, modules: Object.keys(x.modules) })), null, 2));
console.log('PASS: both production UI entries bundled; browser implementation resolved into', browser.map(x => x.fileName));
```

### Verification artifact hashes

```text
9cc731c0da7b55b85317bab4623823219f83dc6051577b0428da543f89d40dfa  /var/tmp/passkey-ui-resolution/reports/install-root.log
b6ab4014e91c0c5fdec30248bd3173bb7d90bc907db3696b874a09873ba995ed  /var/tmp/passkey-ui-resolution/reports/install-cli.log
1a63341d6f482968a74ac1e0ceea8b5ccdb501898f0e47105845cc6ca23c1d4c  /var/tmp/passkey-ui-resolution/reports/install-tests.log
def35d408370ce9d88dac7882f85710d74b61b318cbe1856fabe630bea368c0e  /var/tmp/passkey-ui-resolution/reports/tests.log
739b6f2501ed3c10cb996e69e32d75aa786bcdcc6564961ed259f1986aac8a4e  /var/tmp/passkey-ui-resolution/reports/bundle.log
ac0385e9f95debbe2992d7311bea003067d3713114ac6e42c7a32fb5e2a5d3fe  /var/tmp/passkey-ui-resolution/reports/bundle-modules.json
12cd506a5e7155ab3bbf76a07b81fd0147a3d8544f0bd93e45ad1bd8c634ed9c  /var/tmp/passkey-ui-resolution/reports/lint.log
aa496fd3984049cfd73a82ac9a12509866dc22ab62f84ce92dfb115d2e4d0234  /var/tmp/passkey-ui-resolution/reports/anti-slop.log
```
