# Claude cache lifetime save focus

Base: `003cd48cf3e36905aa1a7f3e7d3db34e3fda2735`. Scope is the Token Saver caller, its new component regression file, and this report.

## Behavior and implementation

Chromium reproduced the original defect on the actual `TokenSaverClient` before editing. Focus started on 5 minutes. Native Space sent one `{"claudeCacheTtl":"5m"}` PATCH. Both while pending and after success, `document.activeElement.tagName` was `BODY`.

The caller now holds focus on the existing local container while its radios are natively disabled. A callback ref, keyed to the pending state, returns focus to the attempted duration only when that container still owns focus. Moving to another control, including moving there and subsequently blurring to body, prevents completion from reclaiming focus. The retry handler transfers focus before its focused button unmounts, using the same holder and completion check. It only transfers focus when the retry button owns it.

Native pending disabling, the synchronous per-field duplicate-write guard, initial loading behavior, accepted selection on failure, accessible radiogroup name and checked states, and the single-field PATCH remain intact. The group also exposes `aria-busy`. No global focus listener or shared SegmentedControl change was needed. The protected tests were unchanged. No baseline entries were added.

## Commands and results

All test, lint and browser runs used the credential-stripping Python runner supplied by the work order. It constructs a new environment instead of inheriting credentials, equivalent to `env -i`, with private HOME, DATA_DIR, TMPDIR, XDG directories, npm cache, pnpm store and pnpm home beneath a new mode-0700 `/var/tmp` directory. Each command has an outer 295-second ceiling with a five-second kill grace; payload ceilings are at most 300 seconds. No dependency was installed. Existing packages were linked into ignored local node_modules directories. Broken root and scoped dependency links were repaired locally, without changing shared packages or tracked manifests. Early runs still resolved Vite temporary/cache directories through the borrowed node_modules tree. Those runs are preparation evidence only. For the final combined evidence and lint, root and tests node_modules were local ignored link directories, with .vite, .vite-temp and .cache redirected to fresh private directories under /var/tmp. The final 18-test combined run passed with those redirects.

The command notation below makes the report independent of checkout and temporary directory names. `RUNNER` was the supplied control checkout's `.orq/orders/run-isolated-evidence.py`; `HARNESS` was a mode-0700 private directory under `/var/tmp` containing the exact browser source reproduced below. Run from the candidate repository root.

```sh
BASE=003cd48cf3e36905aa1a7f3e7d3db34e3fda2735
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/claude-cache-ttl-save-focus.test.js unit/claude-cache-ttl-control.test.js unit/claude-cache-ttl-keyboard.test.js unit/segmented-control-disabled-selection.test.js --maxWorkers=2'
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- 'NODE_PATH="$PWD/node_modules" timeout 290 node node_modules/eslint/bin/eslint.js "src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx" tests/unit/claude-cache-ttl-save-focus.test.js'
# HARNESS is a private directory, not a committed artifact path.
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- "timeout 290 node '$HARNESS/browser.cjs' --before"
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- "timeout 290 node '$HARNESS/browser.cjs'"
```

The `--before` invocation ran before the product edit. It reproduces and logs focus loss instead of asserting the fixed behavior. The final invocation asserts the fixed behavior.

- Combined evidence: exit 0, four files, 18 tests. Ten new component cases cover loading, success/failure, keyboard continuation, duplicate activation, leaving during save, leaving then blurring before completion, retry failure, retry success, quickly settled retries and leaving during retry.
- Scoped oxlint: `timeout 290 node node_modules/oxlint/bin/oxlint -c .oxlintrc.json --quiet "src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx" tests/unit/claude-cache-ttl-save-focus.test.js`, through the same isolated runner, exit 0, zero warnings/errors. Repository oxlint configuration selected one source file; tests are excluded by that configuration. The tracked prebuilt plugin was used without regeneration.
- Scoped ESLint: exit 0, zero errors, one existing warning on the Caveman locale effect's missing `saveSetting` dependency. No new hook warning.
- Documentation integrity and whitespace: `timeout 290 node scripts/check-docs.mjs && git diff --check`, through the same isolated runner, exit 0.
- Final isolated Chromium: exit 0, version `153.0.8010.12`. Pending focus was the local `DIV`; successful completion focused the 5 minutes `BUTTON` with role radio. Retry success focused the 1 hour radio.

