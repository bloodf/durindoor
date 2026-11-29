# DurinDoor cookie capture extension

A small Manifest V3 extension that hands one signed-in provider session from your browser to your own DurinDoor dashboard. It implements the client side of the [provider cookie import contract](../../src/lib/providers/cookieImport/README.md). It is opt-in and one shot: nothing runs until you open its popup on a supported provider tab, paste a pairing and confirm.

Supported: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, Arena, ChatPlayground, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Poe Web, v0 Vercel Web, Inner.ai Web, Venice Web, Veo AI Free Web, TinyCMS Web and DeepSeek Web. The list and the approved cookie names (and, for TinyCMS, DeepSeek and Z.ai, the one localStorage item) are compiled into `providers.js` and checked against the dashboard contract by a unit test.

## What it will and will not do

| Rule | How it is kept |
| --- | --- |
| User initiated | Popup only. No service worker, content script, alarm or message listener, so nothing can run in the background. |
| Supported tab | The active tab's origin must equal the provider origin from the built-in table. |
| Explicit confirmation | The popup shows provider, provider site, dashboard origin, target and cookie names. The Send button stays disabled until you tick a checkbox naming the provider site and the dashboard. `runCapture` refuses anything that does not equal what was shown. |
| Narrow, temporary permissions | The manifest has no `host_permissions`. Cookie access (`cookies`), script injection (`scripting`, only for a localStorage provider) and the two host patterns, the provider site and the paired dashboard, are optional and requested only when you click Send. After the run the extension removes whatever that run was granted. A grant you made earlier is neither requested again nor removed. |
| Only allowed cookies | One `cookies.get` per approved name, inside the cookie store that owns the tab. The sole exception is one bounded Veo hashed-family enumeration (see below). A pairing can only narrow the built-in list. Insecure cookies and cookies from another domain are dropped. Chunks: every exact name `.0`…`.15` plus a `.16` overflow check, whether or not the whole cookie is present, and a chunk after a gap or at `.16` stops the capture with nothing sent. A whole cookie does not make a broken chunk set safe: the stored NextAuth cookie (ChatGPT, Perplexity) uses the chunks and drops the whole copy whenever any chunk exists. Arena's chunks are read the way its server reads them, from `.0` up to the first gap, with the `.16` check once `.0`…`.15` are all present. When the whole cookie and sixteen chunks together pass the 16-cookie limit, the superseded whole copy is left out instead of the last chunk. A set that still does not fit the 16-cookie or 32 KiB limit is refused before anything is sent. A missing last chunk with nothing after it cannot be detected. |
| Only allowed localStorage items | Only for a provider whose built-in entry names `localStorageKeys` (TinyCMS `app-config-uuid`, DeepSeek Web `userToken`, Z.ai Web `token`). The optional `scripting` permission and the provider host are requested at Send, and one `chrome.scripting.executeScript` runs `readLocalStorageItems` in the confirmed tab's top frame. It calls `getItem` for the built-in names only and writes nothing. The reader gets the confirmed provider origin and returns nothing unless the page's `location.origin` matches it exactly; the tab URL is also checked just before and just after the injection, and a navigation away stops the run with nothing sent. The pairing must name every built-in item. |
| Only the paired dashboard | One `POST` to the pairing's `importUrl`, which must be HTTPS (or `http` to `localhost`, `127.0.0.1`, `[::1]`) with the exact path `/api/providers/cookie-import`. No credentials, cookies or redirects are followed. |
| No retry | A denied permission, expired pairing or any server answer stops with a fixed message. You must create a new pairing and click again. The secret is wiped from memory once it has been sent. |
| No persistence, telemetry or logging | No `storage` permission, no `console` calls, no other network request. Cookie values and the pairing secret exist only in memory for the length of one run. |

## Install

The extension has no build step.

**Load unpacked** (simplest): open `chrome://extensions`, turn on Developer mode, choose Load unpacked and select this directory, `extensions/provider-cookie-capture`.

**From a package**: build the reproducible zip, unpack it somewhere you keep, and load that folder the same way.

```bash
node scripts/package-cookie-extension.mjs --check
# writes extensions/provider-cookie-capture/dist/durindoor-cookie-capture-<version>.zip and .sha256
```

The zip is deterministic (sorted files, no compression, fixed timestamps), so the same sources always give the same SHA-256. `--check` builds twice and fails if they differ. `--out <dir>` changes the output folder. Compare the printed checksum with the `.sha256` file before sharing a package.

## Use

1. In the dashboard as an operator, create a pairing with `POST /api/providers/cookie-import/pairing` (see [Management API](../../docs/reference/management-api.mdx)). The secret is shown once and lasts two minutes.
2. Sign in to the provider in a tab and keep that tab active.
3. Open the extension, paste the whole pairing response (or its `pairing` object) and choose **Review**.
4. Check the provider and dashboard, tick the confirmation and choose **Send cookies**. The browser asks for permission for the two origins; allow it.
5. Run **Validate** on the connection in the dashboard. The import checks only the shape of the cookies.

If the dashboard rejects the pairing, or anything fails after the request went out, create a new pairing. Cancel discards the pairing and aborts an in-flight request.

Three providers need a specific tab or note:

- **Inner.ai Web** (`https://app.innerai.com`, cookie `token`, which may be scoped to `.innerai.com`). The extension never reads or sends an account email. An optional email is typed in the dashboard dialog before the pairing is created; the server keeps it with that pairing and appends it to the stored token. The import route refuses a body that carries `accountEmail`, so a capture cannot add or change it.
- **Venice Web** (`https://clerk.venice.ai`, cookie `__client`). Sign in at `https://venice.ai`, then open `https://clerk.venice.ai` itself in the active tab and send from there. A `venice.ai` tab is refused, and only the Clerk origin and the dashboard are requested.
- **Veo AI Free Web** (`https://veoaifree.com`): Veo uses one bounded cookie enumeration for the confirmed provider URL and tab store. At most 64 entries are accepted. Names are matched before values are read; exactly one secure, unexpired `wordpress_logged_in_<32 lowercase hex>` member in that store is required. Arbitrary valid md5 hashes are supported. Other providers retain exact-name reads. The session is optional.


## Limits

- Chromium browsers with Manifest V3 only. It has not been run in a real browser; the tests drive mocked `chrome.*` and `fetch` only.
- The dashboard origin cannot be known in advance, so the manifest lists `https://*/*` and loopback `http` patterns as *optional*. The code requests only the paired dashboard host, and removes the grant afterwards. Chrome host patterns ignore ports, so a grant for a host covers every port on it until it is removed. The `http://[::1]/*` pattern relies on the browser accepting IPv6 literals; use `localhost` otherwise.
- The pairing store is per DurinDoor process; run one process behind the address the extension uses.

## Tests

`tests/unit/provider-cookie-capture-extension.test.js`.

If cookie access is revoked after Review or a cookie read fails, Send reports permission denial without sending cookies. You can retry from the review screen or cancel to discard the pairing.