The browser asserted native Space, Enter and ArrowRight behavior; one outstanding write despite extra Space/ArrowRight while pending; failure retaining the accepted selection; keyboard continuation after success/failure; Tab away during save; focus on the RTK switch during a failed save; leaving during a failed retry; and another keyboard retry succeeding. All seven PATCH bodies contained only `claudeCacheTtl`. The fixture retained `customPrompt: "keep this"` and `rtkEnabled: true`.

### Failed commands and preparation limits

The initial supplied runner invocation without `ORQ_BASE_SHA` failed before launching evidence, with `isolated-evidence: AI-attributed unit commit(s): d7ad9d883fff, cd37572a17aa, 3f0b7512cf4f, 3cd0ca0fb00b`. Those commits were inherited. Setting the audit base to this unit's starting HEAD limits its identity check to this unit. No inherited history was rewritten.

The first browser command, the same `--before` payload above, failed with `Cannot find module 'playwright'`. After using the installed package directly it failed bundling JSX in `.js` files and resolving the unrelated MotionIcon catalog. The final harness sets the JSX loader and replaces MotionIcon with a null component, just as the component tests do. It uses an `os` shim and a process banner for browser execution.

The first combined evidence command, exactly the combined payload above, failed with two empty suites: `Failed to resolve import "@dnd-kit/core"` from `DashboardCanvas.jsx`. The new five focus tests and four SegmentedControl tests passed in that attempt. Repairing the ignored scoped package links allowed all four suites to collect; the final expanded run passed 18 tests.

The first lint payload, `timeout 290 node node_modules/eslint/bin/eslint.js "src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx" tests/unit/claude-cache-ttl-save-focus.test.js`, exited 2 with `Cannot find module 'next/dist/compiled/babel/eslint-parser'`. Trying `node --preserve-symlinks` on that payload exited 2 with `Cannot find module '@eslint/config-helpers'`. The final command above uses the local node_modules directory as NODE_PATH and passes without modifying dependencies. The preserve-symlinks failure was repeated once to read its output. A focused ten-test run covering quickly settled retries also passed before the final combined run.

The successful bundle emitted existing duplicate `preserveCacheControl` key warnings and an `import.meta`/IIFE warning. Neither caused a page error; the harness asserts zero page errors.

## Browser isolation and limits

The source below bundles the actual caller and its existing SegmentedControl. It uses installed esbuild and Playwright. All browser URLs are intercepted on `http://fixture.invalid`; requests to any other origin fail. Settings and status responses are fixtures, PATCHes are held until the probe releases them, and EventSource is inert. No application server, real database, production listener or provider is used. Chromium uses a disposable profile under the runner's TMPDIR. Screenshots and raw logs remain private and are not linked here. The final unstyled screenshot was inspected.

This proves browser focus behavior on the isolated actual component, not the Next.js endpoint, authentication, durable persistence, styling, focus-ring appearance, assistive technology output, full CI, global UI acceptance or live providers. Tailwind and icon fonts are absent. The existing loading UI is covered by the component regression. No full-CI claim is made.

## Gate follow-up: Headroom mock compatibility

The gate rejected `94863b7d8366fb8f4c7dee627b4fb5a464b0a3df`: all six cases in `token-saver-headroom-enabled-state.test.js` failed at the newly imported `useLayoutEffect`. That test invokes the component directly using mocked `useState`, `useRef`, `useEffect` and `useCallback`; spreading actual React left `useLayoutEffect` unmocked. The failure was `TypeError: Cannot read properties of null (reading 'useLayoutEffect')`, preceded by React's invalid-hook-call warning. This was a coverage gap in the first unit's four-file evidence, not a failure of its Chromium focus assertions.

Reproduction, through the same private runner and ceilings, exited 1 with six failures:

```sh
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/token-saver-headroom-enabled-state.test.js --maxWorkers=2'
```

The correction replaces that effect with a memoized callback ref using the existing `useCallback` import. React attaches it after native disabled mutations, before paint, and its pending-state dependency triggers it on save transitions. The existing focus ownership checks, retry path and duplicate-write protection are unchanged. It performs no DOM work in the direct-render mock because that mock never attaches refs. No existing test or shared component was edited.

The expanded command exited 0: five files, 24 tests, including all six formerly failing Headroom cases and all ten focus regressions:

```sh
ORQ_BASE_SHA="$BASE" timeout --kill-after=5 295 python3 "$RUNNER" -- 'cd tests && timeout 300 node node_modules/vitest/vitest.mjs run unit/claude-cache-ttl-save-focus.test.js unit/claude-cache-ttl-control.test.js unit/claude-cache-ttl-keyboard.test.js unit/segmented-control-disabled-selection.test.js unit/token-saver-headroom-enabled-state.test.js --maxWorkers=2'
```

The exact original four-file command was also rerun: 18 tests passed. The same isolated Chromium probe passed on the callback-ref implementation, including retry and leaving during save/retry, on Chromium `153.0.8010.12`. Pending focus was the local DIV; completion returned to the attempted radio only when the holder retained focus. Scoped ESLint, scoped oxlint, documentation integrity and whitespace checks passed again, with the same existing ESLint dependency warning. Package-local Vite caches were redirected to fresh private `/var/tmp` directories for the final four-file run. No full-CI or broader gate claim is made.

## Portable browser probe

Save this block as `browser.cjs` in a private directory. Set `RUNNER` and `HARNESS` for the commands above. The runner supplies `V5_CHROMIUM_EXECUTABLE`; on another machine point that variable to its existing Chromium executable in the runner's explicit environment. Installed dependencies must be present. No download is necessary.

```js
const fs = require('fs');
const path = require('path');
const {createRequire}=require('module');
const repo=process.cwd(), req=createRequire(path.join(repo,'package.json'));
const esbuild=req('./node_modules/.pnpm/'+fs.readdirSync(path.join(repo,'node_modules/.pnpm')).find(name=>name.startsWith('esbuild@'))+'/node_modules/esbuild');
const {chromium}=req('./node_modules/.pnpm/playwright@1.63.0/node_modules/playwright');
(async()=>{
 const output=path.join(process.env.TMPDIR,'ttl-bundle.js');
 await esbuild.build({stdin:{contents:`import React from 'react'; import {createRoot} from 'react-dom/client'; import Client from ${JSON.stringify(path.join(repo,'src/app/(dashboard)/dashboard/token-saver/TokenSaverClient.jsx'))}; window.EventSource=class {close(){}}; createRoot(document.getElementById('root')).render(<Client view="settings" v5 />);`,resolveDir:repo,loader:'jsx'},bundle:true,loader:{'.js':'jsx'},outfile:output,platform:'browser',jsx:'automatic',banner:{js:'window.process={env:{}};'},plugins:[{name:'os-shim',setup(b){b.onResolve({filter:/MotionIcon\.jsx$/},()=>({path:'motion',namespace:'motion'}));b.onLoad({filter:/.*/,namespace:'motion'},()=>({contents:'export default function MotionIcon(){return null}'}));b.onResolve({filter:/^os$/},()=>({path:'os',namespace:'shim'}));b.onLoad({filter:/.*/,namespace:'shim'},()=>({contents:'export const platform=()=>"linux"; export const arch=()=>"x64";'}));}}]});
 const browser=await chromium.launch({executablePath:process.env.V5_CHROMIUM_EXECUTABLE,headless:true});
 const context=await browser.newContext(); const page=await context.newPage();
 let held, writes=[], stored={rtkEnabled:true,customPrompt:'keep this'}, failures=0;
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!=='http://fixture.invalid')throw Error('unexpected network '+u.origin);let body={};if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/bundle.js"></script>'});if(u.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(output,'utf8')});if(u.pathname==='/api/settings'){if(route.request().method()==='PATCH'){writes.push(route.request().postDataJSON());held=route;return;}body=stored;}if(u.pathname.includes('headroom/status'))body={installed:false,running:false,localUrl:true};if(u.pathname.includes('headroom/extras'))body={installed:false,extras:{}};if(u.pathname.includes('pxpipe/status'))body={installed:true,running:true};return route.fulfill({json:body});});
 page.on('pageerror',e=>{console.error('PAGE ERROR',e.message);failures++;});
 const group=page.getByRole('radiogroup',{name:'Claude prompt cache lifetime'}), radio=n=>group.getByRole('radio',{name:n,exact:true});
 const focus=()=>page.evaluate(()=>({tag:document.activeElement.tagName,text:document.activeElement.textContent.slice(0,100),role:document.activeElement.getAttribute('role')}));
 const waitPatch=async n=>{for(let i=0;i<100&&writes.length<n;i++)await page.waitForTimeout(10);if(writes.length!==n)throw Error('PATCH count '+writes.length);};
 const finish=async(ok)=>{let r=held;held=null;if(ok)Object.assign(stored,writes.at(-1));await r.fulfill({status:ok?200:503,json:ok?{success:true}:{error:'Storage unavailable'}});await page.getByText(ok?'Claude cache lifetime: Saved':'Claude cache lifetime: Not saved. Storage unavailable',{exact:true}).waitFor();};
 await page.goto('http://fixture.invalid/');await group.waitFor();await radio('5 minutes').focus();await page.keyboard.press('Space');await waitPatch(1);console.log('pending',await focus());await page.keyboard.press('Space');await page.keyboard.press('ArrowRight');if(writes.length!==1)throw Error('duplicate write');await finish(true);console.log('success',await focus());
 if(process.argv.includes('--before')){await browser.close();return;}
 const assert=require('assert/strict');assert.equal((await focus()).text,'5 minutes');await page.keyboard.press('ArrowRight');await waitPatch(2);await finish(false);assert.equal((await focus()).text,'1 hour');assert.equal(await radio('5 minutes').getAttribute('aria-checked'),'true');
 await page.keyboard.press('Enter');await waitPatch(3);await finish(true);assert.equal((await focus()).text,'1 hour');
 await radio('5 minutes').focus();await page.keyboard.press('Space');await waitPatch(4);await page.keyboard.press('Tab');const away=await focus();assert.notEqual(away.role,'radio');await finish(true);assert.deepEqual(await focus(),away);
 await radio('1 hour').focus();await page.keyboard.press('Space');await waitPatch(5);await page.getByRole('switch',{name:'Enable RTK'}).focus();const other=await focus();await finish(false);assert.deepEqual(await focus(),other);
 await page.getByRole('button',{name:'Retry Claude cache lifetime'}).focus();await page.keyboard.press('Enter');await waitPatch(6);await page.getByRole('switch',{name:'Enable RTK'}).focus();const retryAway=await focus();await finish(false);assert.deepEqual(await focus(),retryAway);await page.getByRole('button',{name:'Retry Claude cache lifetime'}).focus();await page.keyboard.press('Enter');await waitPatch(7);await finish(true);console.log('retry',await focus());assert.equal((await focus()).text,'1 hour');
 assert.deepEqual(writes,[{claudeCacheTtl:'5m'},{claudeCacheTtl:'1h'},{claudeCacheTtl:'1h'},{claudeCacheTtl:'5m'},{claudeCacheTtl:'1h'},{claudeCacheTtl:'1h'},{claudeCacheTtl:'1h'}]);assert.equal(stored.customPrompt,'keep this');assert.equal(stored.rtkEnabled,true);assert.equal(failures,0);await page.screenshot({path:path.join(process.env.TMPDIR,'focus.png')});console.log('SCREENSHOT',path.join(process.env.TMPDIR,'focus.png'));console.log('PASS focus success/failure/retry and no steal',await browser.version());await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
```
