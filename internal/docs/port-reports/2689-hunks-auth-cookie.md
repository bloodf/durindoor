# Corrected semantic conclusions

Current authority: [2689-hunk-adjudication](2689-hunk-adjudication.md) and its JSON. Hunk labels below follow that map. Raw census remains evidence-only. Historical source snippets/suite hints do not independently qualify behavior; main absence is not justified removal. Candidate remains GATING.

# #2689 auth-cookie frozen hunk ledger

Frozen: `8f4fc37ee778aeb99f59e450de5ff932e95dae1b`
Gating candidate: `22e408d7d63ce171613cd259da79aff7e6bd741c`
Third comparison: main `c0ab5d52df1a4c9f8cf2bfa26c16cbe0ac845492`

Candidate presence is not a mainlanded claim. The older 714 unchanged / 65 changed inventory predates the reconciled `22e408d` candidate and does not describe this 82-path partition. This group compares 20 assigned paths and includes source/candidate/main blob identity per hunk. `main.lineSpan` deliberately records no mapped span: an exact current-main hunk mapping is not established by file presence. Patch hashes are SHA-256 of each zero-context diff hunk.

Every hunk preserves its exact patch and spans. Suite/provenance hints below are historical only; exact assertion witnesses and current reasons are in the adjudication JSON. No tests were executed.

## docs/providers/cookie-capture-extension.mdx#1

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: The DurinDoor Cookie Capture extension sends approved cookies from a signed-in browser tab to your own dashboard after you review and confirm the transfer. It supports **ChatGPT Web**, **ChatGPT Web Codex**, **Claude Web**, **Gemini Web**, **Doubao Web**, **Z.ai Web**, **Arena**, **ChatPlayground**, **Perplexity Web**, **Grok Web**, **Muse Spark Web**, **Tencent Yuanbao Web**, **PromptQL**, **Notion AI Web**, **NoTrack Web**, **Tencent AI Studio Web**, **Blackbox Web**, **Conol Web**, **Poe Web*

- Source: `829ca5a9d104268fa0d9c5d2646b8449cb399dc9` lines {'start': 6, 'count': 1}
- Candidate: `fced59e2264ea19a9305aa42206b6d5af70317a0` lines {'start': 6, 'count': 1}
- Main blob: `0c1785cf0ae2f74755c64b181c0ff1f9529f0815`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `0ee16da91a0a2150a4402c22f8938d2d2f1c0ec6c30d5dd975697dd45c6c05a6`

```diff
@@ -6 +6 @@ description: Install and use the opt-in extension to import a supported browser
-The DurinDoor Cookie Capture extension sends approved cookies from a signed-in browser tab to your own dashboard after you review and confirm the transfer. It supports **ChatGPT Web**, **ChatGPT Web Codex**, **Claude Web**, **Gemini Web**, **Doubao Web**, **Z.ai Web**, **MaxAI**, **Arena**, **ChatPlayground**, **Perplexity Web**, **Grok Web**, **Muse Spark Web**, **Tencent Yuanbao Web**, **PromptQL**, **Notion AI Web**, **NoTrack Web**, **Tencent AI Studio Web**, **Blackbox Web**, **Conol Web**, **Poe Web**, **v0 Vercel Web**, **Inner.ai Web**, **Venice Web**, **Veo AI Free Web**, **TinyCMS Web** and **DeepSeek Web**. For TinyCMS Web it reads the `app-config-uuid` local storage value instead of a cookie, and for DeepSeek Web the `userToken` local storage value. Other providers, including HuggingChat, are not supported by the extension. Importing a session does not add a missing provider executor; Muse Spark Web chat requests currently return `provider_port_pending`.
+The DurinDoor Cookie Capture extension sends approved cookies from a signed-in browser tab to your own dashboard after you review and confirm the transfer. It supports **ChatGPT Web**, **ChatGPT Web Codex**, **Claude Web**, **Gemini Web**, **Doubao Web**, **Z.ai Web**, **Arena**, **ChatPlayground**, **Perplexity Web**, **Grok Web**, **Muse Spark Web**, **Tencent Yuanbao Web**, **PromptQL**, **Notion AI Web**, **NoTrack Web**, **Tencent AI Studio Web**, **Blackbox Web**, **Conol Web**, **Poe Web**, **v0 Vercel Web**, **Inner.ai Web**, **Venice Web**, **Veo AI Free Web**, **TinyCMS Web** and **DeepSeek Web**. For TinyCMS Web it reads the `app-config-uuid` local storage value instead of a cookie, for DeepSeek Web the `userToken` local storage value, and for Z.ai Web the `token` local storage value. Other providers, including MaxAI and HuggingChat, are not supported by the extension. No source names MaxAI's site cookies, so paste its session in the dashboard instead. Importing a session does not add a missing provider executor; Muse Spark Web chat requests currently return `provider_port_pending`.
```

## docs/providers/web-cookie.mdx#1

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: For **Grok Web** (`grok-web`), **Perplexity Web** (`perplexity-web`), **ChatGPT Web** (`chatgpt-web`), **HuggingChat** (`huggingchat`), and **Muse Spark Web** (`muse-spark-web`), the Add dialog offers **Sign in in-page** alongside manual cookie paste. Claude Web, Doubao Web, ChatGPT Web Codex and Gemini Web declare the same sign-in profile; Google single sign-on rarely completes in an embedded page, so use import or the extension for Gemini Web.; For **Grok Web** (`grok-web`), **Perplexity Web**

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 16, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 16, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `03d2c62a6b8523c4ec66f5c74222ccea2070b5292f5376ee35b0a90d101899c0`

```diff
@@ -16 +16 @@ A session cookie is a full login for that account. Anyone who can send requests
-For **Grok Web** (`grok-web`), **Perplexity Web** (`perplexity-web`), **ChatGPT Web** (`chatgpt-web`), **HuggingChat** (`huggingchat`), and **Muse Spark Web** (`muse-spark-web`), the Add dialog offers **Sign in in-page** alongside manual cookie paste. Claude Web, Doubao Web, Z.ai Web, ChatGPT Web Codex and Gemini Web declare the same sign-in profile; Google single sign-on rarely completes in an embedded page, so use import or the extension for Gemini Web.
+For **Grok Web** (`grok-web`), **Perplexity Web** (`perplexity-web`), **ChatGPT Web** (`chatgpt-web`), **HuggingChat** (`huggingchat`), and **Muse Spark Web** (`muse-spark-web`), the Add dialog offers **Sign in in-page** alongside manual cookie paste. Claude Web, Doubao Web, ChatGPT Web Codex and Gemini Web declare the same sign-in profile; Google single sign-on rarely completes in an embedded page, so use import or the extension for Gemini Web.
```

## docs/providers/web-cookie.mdx#2

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Grok Web | `grok-web` | `sso` value/header; dashboard import and the browser extension also keep the optional `sso-rw` cookie when present. In-page login. Runnable. |; | Grok Web | `grok-web` | `sso` value/header; dashboard import, browser extension, and in-page login. Runnable. |

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 61, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 61, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `d2475dca24fc69de630c53ebe747306535304db643f5aa73a450d5aa8eb2981a`

```diff
@@ -61 +61 @@ The field is plain text, not a password field, so the cookie is visible on scree
-| Grok Web | `grok-web` | `sso` value/header; dashboard import, browser extension, and in-page login. Runnable. |
+| Grok Web | `grok-web` | `sso` value/header; dashboard import and the browser extension also keep the optional `sso-rw` cookie when present. In-page login. Runnable. |
```

## docs/providers/web-cookie.mdx#3

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Claude Web | `claude-web` | `sessionKey` cookie or full header from claude.ai; dashboard import and the extension also keep the optional `lastActiveOrg` cookie. In-page login. Runnable; see [Claude Web](../../../docs/providers/claude-web.mdx). |; | Claude Web | `claude-web` | `sessionKey` cookie or full header from claude.ai; dashboard import, extension and in-page login. Runnable; see [Claude Web](../../../docs/providers/claude-web.mdx). |

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 73, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 73, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `4a3bc5db4827c07ca44aab8a29a89e978c368fb1c7245cf4f85a32047ecb6f92`

```diff
@@ -73 +73 @@ The field is plain text, not a password field, so the cookie is visible on scree
-| Claude Web | `claude-web` | `sessionKey` cookie or full header from claude.ai; dashboard import, extension and in-page login. Runnable; see [Claude Web](./claude-web.mdx). |
+| Claude Web | `claude-web` | `sessionKey` cookie or full header from claude.ai; dashboard import and the extension also keep the optional `lastActiveOrg` cookie. In-page login. Runnable; see [Claude Web](./claude-web.mdx). |
```

## docs/providers/web-cookie.mdx#4

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Z.ai Web | `zai-web` | `token` Local Storage item from chat.z.ai (no cookie); dashboard import, extension or pasted value. Each request needs a CAPTCHA proof; see [Z.ai Web](../../../docs/providers/zai-web.mdx). |; | Z.ai Web | `zai-web` | `token` cookie from chat.z.ai; dashboard import, extension and in-page login. Runnable; see [Z.ai Web](../../../docs/providers/zai-web.mdx). |

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 77, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 77, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `756de15838062eaa66b50c66affe6e35351272f5b11022e4ce1d5b78c95ad74f`

```diff
@@ -77 +77 @@ The field is plain text, not a password field, so the cookie is visible on scree
-| Z.ai Web | `zai-web` | `token` cookie from chat.z.ai; dashboard import, extension and in-page login. Runnable; see [Z.ai Web](./zai-web.mdx). |
+| Z.ai Web | `zai-web` | `token` Local Storage item from chat.z.ai (no cookie); dashboard import, extension or pasted value. Each request needs a CAPTCHA proof; see [Z.ai Web](./zai-web.mdx). |
```

## docs/providers/web-cookie.mdx#5

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | MaxAI | `maxai` | A pasted session object with access token, device ID, user ID and optional refresh token, renewed before expiry. The legacy `access_token`, `device_id`, `user_id` Cookie header also works through dashboard import. No extension capture. See [MaxAI](../../../docs/providers/maxai.mdx). |; | MaxAI | `maxai` | `access_token`, `device_id` and `user_id` from www.maxai.co; dashboard import and extension. Runnable; see [MaxAI](../../../docs/providers/maxai.mdx). |

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 79, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 79, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `54e482d337937a971e64273c1cdec56df3ed082dee6cbaea7abd412024467725`

```diff
@@ -79 +79 @@ The field is plain text, not a password field, so the cookie is visible on scree
-| MaxAI | `maxai` | `access_token`, `device_id` and `user_id` from www.maxai.co; dashboard import and extension. Runnable; see [MaxAI](./maxai.mdx). |
+| MaxAI | `maxai` | A pasted session object with access token, device ID, user ID and optional refresh token, renewed before expiry. The legacy `access_token`, `device_id`, `user_id` Cookie header also works through dashboard import. No extension capture. See [MaxAI](./maxai.mdx). |
```

## docs/providers/web-cookie.mdx#6

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, MaxAI, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web and Adapta Web offer **Import cookies** next to **Add Connection**. TinyCMS Web, DeepSeek Web and Z.ai Web offer the same button for their local storage value, with a pasted field instead of a Cookie header. You can also paste credentials in the add dial

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 107, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 107, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `ccf517c95d64288750b9be593f31fda9ae9aba483fb5cf98630865df7a915835`

```diff
@@ -107 +107 @@ HuggingChat and Muse Spark Web dispatch only when **Allow session dispatch** is
-ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, MaxAI, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web and Adapta Web offer **Import cookies** next to **Add Connection**. TinyCMS Web and DeepSeek Web offer the same button for their local storage value, with a pasted field instead of a Cookie header. You can also paste credentials in the add dialog.
+ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, MaxAI, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web and Adapta Web offer **Import cookies** next to **Add Connection**. TinyCMS Web, DeepSeek Web and Z.ai Web offer the same button for their local storage value, with a pasted field instead of a Cookie header. You can also paste credentials in the add dialog.
```

## docs/providers/web-cookie.mdx#7

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: A browser extension can send a signed-in session to DurinDoor instead of you pasting it. It works for ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, Poe Web, v0 Vercel Web, Inner.ai Web and Venice Web, plus the optional signed-in session of [Veo AI Free Web](../../../docs/providers/veoaifree-web.md), and reads three local stora

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 129, 'count': 1}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 129, 'count': 1}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `36f42d27a78d3e4491b697e6320fe7e772266a9ab120e8ecb6608a5c3c802e9b`

```diff
@@ -129 +129 @@ See the dedicated [cookie capture extension guide](./cookie-capture-extension.md
-A browser extension can send a signed-in session to DurinDoor instead of you pasting it. It works for ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, MaxAI, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, Poe Web, v0 Vercel Web, Inner.ai Web and Venice Web, plus the optional signed-in session of [Veo AI Free Web](./veoaifree-web.md), and reads two local storage values: TinyCMS Web's `app-config-uuid` and DeepSeek Web's `userToken`. For both it runs one read-only script in the confirmed tab and only on the provider's exact origin. Inner.ai Web's optional account email is typed in the dashboard and bound to the pairing by the server; the extension never reads it. Venice Web is captured from a `https://clerk.venice.ai` tab after you sign in at venice.ai. Adapta Web supports dashboard import from the Clerk origin. HuggingChat uses its existing full-header sign-in or manual paste.
+A browser extension can send a signed-in session to DurinDoor instead of you pasting it. It works for ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Arena, ChatPlayground, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, Poe Web, v0 Vercel Web, Inner.ai Web and Venice Web, plus the optional signed-in session of [Veo AI Free Web](./veoaifree-web.md), and reads three local storage values: TinyCMS Web's `app-config-uuid`, DeepSeek Web's `userToken` and Z.ai Web's `token`. For each it runs one read-only script in the confirmed tab and only on the provider's exact origin. Inner.ai Web's optional account email is typed in the dashboard and bound to the pairing by the server; the extension never reads it. Venice Web is captured from a `https://clerk.venice.ai` tab after you sign in at venice.ai. Adapta Web supports dashboard import from the Clerk origin. MaxAI is not captured: no source names its site cookies. HuggingChat uses its existing full-header sign-in or manual paste.
```

## docs/providers/web-cookie.mdx#8

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: When a connection uses an outbound proxy and its provider's probe runs behind the URL guard (Claude Web, for example), **Test Connection** cannot send that probe: the guard refuses it before anything leaves DurinDoor, because a proxy would bypass its address check. The result is shown as skipped and unverified, and the connection's saved status and error are left unchanged.;

- Source: `9c8be83837203425dcd6b7461ce5c2044d2e6fc1` lines {'start': 145, 'count': 0}
- Candidate: `8b6079b266124d967e4f67239bd8cd25b56fc557` lines {'start': 146, 'count': 2}
- Main blob: `f2673655bd1d606ad1888f336c0c51fc46a9bea9`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `9a9a8412e99df024797abbbc40ec444eab83b71a677e0f694b40c9f6b25d10e9`

```diff
@@ -145,0 +146,2 @@ To use it, create a pairing as an operator, sign in to the provider in a tab, op
+When a connection uses an outbound proxy and its provider's probe runs behind the URL guard (Claude Web, for example), **Test Connection** cannot send that probe: the guard refuses it before anything leaves DurinDoor, because a proxy would bypass its address check. The result is shown as skipped and unverified, and the connection's saved status and error are left unchanged.
+
```

## extensions/provider-cookie-capture/README.md#1

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: Supported: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, Arena, ChatPlayground, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Poe Web, v0 Vercel Web, Inner.ai Web, Venice Web, Veo AI Free Web, TinyCMS Web and DeepSeek Web. The list and the approved cookie names (and, for TinyCMS, DeepSeek and Z.ai, the one localStorage item) are compiled into `providers.js` and c

- Source: `a4797f478fa7e4ef3e1e3da59b306a28f1bf7130` lines {'start': 5, 'count': 1}
- Candidate: `2debfd1708d9fe82db60d662c3aba153421557d3` lines {'start': 5, 'count': 1}
- Main blob: `5e9f59d126b41cdeb53cf665eddba9f5f664ee4d`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `fe70606a2ec7de930e1579a67cf10e91adba903bfd0738528ffd41676bbda343`

```diff
@@ -5 +5 @@ A small Manifest V3 extension that hands one signed-in provider session from you
-Supported: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, MaxAI, Arena, ChatPlayground, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Poe Web, v0 Vercel Web, Inner.ai Web, Venice Web, Veo AI Free Web, TinyCMS Web and DeepSeek Web. The list and the approved cookie names (and, for TinyCMS and DeepSeek, the one localStorage item) are compiled into `providers.js` and checked against the dashboard contract by a unit test.
+Supported: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z.ai Web, Arena, ChatPlayground, Perplexity Web, Grok Web, Muse Spark Web, Tencent Yuanbao Web, PromptQL, Notion AI Web, NoTrack Web, Tencent AI Studio Web, Blackbox Web, Conol Web, Poe Web, v0 Vercel Web, Inner.ai Web, Venice Web, Veo AI Free Web, TinyCMS Web and DeepSeek Web. The list and the approved cookie names (and, for TinyCMS, DeepSeek and Z.ai, the one localStorage item) are compiled into `providers.js` and checked against the dashboard contract by a unit test.
```

## extensions/provider-cookie-capture/README.md#2

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Only allowed cookies | One `cookies.get` per approved name, inside the cookie store that owns the tab. The sole exception is one bounded Veo hashed-family enumeration (see below). A pairing can only narrow the built-in list. Insecure cookies and cookies from another domain are dropped. Chunks: every exact name `.0`…`.15` plus a `.16` overflow check, whether or not the whole cookie is present, and a chunk after a gap or at `.16` stops the capture with nothing sent. A whole cookie does not make

- Source: `a4797f478fa7e4ef3e1e3da59b306a28f1bf7130` lines {'start': 15, 'count': 2}
- Candidate: `2debfd1708d9fe82db60d662c3aba153421557d3` lines {'start': 15, 'count': 2}
- Main blob: `5e9f59d126b41cdeb53cf665eddba9f5f664ee4d`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `71b0c03041dca2cc55eec35fa36cd3ee018492d91286bfd2e9a2e37c45904b04`

```diff
@@ -15,2 +15,2 @@ Supported: ChatGPT Web, ChatGPT Web Codex, Claude Web, Gemini Web, Doubao Web, Z
-| Only allowed cookies | One `cookies.get` per approved name (and contiguous `.0`, `.1`… chunks), inside the cookie store that owns the tab. The sole exception is one bounded Veo hashed-family enumeration (see below). A pairing can only narrow the built-in list. Insecure cookies and cookies from another domain are dropped. |
-| Only allowed localStorage items | Only for a provider whose built-in entry names `localStorageKeys` (TinyCMS `app-config-uuid`, DeepSeek Web `userToken`). The optional `scripting` permission and the provider host are requested at Send, and one `chrome.scripting.executeScript` runs `readLocalStorageItems` in the confirmed tab's top frame. It calls `getItem` for the built-in names only and writes nothing. The reader gets the confirmed provider origin and returns nothing unless the page's `location.origin` matches it exactly; the tab URL is also checked just before and just after the injection, and a navigation away stops the run with nothing sent. The pairing must name every built-in item. |
+| Only allowed cookies | One `cookies.get` per approved name, inside the cookie store that owns the tab. The sole exception is one bounded Veo hashed-family enumeration (see below). A pairing can only narrow the built-in list. Insecure cookies and cookies from another domain are dropped. Chunks: every exact name `.0`…`.15` plus a `.16` overflow check, whether or not the whole cookie is present, and a chunk after a gap or at `.16` stops the capture with nothing sent. A whole cookie does not make a broken chunk set safe: the stored NextAuth cookie (ChatGPT, Perplexity) uses the chunks and drops the whole copy whenever any chunk exists. Arena's chunks are read the way its server reads them, from `.0` up to the first gap, with the `.16` check once `.0`…`.15` are all present. When the whole cookie and sixteen chunks together pass the 16-cookie limit, the superseded whole copy is left out instead of the last chunk. A set that still does not fit the 16-cookie or 32 KiB limit is refused before anything is sent. A missing last chunk with nothing after it cannot be detected. |
+| Only allowed localStorage items | Only for a provider whose built-in entry names `localStorageKeys` (TinyCMS `app-config-uuid`, DeepSeek Web `userToken`, Z.ai Web `token`). The optional `scripting` permission and the provider host are requested at Send, and one `chrome.scripting.executeScript` runs `readLocalStorageItems` in the confirmed tab's top frame. It calls `getItem` for the built-in names only and writes nothing. The reader gets the confirmed provider origin and returns nothing unless the page's `location.origin` matches it exactly; the tab URL is also checked just before and just after the injection, and a navigation away stops the run with nothing sent. The pairing must name every built-in item. |
```

## extensions/provider-cookie-capture/capture.js#1

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: // Mirror the import endpoint body ceiling; oversized sessions must never leave the browser.; const MAX_IMPORT_BODY_BYTES = 32 * 1024;

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 26, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 27, 'count': 2}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `e8f644166253154f2a274fdcbf1bc0ea8bfe5db2ad8129505916b9accec29225`

```diff
@@ -26,0 +27,2 @@ const REQUEST_TIMEOUT_MS = 15_000;
+// Mirror the import endpoint body ceiling; oversized sessions must never leave the browser.
+const MAX_IMPORT_BODY_BYTES = 32 * 1024;
```

## extensions/provider-cookie-capture/capture.js#2

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: incomplete_cookies: "The provider session cookie is split into pieces that are incomplete or exceed the import limit, so nothing was sent. Sign out, sign in once more in this tab, create a new pairing and try again.",

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 42, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 45, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `3fd0df3efa4e8f6f946785ade88d673036b6e55713e0997ab86efd5021b4bbf2`

```diff
@@ -42,0 +45 @@ export const MESSAGES = Object.freeze({
+  incomplete_cookies: "The provider session cookie is split into pieces that are incomplete or exceed the import limit, so nothing was sent. Sign out, sign in once more in this tab, create a new pairing and try again.",
```

## extensions/provider-cookie-capture/capture.js#3

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: /**; * Chunk families whose consumer reassembles every indexed chunk it is given, gap or not.; * NextAuth (`buildNextAuthSessionCookie`) keeps every `.N` sorted by index and drops the whole

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 253, 'count': 1}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 256, 'count': 26}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `8d9b39f5fd3a792185156c61a14b0c4f80a49fd3c9662f6ba1e828f8397e9e4d`

```diff
@@ -253 +256,26 @@ async function readHashedFamily(chrome, plan, storeId, cancelled, now) {
-/** @returns {Promise<{ cookies: object[], ambiguous: boolean }>} */
+/**
+ * Chunk families whose consumer reassembles every indexed chunk it is given, gap or not.
+ * NextAuth (`buildNextAuthSessionCookie`) keeps every `.N` sorted by index and drops the whole
+ * cookie as soon as any chunk exists, so a whole cookie never stands in for a broken chunk set.
+ * Other families (Arena's Supabase chunks) are read by their consumer from `.0` up to the first gap.
+ */
+const ALL_INDEX_CHUNK_PREFIXES = new Set(["__Secure-next-auth.session-token."]);
+
+/**
+ * Exact-name reads of the approved cookies in the tab's own store; never enumerates the jar.
+ *
+ * Chunked families (`<name>.<n>`):
+ *  - whole cookie missing, or present in a family whose consumer reassembles every index
+ *    (NextAuth): every canonical index `.0`..`.15` is read, even after a hole, plus the overflow
+ *    sentinel `.16`. An approved chunk after a hole, or the sentinel, makes the capture
+ *    `incomplete`: nothing is sent and nothing is truncated silently;
+ *  - whole cookie present in a family read up to its first gap (Arena): chunks are read from `.0`
+ *    up to the first gap; when `.0`..`.15` are all present the `.16` sentinel is read too.
+ * The cookie ceiling never cuts a chunk family short. When the whole cookie plus its chunks would
+ * exceed it, the whole copy is left out, because every consumer drops it once chunks exist; a set
+ * that still does not fit is `incomplete`.
+ * A chunk that is not a secure cookie of this host counts as absent, like any unapproved cookie.
+ * A missing final chunk with no higher index present cannot be told apart from a complete set.
+ *
+ * @returns {Promise<{ cookies: object[], ambiguous: boolean, incomplete: boolean }>}
+ */
```

## extensions/provider-cookie-capture/capture.js#4

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: const done = (ambiguous = false, incomplete = false) => ({ cookies: ambiguous || incomplete ? [] : found, ambiguous, incomplete });; const done = (ambiguous = false) => ({ cookies: ambiguous ? [] : found, ambiguous });

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 267, 'count': 1}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 295, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `42e5c83dfad9f947e38dae84db349e3ded33741e01f01c2fb67995e28557ca1f`

```diff
@@ -267 +295 @@ async function readApprovedCookies(chrome, plan, storeId, cancelled) {
-  const done = (ambiguous = false) => ({ cookies: ambiguous ? [] : found, ambiguous });
+  const done = (ambiguous = false, incomplete = false) => ({ cookies: ambiguous || incomplete ? [] : found, ambiguous, incomplete });
```

## extensions/provider-cookie-capture/capture.js#5

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: const shadowed = new Set();

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 276, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 305, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `058a5367593942ee43db848328d4fb29b66fd5cbd9214e7cca92efe2ba2aca0a`

```diff
@@ -276,0 +305 @@ async function readApprovedCookies(chrome, plan, storeId, cancelled) {
+  const shadowed = new Set();
```

## extensions/provider-cookie-capture/capture.js#6

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: const whole = plan.cookieNames.find((name) => prefix === `${name}.`);; const wholePresent = whole !== undefined && found.some((cookie) => cookie.name === whole);; let chunkCount = 0;

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 278, 'count': 3}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 307, 'count': 23}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `72155dc6366c82ece96598894d85e7ce913446534719a0df48e80fd99f9ac669`

```diff
@@ -278,3 +307,23 @@ async function readApprovedCookies(chrome, plan, storeId, cancelled) {
-    // Chunks are contiguous from .0; stop at the first gap.
-    for (let index = 0; index < MAX_COOKIES && found.length < MAX_COOKIES; index += 1) {
-      if (!(await take(`${prefix}${index}`)) || cancelled()) break;
+    const whole = plan.cookieNames.find((name) => prefix === `${name}.`);
+    const wholePresent = whole !== undefined && found.some((cookie) => cookie.name === whole);
+    let chunkCount = 0;
+    if (wholePresent && !ALL_INDEX_CHUNK_PREFIXES.has(prefix)) {
+      // Read up to the first gap, as the consumer does; all of `.0`..`.15` present means `.16` is checked.
+      for (let index = 0; index <= MAX_COOKIES; index += 1) {
+        const chunk = await take(`${prefix}${index}`);
+        if (cancelled()) return done();
+        if (!chunk) break;
+        if (index === MAX_COOKIES) return done(false, true);
+        chunkCount += 1;
+      }
+    } else {
+      // The chunks are (or override) the session. Read 0..MAX_COOKIES-1 and the sentinel.
+      let hole = false;
+      for (let index = 0; index <= MAX_COOKIES; index += 1) {
+        const chunk = await take(`${prefix}${index}`);
+        if (cancelled()) return done();
+        if (!chunk) { hole = true; continue; }
+        // The overflow sentinel, or a chunk after a hole: the set is not one complete session.
+        if (index === MAX_COOKIES || hole) return done(false, true);
+        chunkCount += 1;
+      }
```

## extensions/provider-cookie-capture/capture.js#7

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: if (wholePresent && chunkCount > 0) shadowed.add(whole);; }; if (found.some((cookie) => cookie.value.length > 8192 || /[^\x20-\x7e]|;|^\s|\s$/.test(cookie.value))) return done(true);

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 281, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 331, 'count': 7}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `5e61490907a13846589110329a19c6ea63becc67f43fee56a6f1679d40a37c48`

```diff
@@ -281,0 +331,7 @@ async function readApprovedCookies(chrome, plan, storeId, cancelled) {
+    if (wholePresent && chunkCount > 0) shadowed.add(whole);
+  }
+  if (found.some((cookie) => cookie.value.length > 8192 || /[^\x20-\x7e]|;|^\s|\s$/.test(cookie.value))) return done(true);
+  if (found.length > MAX_COOKIES) {
+    // Leave out whole copies that chunks supersede rather than cut a chunk family short.
+    for (let i = found.length - 1; i >= 0; i -= 1) if (shadowed.has(found[i].name)) found.splice(i, 1);
+    if (found.length > MAX_COOKIES) return done(false, true);
```

## extensions/provider-cookie-capture/capture.js#8

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: let incompleteCookies = false;

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 401, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 458, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `6f0592dfb0f3ab69bf9f612343a356b8b104790f2574e1c45233977f9f65b339`

```diff
@@ -401,0 +458 @@ export async function runCapture({ chrome, fetch, plan, confirmed, signal, now =
+    let incompleteCookies = false;
```

## extensions/provider-cookie-capture/capture.js#9

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: try { ({ cookies, ambiguous: ambiguousCookies, incomplete: incompleteCookies } = await readApprovedCookies(chrome, plan, store.id, cancelled)); }; try { ({ cookies, ambiguous: ambiguousCookies } = await readApprovedCookies(chrome, plan, store.id, cancelled)); }

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 411, 'count': 1}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 468, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `4e2fbbdfae122bd41b9461d5ba4b13d172c237d39e0ca120a71aa6f33b9ad5ba`

```diff
@@ -411 +468 @@ export async function runCapture({ chrome, fetch, plan, confirmed, signal, now =
-      try { ({ cookies, ambiguous: ambiguousCookies } = await readApprovedCookies(chrome, plan, store.id, cancelled)); }
+      try { ({ cookies, ambiguous: ambiguousCookies, incomplete: incompleteCookies } = await readApprovedCookies(chrome, plan, store.id, cancelled)); }
```

## extensions/provider-cookie-capture/capture.js#10

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: if (incompleteCookies) return fail("incomplete_cookies");

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 435, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 493, 'count': 1}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `0a945271ccaa5a478b009a46820f96507d95f03fa67e34b76b6cd708ae86dbea`

```diff
@@ -435,0 +493 @@ export async function runCapture({ chrome, fetch, plan, confirmed, signal, now =
+    if (incompleteCookies) return fail("incomplete_cookies");
```

## extensions/provider-cookie-capture/capture.js#11

Disposition: **fixed** (cluster `chunks`). Frozen-to-candidate change: if (new TextEncoder().encode(JSON.stringify(body)).length > MAX_IMPORT_BODY_BYTES) return fail("ambiguous_cookies");;

- Source: `acd75e0c17c88518cdb20437656d14509d50c2ca` lines {'start': 444, 'count': 0}
- Candidate: `8264fafd838b667159ebdf699bbff08e5d1d5780` lines {'start': 503, 'count': 2}
- Main blob: `ae558b845ad97f9cead6fab1cb18949e292b60de`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `e7e8beef3d6d2300d10045c18bc5be4ef528d87c51be5881a0d4cb30aeecf5de`

```diff
@@ -444,0 +503,2 @@ export async function runCapture({ chrome, fetch, plan, confirmed, signal, now =
+    if (new TextEncoder().encode(JSON.stringify(body)).length > MAX_IMPORT_BODY_BYTES) return fail("ambiguous_cookies");
+
```

## extensions/provider-cookie-capture/manifest.json#1

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: "https://www.maxai.co/*",

- Source: `1185cb55bbca90852777683ffa5e5081f280b676` lines {'start': 19, 'count': 1}
- Candidate: `68079ffbc0d7684b1eadd14581d325c641ac7994` lines {'start': 18, 'count': 0}
- Main blob: `cbe65166df0adcc8f74fa986e6aba49e5643dbf3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `46ce6157eb545b77f0d59c4e78e6d21e64520fa6ced794317ceef64967652288`

```diff
@@ -19 +18,0 @@
-    "https://www.maxai.co/*",
```

## extensions/provider-cookie-capture/providers.js#1

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: // Organization hint the executor reads; a capture without it still succeeds.; optionalCookies: ["lastActiveOrg"],

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 37, 'count': 0}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 38, 'count': 2}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `905bdf05f41336d909b60f685ad6ca6bad136218a5d643d49f9ce218b858ef0c`

```diff
@@ -37,0 +38,2 @@ export const PROVIDERS = deepFreeze({
+    // Organization hint the executor reads; a capture without it still succeeds.
+    optionalCookies: ["lastActiveOrg"],
```

## extensions/provider-cookie-capture/providers.js#2

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: // Paired write cookie; included when the browser has it, never required.; optionalCookies: ["sso-rw"],

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 63, 'count': 0}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 66, 'count': 2}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `25de964d5788aefdcced05c9fd9b0e43733dfcc5b5db3a82e7edbb21ea8708ae`

```diff
@@ -63,0 +66,2 @@ export const PROVIDERS = deepFreeze({
+    // Paired write cookie; included when the browser has it, never required.
+    optionalCookies: ["sso-rw"],
```

## extensions/provider-cookie-capture/providers.js#3

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: "maxai": {; label: "MaxAI",; origin: "https://www.maxai.co",

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 71, 'count': 6}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 74, 'count': 0}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `c6f76cbbd0fb931dbf4b1f8fd44df32ab42b7e4a4959b816094042b7d9d470f9`

```diff
@@ -71,6 +74,0 @@ export const PROVIDERS = deepFreeze({
-  "maxai": {
-    label: "MaxAI",
-    origin: "https://www.maxai.co",
-    cookieNames: ["access_token", "device_id", "user_id"],
-    cookiePrefixes: [],
-  },
```

## extensions/provider-cookie-capture/providers.js#4

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: // Z.ai keeps its session in the `token` Local Storage item (source token extraction config).

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 82, 'count': 0}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 81, 'count': 1}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `265eac54c57ed8e7322fe9b642d859d945e535c060afb9b999e73d7e1ed59457`

```diff
@@ -82,0 +81 @@ export const PROVIDERS = deepFreeze({
+  // Z.ai keeps its session in the `token` Local Storage item (source token extraction config).
```

## extensions/provider-cookie-capture/providers.js#5

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: cookieNames: [],; cookieNames: ["token"],

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 86, 'count': 1}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 85, 'count': 1}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `5a9a5a5decaec868999007c7896d64a1d82a7fa2bf96689e331e483e2ecf0787`

```diff
@@ -86 +85 @@ export const PROVIDERS = deepFreeze({
-    cookieNames: ["token"],
+    cookieNames: [],
```

## extensions/provider-cookie-capture/providers.js#6

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: localStorageKeys: ["token"],

- Source: `91461ab57121d31fd88638eecd6a0945ca1483cd` lines {'start': 87, 'count': 0}
- Candidate: `fa55acca8660b10faeb388f572a57b14336b2b47` lines {'start': 87, 'count': 1}
- Main blob: `7269f25735e41702c5556b20cf596062216bec60`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `2f165a96ed207f397a5f0311b8269d91d32bc91248356997b0831d127fd70265`

```diff
@@ -87,0 +87 @@ export const PROVIDERS = deepFreeze({
+    localStorageKeys: ["token"],
```

## internal/docs/provider-cookie-capture-extension-2034.md#1

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: - **Per-name `cookies.get`.** Veo uses one bounded cookie enumeration for the confirmed provider URL and tab store. At most 64 entries are accepted. Names are matched before values are read; exactly one secure, unexpired `wordpress_logged_in_<32 lowercase hex>` member in that store is required. Arbitrary valid md5 hashes are supported. Other providers retain exact-name reads. Chunks are read by exact name `.0`…`.15` plus a `.16` overflow sentinel, with or without the whole cookie; Arena keeps fi

- Source: `6b89bc24fd8e2087ff219026d8348f30cc028da2` lines {'start': 28, 'count': 1}
- Candidate: `c28384e8f8c7f973b83042447b5a183c72eb0ef6` lines {'start': 28, 'count': 1}
- Main blob: `1bafd5be5e8b14de7455cd539cbbd9e2399a017d`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `c3a8ffcf42277e2229cda4685784bdd26e07f4ea4c98e3aec3ba65e568d2b753`

```diff
@@ -28 +28 @@ No code is ported. The extension is an original implementation against DurinDoor
-- **Per-name `cookies.get`.** Veo uses one bounded cookie enumeration for the confirmed provider URL and tab store. At most 64 entries are accepted. Names are matched before values are read; exactly one secure, unexpired `wordpress_logged_in_<32 lowercase hex>` member in that store is required. Arbitrary valid md5 hashes are supported. Other providers retain exact-name reads. Chunks are probed `.0`, `.1`… until the first gap, at most 16 cookies, matching the server.
+- **Per-name `cookies.get`.** Veo uses one bounded cookie enumeration for the confirmed provider URL and tab store. At most 64 entries are accepted. Names are matched before values are read; exactly one secure, unexpired `wordpress_logged_in_<32 lowercase hex>` member in that store is required. Arbitrary valid md5 hashes are supported. Other providers retain exact-name reads. Chunks are read by exact name `.0`…`.15` plus a `.16` overflow sentinel, with or without the whole cookie; Arena keeps first-gap reading beside its whole cookie, matching its consumer. A chunk after a gap or at `.16` refuses the capture; a whole copy superseded by sixteen chunks is left out rather than truncating the family (#2034 whole-plus-chunk completion).
```

## src/lib/oauth/providers.js#1

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: import { buildKiroRegistration } from "./providerParity/kiro/index.js";; import { createQwenProviderHandlers } from "./providerParity/qwen/index.js";; import { decodeCopilotPollResponse } from "./providerParity/copilot/index.js";

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 13, 'count': 0}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 14, 'count': 3}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `a235824790cf572fa61714c4dbb067f2d8dcd6cc879dcf10d042c8d35ab66bb6`

```diff
@@ -13,0 +14,3 @@ import { readBoundedResponseText } from "../../../open-sse/utils/error.js";
+import { buildKiroRegistration } from "./providerParity/kiro/index.js";
+import { createQwenProviderHandlers } from "./providerParity/qwen/index.js";
+import { decodeCopilotPollResponse } from "./providerParity/copilot/index.js";
```

## src/lib/oauth/providers.js#2

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: await response.body?.cancel();; throw new Error("iFlow token exchange failed");; const error = await response.text();

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1177, 'count': 2}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1180, 'count': 2}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `6aba70ee6a84c1c7093fbbf4af5f9e9e4bbf9d35c348a578464f15ddbf89375b`

```diff
@@ -1177,2 +1180,2 @@ const PROVIDERS = {
-        const error = await response.text();
-        throw new Error(`Token exchange failed: ${error}`);
+        await response.body?.cancel();
+        throw new Error("iFlow token exchange failed");
```

## src/lib/oauth/providers.js#3

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: await userInfoRes.body?.cancel();; throw new Error("iFlow user info request failed");; const errorText = await userInfoRes.text();

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1196, 'count': 2}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1199, 'count': 2}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `3226f7a82862414b3f586bd2e39cf45e54593c6a59a68762ac526dc37a92a33f`

```diff
@@ -1196,2 +1199,2 @@ const PROVIDERS = {
-        const errorText = await userInfoRes.text();
-        throw new Error(`Failed to fetch user info: ${errorText}`);
+        await userInfoRes.body?.cancel();
+        throw new Error("iFlow user info request failed");
```

## src/lib/oauth/providers.js#4

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: throw new Error("iFlow user info request failed");; throw new Error(`User info request failed: ${result.message || 'Unknown error'}`);

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1202, 'count': 1}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1205, 'count': 1}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `bb076418a980c8a2eeead5f0aa2c9389158ecca834b600fa91ed5c44f954042a`

```diff
@@ -1202 +1205 @@ const PROVIDERS = {
-        throw new Error(`User info request failed: ${result.message || 'Unknown error'}`);
+        throw new Error("iFlow user info request failed");
```

## src/lib/oauth/providers.js#5

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: qwen: createQwenProviderHandlers(QWEN_CONFIG),; qwen: {; config: QWEN_CONFIG,

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1233, 'count': 54}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1236, 'count': 1}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `6a5f432dec6f2f2d2205eeffb3ab512f0c42a6b5cef4d0b266ff7bdb96026145`

```diff
@@ -1233,54 +1236 @@ const PROVIDERS = {
-  qwen: {
-    config: QWEN_CONFIG,
-    flowType: "device_code",
-    requestDeviceCode: async (config, codeChallenge, options = {}, proxyOptions) => {
-      const response = await fetch(config.deviceCodeUrl, {
-        method: "POST",
-        headers: {
-          "Content-Type": "application/x-www-form-urlencoded",
-          Accept: "application/json"
-        },
-        body: new URLSearchParams({
-          client_id: config.clientId,
-          scope: config.scope,
-          code_challenge: codeChallenge,
-          code_challenge_method: config.codeChallengeMethod
-        }),
-        proxyOptions
-      });
-
-      if (!response.ok) {
-        const error = await response.text();
-        throw new Error(`Device code request failed: ${error}`);
-      }
-
-      return await response.json();
-    },
-    pollToken: async (config, deviceCode, codeVerifier, extraData, proxyOptions) => {
-      const response = await fetch(config.tokenUrl, {
-        method: "POST",
-        headers: {
-          "Content-Type": "application/x-www-form-urlencoded",
-          Accept: "application/json"
-        },
-        body: new URLSearchParams({
-          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
-          client_id: config.clientId,
-          device_code: deviceCode,
-          code_verifier: codeVerifier
-        }),
-        proxyOptions
-      });
-
-      return {
-        ok: response.ok,
-        data: await response.json()
-      };
-    },
-    mapTokens: (tokens) => ({
-      accessToken: tokens.access_token,
-      refreshToken: tokens.refresh_token,
-      expiresIn: tokens.expires_in,
-      providerSpecificData: { resourceUrl: tokens.resource_url }
-    })
-  },
+  qwen: createQwenProviderHandlers(QWEN_CONFIG),
```

## src/lib/oauth/providers.js#6

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: // Read once so a non-JSON response can still be returned as an error.; // Adapted from OmniRoute src/lib/oauth/providers/github.ts.; const text = await response.text();

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1327, 'count': 10}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1276, 'count': 0}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `6a241293c57bb52e3033bf1222d08591a37a3e1724d48497b837b22b9abbf48d`

```diff
@@ -1327,10 +1276,0 @@ const PROVIDERS = {
-      // Read once so a non-JSON response can still be returned as an error.
-      // Adapted from OmniRoute src/lib/oauth/providers/github.ts.
-      const text = await response.text();
-      let data;
-      try {
-        data = JSON.parse(text);
-      } catch {
-        data = { error: "invalid_response", error_description: text };
-      }
-
```

## src/lib/oauth/providers.js#7

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: data: decodeCopilotPollResponse(await response.text()); data: data

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1339, 'count': 1}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1279, 'count': 1}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `12b60af391d2e825ef746018857248af18d09c2c350798d76ec5fc1ba85226e4`

```diff
@@ -1339 +1279 @@ const PROVIDERS = {
-        data: data
+        data: decodeCopilotPollResponse(await response.text())
```

## src/lib/oauth/providers.js#8

Disposition: **unresolved** (cluster `oauth`). Frozen-to-candidate change: const registration = buildKiroRegistration(config, authMethod);; const registration = {; clientName: config.clientName,

- Source: `1b59cd751004944e01745832a4f42d40f15ae38f` lines {'start': 1400, 'count': 9}
- Candidate: `39ee706bce47b0c06be254206c7303e9e61c3fcf` lines {'start': 1340, 'count': 1}
- Main blob: `44d044debca0bd93c8a76e65154831a74c38c3e3`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `3d50fea66dd9987962f89cc7d4a386d3adfa82662894446c4b0ddd8763701771`

```diff
@@ -1400,9 +1340 @@ const PROVIDERS = {
-      const registration = {
-        clientName: config.clientName,
-        clientType: config.clientType,
-        scopes: config.scopes,
-        grantTypes: config.grantTypes
-      };
-      // OmniRoute src/lib/oauth/providers/kiro.ts: enterprise start URLs
-      // must not be bound to the fixed Builder ID issuer.
-      if (authMethod !== "idc") registration.issuerUrl = config.issuerUrl;
+      const registration = buildKiroRegistration(config, authMethod);
```

## src/lib/providers/cookieImport/README.md#1

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Grok Web | Extension and dashboard | `grok.com` profile requires `sso`; the optional `sso-rw` is kept when present (OmniRoute `b15b2ee6` names the credential `sso + sso-rw`). Cloudflare cookies are refused. |; | Grok Web | Extension and dashboard | Existing `grok.com` profile requires `sso`. |

- Source: `d0dc5c2e61780d95726ee1cb9e46253a68c341f2` lines {'start': 54, 'count': 1}
- Candidate: `72a59c809ea3bf9a2a50de13bf9b4553d977d498` lines {'start': 54, 'count': 1}
- Main blob: `8bf3ee3370215727d0f625b1ef2935fb2086691e`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `63086fa9b0eee7ca7da39504fa63b3fe3e304185ad27049055247cfef649047c`

```diff
@@ -54 +54 @@ through the normal connection path.
-| Grok Web | Extension and dashboard | Existing `grok.com` profile requires `sso`. |
+| Grok Web | Extension and dashboard | `grok.com` profile requires `sso`; the optional `sso-rw` is kept when present (OmniRoute `b15b2ee6` names the credential `sso + sso-rw`). Cloudflare cookies are refused. |
```

## src/lib/providers/cookieImport/README.md#2

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Claude Web | Extension and dashboard | `claude.ai` profile requires `sessionKey`; the optional `lastActiveOrg`, which the executor reads to pick the organization, is kept when present. |; | Claude Web | Extension and dashboard | `claude.ai` profile requires `sessionKey`. |

- Source: `d0dc5c2e61780d95726ee1cb9e46253a68c341f2` lines {'start': 57, 'count': 1}
- Candidate: `72a59c809ea3bf9a2a50de13bf9b4553d977d498` lines {'start': 57, 'count': 1}
- Main blob: `8bf3ee3370215727d0f625b1ef2935fb2086691e`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `da2f24a7ebdcf6b05157e04edfcd100bf1b651a76908ee81cd2b8d3fa694787c`

```diff
@@ -57 +57 @@ through the normal connection path.
-| Claude Web | Extension and dashboard | `claude.ai` profile requires `sessionKey`. |
+| Claude Web | Extension and dashboard | `claude.ai` profile requires `sessionKey`; the optional `lastActiveOrg`, which the executor reads to pick the organization, is kept when present. |
```

## src/lib/providers/cookieImport/README.md#3

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: | Z.ai Web | Extension and dashboard | `chat.z.ai` profile names no cookie and the one localStorage item `token` (source token extraction config), stored in `providerSpecificData.token`. An update with a different token also nulls a stored CAPTCHA proof. |; | MaxAI | Dashboard only (`extensionCapture: false`) | Legacy manual profile: `www.maxai.co` `access_token`, `device_id` and `user_id` from the same session. No source names these site cookies, so the extension does not capture them. The sour

- Source: `d0dc5c2e61780d95726ee1cb9e46253a68c341f2` lines {'start': 60, 'count': 2}
- Candidate: `72a59c809ea3bf9a2a50de13bf9b4553d977d498` lines {'start': 60, 'count': 2}
- Main blob: `8bf3ee3370215727d0f625b1ef2935fb2086691e`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `6db4d44347d6945ec7688f4f3194061c5b63a940801339fcd5ce2a73a237c4b7`

```diff
@@ -60,2 +60,2 @@ through the normal connection path.
-| Z.ai Web | Extension and dashboard | `chat.z.ai` profile requires the `token` cookie. |
-| MaxAI | Extension and dashboard | `www.maxai.co` profile requires `access_token`, `device_id` and `user_id` from the same browser session. |
+| Z.ai Web | Extension and dashboard | `chat.z.ai` profile names no cookie and the one localStorage item `token` (source token extraction config), stored in `providerSpecificData.token`. An update with a different token also nulls a stored CAPTCHA proof. |
+| MaxAI | Dashboard only (`extensionCapture: false`) | Legacy manual profile: `www.maxai.co` `access_token`, `device_id` and `user_id` from the same session. No source names these site cookies, so the extension does not capture them. The source session object is pasted in Add Connection instead. |
```

## src/lib/providers/cookieImport/README.md#4

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: - **Cookies:** names must be approved (above); chunked cookies must be contiguous from `.0`; the required cookies must be present (the same `hasRequiredCookies` rule the dashboard capture applies); a provider's `optionalCookies` (NoTrack Web `nt_session`, Grok Web `sso-rw`, Claude Web `lastActiveOrg`) are approved names that are kept when sent and never required; no duplicates; at most 16 cookies and 8192 characters per value; values must be printable ASCII without `;` or edge whitespace; `domai

- Source: `d0dc5c2e61780d95726ee1cb9e46253a68c341f2` lines {'start': 136, 'count': 1}
- Candidate: `72a59c809ea3bf9a2a50de13bf9b4553d977d498` lines {'start': 136, 'count': 1}
- Main blob: `8bf3ee3370215727d0f625b1ef2935fb2086691e`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `4fc0bc4f90d7b8e8227b104d0570062455f84d1c41b71e692ea001dfba763c7a`

```diff
@@ -136 +136 @@ The store is per process (a `globalThis` map, like web-login sessions). A deploy
-- **Cookies:** names must be approved (above); chunked cookies must be contiguous from `.0`; the required cookies must be present (the same `hasRequiredCookies` rule the dashboard capture applies); a provider's `optionalCookies` (NoTrack Web `nt_session`) are approved names that are kept when sent and never required; no duplicates; at most 16 cookies and 8192 characters per value; values must be printable ASCII without `;` or edge whitespace; `domain`, when sent, must be the provider host or a parent of it (never a bare public suffix); `secure: false` and past `expirationDate` (seconds, as browsers report it) are rejected. Cookies outside the allowlist, such as `cf_clearance`, are rejected rather than dropped.
+- **Cookies:** names must be approved (above); chunked cookies must be contiguous from `.0`; the required cookies must be present (the same `hasRequiredCookies` rule the dashboard capture applies); a provider's `optionalCookies` (NoTrack Web `nt_session`, Grok Web `sso-rw`, Claude Web `lastActiveOrg`) are approved names that are kept when sent and never required; no duplicates; at most 16 cookies and 8192 characters per value; values must be printable ASCII without `;` or edge whitespace; `domain`, when sent, must be the provider host or a parent of it (never a bare public suffix); `secure: false` and past `expirationDate` (seconds, as browsers report it) are rejected. Cookies outside the allowlist, such as `cf_clearance`, are rejected rather than dropped.
```

## src/lib/providers/cookieImport/README.md#5

Disposition: **retained** (cluster `docs`). Frozen-to-candidate change: Create goes through `createProvider`, which encrypts the cookie at rest. An import targeting a same-name cookie connection for the same provider causes a `409`, checked atomically with insertion; names may be reused across providers or credential types. Manual cookie creation retains its existing duplicate-name behavior. Update calls `updateProviderConnection` with `provider` pinned, so the repository refuses the write inside its transaction if the row's provider changed, and sets `testStatus: "

- Source: `d0dc5c2e61780d95726ee1cb9e46253a68c341f2` lines {'start': 143, 'count': 1}
- Candidate: `72a59c809ea3bf9a2a50de13bf9b4553d977d498` lines {'start': 143, 'count': 1}
- Main blob: `8bf3ee3370215727d0f625b1ef2935fb2086691e`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `080b574087c4263b8766b19c6a50958086e41588cf839ad9cab4865c6377aab7`

```diff
@@ -143 +143 @@ The store is per process (a `globalThis` map, like web-login sessions). A deploy
-Create goes through `createProvider`, which encrypts the cookie at rest. An import targeting a same-name cookie connection for the same provider causes a `409`, checked atomically with insertion; names may be reused across providers or credential types. Manual cookie creation retains its existing duplicate-name behavior. Update calls `updateProviderConnection` with `provider` pinned, so the repository refuses the write inside its transaction if the row's provider changed, and sets `testStatus: "active"`, which is the repository's marker for an explicit credential replacement and clears a pending reauthentication state. All other connection fields are kept.
+Create goes through `createProvider`, which encrypts the cookie at rest. An import targeting a same-name cookie connection for the same provider causes a `409`, checked atomically with insertion; names may be reused across providers or credential types. Manual cookie creation retains its existing duplicate-name behavior. Update calls `updateProviderConnection` with `provider` pinned, so the repository refuses the write inside its transaction if the row's provider changed, and sets `testStatus: "active"`, which is the repository's marker for an explicit credential replacement and clears a pending reauthentication state. All other connection fields are kept, with one exception: when a ChatGPT Web or ChatGPT Web Codex import replaces the cookie of a connection that holds a saved `providerSpecificData.storageState`, that state is set to `null` (`src/lib/providers/browserStateInvalidation.js`), because the browser transport would otherwise keep the old session. That write applies only while the row still holds the cookie read before it; otherwise the import answers `409`.
```

## src/lib/providers/cookieImport/handlers.js#1

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: import { savedBrowserStateInvalidation } from "@/lib/providers/browserStateInvalidation";; import { ZAI_WEB_PROVIDER, zaiProofResetPatch } from "@/lib/providers/zaiWebCredential";

- Source: `35fcffd6f7b4717a1271af5a952ec8b6bce83b00` lines {'start': 23, 'count': 0}
- Candidate: `122e9fa6cc43b655fa9e3ab85ce8f35f3225f723` lines {'start': 24, 'count': 2}
- Main blob: `b353c0338a42896fe71004d36fbea337d84a9c30`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `8bce9533981e4a9ec94cbe3417fc7e13ddf72c46737d570c8ce9269c2ade5f58`

```diff
@@ -23,0 +24,2 @@ import { issuePairing, consumePairing, isWellFormedPairingToken, PAIRING_TTL_MS
+import { savedBrowserStateInvalidation } from "@/lib/providers/browserStateInvalidation";
+import { ZAI_WEB_PROVIDER, zaiProofResetPatch } from "@/lib/providers/zaiWebCredential";
```

## src/lib/providers/cookieImport/handlers.js#2

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: // A Z.ai proof stored for the previous token is not carried to a different token.; if (pairing.provider === ZAI_WEB_PROVIDER) update.providerSpecificData = { ...(update.providerSpecificData || {}), ...zaiProofResetPatch(existing, stored.values.token) };; // A replaced ChatGPT cookie also drops that row's saved browser state, which the browser transport

- Source: `35fcffd6f7b4717a1271af5a952ec8b6bce83b00` lines {'start': 214, 'count': 1}
- Candidate: `122e9fa6cc43b655fa9e3ab85ce8f35f3225f723` lines {'start': 216, 'count': 12}
- Main blob: `b353c0338a42896fe71004d36fbea337d84a9c30`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `8c3599b964ed65030d9588b8f944377e28a868ec080dd819fe96eae85b02f468`

```diff
@@ -214 +216,12 @@ export async function handleCookieImport(request) {
-    const updated = await updateProviderConnection(target.connectionId, update, { replacesCredential: true });
+    // A Z.ai proof stored for the previous token is not carried to a different token.
+    if (pairing.provider === ZAI_WEB_PROVIDER) update.providerSpecificData = { ...(update.providerSpecificData || {}), ...zaiProofResetPatch(existing, stored.values.token) };
+    // A replaced ChatGPT cookie also drops that row's saved browser state, which the browser transport
+    // would otherwise keep using; the write applies only while the row still holds the cookie read here.
+    const invalidation = savedBrowserStateInvalidation(existing, update.apiKey);
+    if (invalidation) update.providerSpecificData = { ...(update.providerSpecificData || {}), ...invalidation.providerSpecificData };
+    const written = await updateProviderConnection(target.connectionId, update, {
+      replacesCredential: true,
+      ...(invalidation ? { shouldCommitConnection: invalidation.shouldCommitConnection, returnCommitResult: true } : null),
+    });
+    if (invalidation && written && !written.applied) return json({ error: "Connection changed during import; pair again" }, 409);
+    const updated = invalidation ? written?.connection : written;
```

## src/shared/services/providerCredentials.js#1

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: import { isDeepStrictEqual } from "node:util";

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 0, 'count': 0}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 1, 'count': 1}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `370466274f5e7292e1f1acdd1518801d36504d8c7e273f6ff2286e055762fe3e`

```diff
@@ -0,0 +1 @@
+import { isDeepStrictEqual } from "node:util";
```

## src/shared/services/providerCredentials.js#2

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: "copilotApiUrl",; "gheSession"]; "copilotApiUrl"]

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 24, 'count': 1}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 25, 'count': 2}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `6a808f5f952fc2f296475174f2e1832501b75bedbe6b65a9afe855648bd1f63b`

```diff
@@ -24 +25,2 @@ const REFRESH_METADATA_FIELDS = new Set([
-"copilotApiUrl"]
+"copilotApiUrl",
+"gheSession"]
```

## src/shared/services/providerCredentials.js#3

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: const GHE_SESSION_KINDS = new Set(["session", "issuer-oauth"]);; ; /**

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 213, 'count': 0}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 216, 'count': 18}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `71a65b3468fde38da1e71d7b2491dc6c274f3b02991e87030e866540500c9126`

```diff
@@ -213,0 +216,18 @@ function safeMetadataUrl(value, { httpsOnly = false } = {}) {
+const GHE_SESSION_KINDS = new Set(["session", "issuer-oauth"]);
+
+/**
+ * GitHub Enterprise Copilot session provenance written by the connection-bound
+ * refresh (#2034). Only its exact shape is stored; the executor still checks it
+ * against the stored issuer, client, API origin and session digest.
+ */
+function safeGheSession(value) {
+  if (!isObject(value) || Array.isArray(value)) throw malformedRefreshResult();
+  const keys = Object.keys(value).sort().join(",");
+  if (keys !== "apiOrigin,clientId,issuer,kind,tokenHash" || !GHE_SESSION_KINDS.has(value.kind) ||
+      !/^[0-9a-f]{64}$/.test(value.tokenHash)) throw malformedRefreshResult();
+  safeMetadataUrl(value.issuer, { httpsOnly: true });
+  safeMetadataUrl(value.apiOrigin, { httpsOnly: true });
+  safeMetadataString(value.clientId);
+  return { issuer: value.issuer, clientId: value.clientId, apiOrigin: value.apiOrigin, kind: value.kind, tokenHash: value.tokenHash };
+}
+
```

## src/shared/services/providerCredentials.js#4

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: if (field === "gheSession") return safeGheSession(value);

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 214, 'count': 0}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 235, 'count': 1}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `b6e183aaf367a1b08e45554823c3b1b27a7b14ac640040118c6d76535d8bbd8f`

```diff
@@ -214,0 +235 @@ function validatedMetadataValue(field, value) {
+  if (field === "gheSession") return safeGheSession(value);
```

## src/shared/services/providerCredentials.js#5

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: const refreshedData = refreshResult.providerSpecificData;; // A re-minted enterprise session that names no API is served by its; // issuer; drop the previous API so it matches the new provenance.

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 512, 'count': 1}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 533, 'count': 8}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `2155f8a6eef9a52ae7d64cd32d6619b710f7dec62f0dfedc259d373980fcbe62`

```diff
@@ -512 +533,8 @@ proxyOptions = null,
-      for (const [field, value] of Object.entries(refreshResult.providerSpecificData)) {
+      const refreshedData = refreshResult.providerSpecificData;
+      // A re-minted enterprise session that names no API is served by its
+      // issuer; drop the previous API so it matches the new provenance.
+      if (connection.provider === "ghe-copilot" && Object.hasOwn(refreshedData, "gheSession") &&
+          refreshedData.copilotApiUrl === null && originalProviderData.copilotApiUrl) {
+        providerSpecificUpdates.copilotApiUrl = null;
+      }
+      for (const [field, value] of Object.entries(refreshedData)) {
```

## src/shared/services/providerCredentials.js#6

Disposition: **unresolved** (cluster `ghe`). Frozen-to-candidate change: if (Object.hasOwn(originalProviderData, field) && isDeepStrictEqual(originalProviderData[field], value)) continue;; if (Object.hasOwn(originalProviderData, field) && originalProviderData[field] === value) continue;

- Source: `aba766a867e390c6c5cee5bef1b66df528dd5b76` lines {'start': 517, 'count': 1}
- Candidate: `31698d5068ee44c750fc87dd1ac7406db54b719e` lines {'start': 545, 'count': 1}
- Main blob: `e34259fed749f75daf39762bc3a1d65826a395ed`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `0adab0e1ea4a31ff2336027013f4cbfbfad9114c3eae9cb5ca766ee9f94e4f05`

```diff
@@ -517 +545 @@ proxyOptions = null,
-        if (Object.hasOwn(originalProviderData, field) && originalProviderData[field] === value) continue;
+        if (Object.hasOwn(originalProviderData, field) && isDeepStrictEqual(originalProviderData[field], value)) continue;
```

## src/shared/utils/cookieImportContract.js#1

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: *; * A chunk index must be canonical (`0`, or no leading zero) and below; * MAX_IMPORT_COOKIES, the same `.0`..`.15` range the browser capture reads, so

- Source: `8a86abd04b32796ee252cba1d14edac16a66dbb1` lines {'start': 208, 'count': 0}
- Candidate: `4f90412001640206621ce7c4c766455c1dc3caeb` lines {'start': 209, 'count': 4}
- Main blob: `574300071d3b44fe57d6fa4b29a0d82cf778b86a`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `a6d02570d79bf7109c189c29c3559a60a8a68a848dd9460a2679ea26c268705b`

```diff
@@ -208,0 +209,4 @@ export function displayCookieNames(contract) {
+ *
+ * A chunk index must be canonical (`0`, or no leading zero) and below
+ * MAX_IMPORT_COOKIES, the same `.0`..`.15` range the browser capture reads, so
+ * `.00`, `.016` or `.16` are never stored as a chunk of the session.
```

## src/shared/utils/cookieImportContract.js#2

Disposition: **unresolved** (cluster `cookie-replace`). Frozen-to-candidate change: return contract.cookiePrefixes.some((prefix) => {; if (!name.startsWith(prefix)) return false;; const index = name.slice(prefix.length);

- Source: `8a86abd04b32796ee252cba1d14edac16a66dbb1` lines {'start': 213, 'count': 3}
- Candidate: `4f90412001640206621ce7c4c766455c1dc3caeb` lines {'start': 217, 'count': 6}
- Main blob: `574300071d3b44fe57d6fa4b29a0d82cf778b86a`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `810389901fcf0c6300a844e2881be20e89df01d442871e844379f303a486632c`

```diff
@@ -213,3 +217,6 @@ export function isApprovedCookieName(contract, name) {
-  return contract.cookiePrefixes.some((prefix) =>
-    name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length)) &&
-    contract.cookieNames.some((base) => prefix.startsWith(base)));
+  return contract.cookiePrefixes.some((prefix) => {
+    if (!name.startsWith(prefix)) return false;
+    const index = name.slice(prefix.length);
+    return /^(0|[1-9][0-9]?)$/.test(index) && Number(index) < MAX_IMPORT_COOKIES &&
+      contract.cookieNames.some((base) => prefix.startsWith(base));
+  });
```

## src/shared/utils/cookieImportParser.js#1

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: import { isString, isNumber, isBoolean } from "./typeChecks.js";; import { isString } from "./typeChecks.js";

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 16, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 16, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `e14f78dcc0d7406409fd40967a971f815573a0fb890cea551a4fbe8e2a2dab25`

```diff
@@ -16 +16 @@
-import { isString } from "./typeChecks.js";
+import { isString, isNumber, isBoolean } from "./typeChecks.js";
```

## src/shared/utils/cookieImportParser.js#2

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: cookieDomainAllowed,

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 22, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 23, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `3fe5ad3f3e71243843f01687f02c0bd2c0e29be8b0245f702c996983ae8a5210`

```diff
@@ -22,0 +23 @@ import {
+  cookieDomainAllowed,
```

## src/shared/utils/cookieImportParser.js#3

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: * stays in the browser: it is never uploaded. Explicit scope and expiry metadata; * must be applicable and fresh; a repeated header cannot erase it.; *

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 204, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 205, 'count': 10}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `605253a8edf4b7890a00b31fbc38abb479e4a51c3c2ad56d20e2b8a5d8f912ab`

```diff
@@ -204 +205,10 @@ export function parseCurlCommand(raw) {
- * stays in the browser: it is never uploaded.
+ * stays in the browser: it is never uploaded. Explicit scope and expiry metadata
+ * must be applicable and fresh; a repeated header cannot erase it.
+ *
+ * A request whose explicit metadata is expired, malformed or out of scope is
+ * dropped here, before any candidate is offered, so no later copy of the result
+ * (JSON round trip, structuredClone, React state) can bring it back. A validated
+ * fresh expiry travels on the cookie itself as `expirationDate`, in plain data,
+ * so copies keep it and the import contract can refuse it once it lapses.
+ * Session cookies without expiry remain usable. Raw headers (including header-only HAR
+ * requests) carry no domain/path/expiry evidence beyond the request URL; no expiry is invented.
```

## src/shared/utils/cookieImportParser.js#4

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: * @returns {{ ok: true, entries: { origin: string, url: string, cookies: { name: string, value: string, expirationDate?: number }[] }[] } | { ok: false, error: string }}; * @returns {{ ok: true, entries: { origin: string, url: string, cookies: { name: string, value: string }[] }[] } | { ok: false, error: string }}

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 207, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 217, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `31708a57c4de3043ca6b962eb02872804224e51a543a5a5af9daea255557f273`

```diff
@@ -207 +217 @@ export function parseCurlCommand(raw) {
- * @returns {{ ok: true, entries: { origin: string, url: string, cookies: { name: string, value: string }[] }[] } | { ok: false, error: string }}
+ * @returns {{ ok: true, entries: { origin: string, url: string, cookies: { name: string, value: string, expirationDate?: number }[] }[] } | { ok: false, error: string }}
```

## src/shared/utils/cookieImportParser.js#5

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: let refused = false;

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 221, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 232, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `5016074be65a89ad9e5f3ffd3709e33648107595f89c1dcc97d09beeb4de3e90`

```diff
@@ -221,0 +232 @@ export function parseHarDocument(raw) {
+  let refused = false;
```

## src/shared/utils/cookieImportParser.js#6

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: const expiry = new Map();; let invalid = false;

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 231, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 243, 'count': 2}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `864cd628bb56b350d399fc214042608680884151343d7c41bd9a1c5894459c84`

```diff
@@ -231,0 +243,2 @@ export function parseHarDocument(raw) {
+    const expiry = new Map();
+    let invalid = false;
```

## src/shared/utils/cookieImportParser.js#7

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: if (!isValidCookieName(cookie?.name)) continue;; if (!isValidCookieValue(cookie?.value)) invalid = true;; if (!isString(cookie?.value) || !cookie.value) continue;

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 234, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 247, 'count': 17}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `ef68347040ba1eacf5646f5418d136374c780fcfe340d245d1940edabcba8742`

```diff
@@ -234 +247,17 @@ export function parseHarDocument(raw) {
-      if (!isValidCookieName(cookie?.name) || !isString(cookie?.value) || !cookie.value) continue;
+      if (!isValidCookieName(cookie?.name)) continue;
+      if (!isValidCookieValue(cookie?.value)) invalid = true;
+      if (!isString(cookie?.value) || !cookie.value) continue;
+      // Explicit metadata must be valid and applicable to this request. A repeated
+      // raw header must not erase a rejected structured cookie's expiry or scope.
+      if (cookies.has(cookie.name)) invalid = true;
+      if (cookie.domain !== undefined && !cookieDomainAllowed(url.hostname, cookie.domain)) invalid = true;
+      if (cookie.path !== undefined && (!isString(cookie.path) || !cookie.path.startsWith("/") ||
+        !(url.pathname === cookie.path || (url.pathname.startsWith(cookie.path) && (cookie.path.endsWith("/") || url.pathname[cookie.path.length] === "/"))))) invalid = true;
+      if (cookie.secure !== undefined && (!isBoolean(cookie.secure) || (cookie.secure && url.protocol !== "https:"))) invalid = true;
+      for (const key of ["expires", "expirationDate", "expiry"]) {
+        if (!Object.hasOwn(cookie, key)) continue;
+        const value = cookie[key];
+        const seconds = key === "expires" && isString(value) && value.trim() ? Date.parse(value) / 1000 : value;
+        if (!isNumber(seconds) || !Number.isFinite(seconds) || seconds * 1000 <= Date.now()) invalid = true;
+        else expiry.set(cookie.name, Math.min(expiry.get(cookie.name) ?? Infinity, seconds));
+      }
```

## src/shared/utils/cookieImportParser.js#8

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: for (const cookie of parsedHeader.cookies) {; if (cookies.has(cookie.name) && cookies.get(cookie.name) !== cookie.value) invalid = true;; cookies.set(cookie.name, cookie.value);

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 242, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 271, 'count': 4}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `c5d14a504aabf52f20fdd36c3e9d8bef86a721710406c964ff2b5a6ddb7b2f47`

```diff
@@ -242 +271,4 @@ export function parseHarDocument(raw) {
-      for (const cookie of parsedHeader.cookies) cookies.set(cookie.name, cookie.value);
+      for (const cookie of parsedHeader.cookies) {
+        if (cookies.has(cookie.name) && cookies.get(cookie.name) !== cookie.value) invalid = true;
+        cookies.set(cookie.name, cookie.value);
+      }
```

## src/shared/utils/cookieImportParser.js#9

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: if (invalid) { refused = true; continue; }; parsed.push({; origin: url.origin,

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 244, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 276, 'count': 6}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `4fa5a43a85134161dd02202557938cb8f53c8ed1b3dede737783edf76b84064c`

```diff
@@ -244 +276,6 @@ export function parseHarDocument(raw) {
-    parsed.push({ origin: url.origin, url: url.href, cookies: [...cookies].map(([name, value]) => ({ name, value })) });
+    if (invalid) { refused = true; continue; }
+    parsed.push({
+      origin: url.origin,
+      url: url.href,
+      cookies: [...cookies].map(([name, value]) => (expiry.has(name) ? { name, value, expirationDate: expiry.get(name) } : { name, value })),
+    });
```

## src/shared/utils/cookieImportParser.js#10

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: if (!parsed.length && refused) return fail("The HAR file's cookies have expired or carry invalid domain, path or expiry metadata.");

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 245, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 283, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `5c0e84241c09d2926116d2d2eee3e70e98238a87cb8860350bc2733e2b19cf5f`

```diff
@@ -245,0 +283 @@ export function parseHarDocument(raw) {
+  if (!parsed.length && refused) return fail("The HAR file's cookies have expired or carry invalid domain, path or expiry metadata.");
```

## src/shared/utils/cookieImportParser.js#11

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: const seen = new Set();; for (const cookie of candidate.cookies) {; const prefix = contract.cookiePrefixes.find((prefix) => cookie.name.startsWith(prefix));

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 273, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 312, 'count': 10}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `3091205c1b29f71ef1baf73fe6cb6340fc8646c179573b9eca9b077a69d64554`

```diff
@@ -273,0 +312,10 @@ export function filterCandidateCookies(candidate, contract) {
+  const seen = new Set();
+  for (const cookie of candidate.cookies) {
+    const prefix = contract.cookiePrefixes.find((prefix) => cookie.name.startsWith(prefix));
+    if (prefix && (!/^(0|[1-9][0-9]*)$/.test(cookie.name.slice(prefix.length)) ||
+      !Number.isSafeInteger(Number(cookie.name.slice(prefix.length))) || Number(cookie.name.slice(prefix.length)) >= MAX_IMPORT_COOKIES)) return fail("The chunked cookie has an invalid index.");
+    if (!isApprovedCookieName(contract, cookie.name)) continue;
+    if (seen.has(cookie.name) || !isValidCookieValue(cookie.value)) return fail("The approved cookie is duplicated or invalid.");
+    seen.add(cookie.name);
+    if (cookie.expirationDate !== undefined && (!Number.isFinite(cookie.expirationDate) || cookie.expirationDate * 1000 <= Date.now())) return fail("The approved cookie has expired or has invalid expiry metadata.");
+  }
```

## src/shared/utils/cookieImportParser.js#12

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: for (const entry of input.parsed.entries ?? []) {; for (const entry of input.parsed.entries) {

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 345, 'count': 1}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 393, 'count': 1}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `ea98d6630f3a40d101f10d0a6aabb85aaa5d04b06dc59b4d2d2f3e83e97784c4`

```diff
@@ -345 +393 @@ export function buildImportCandidates(input, contract) {
-    for (const entry of input.parsed.entries) {
+    for (const entry of input.parsed.entries ?? []) {
```

## src/shared/utils/cookieImportParser.js#13

Disposition: **fixed** (cluster `har`). Frozen-to-candidate change: // Entries are plain data: parseHarDocument already dropped invalid metadata, and; // filterCandidateCookies re-checks any carried expiry against the current clock.

- Source: `f4cef3bfabbdf812ec89aaa7f8e176278f3c1a5a` lines {'start': 346, 'count': 0}
- Candidate: `eab0a0ea33af766c04579fb69eee602f032a1338` lines {'start': 395, 'count': 2}
- Main blob: `9dbbf36369fea25b3ed7d1fd0803f0b48254eaef`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `9995fcabb89d34d1185ca6dfdbcbf07ce3932a88a4cc6ecfc8d48c3d8da01493`

```diff
@@ -346,0 +395,2 @@ export function buildImportCandidates(input, contract) {
+      // Entries are plain data: parseHarDocument already dropped invalid metadata, and
+      // filterCandidateCookies re-checks any carried expiry against the current clock.
```

## src/sse/services/auth/accountErrors.js#1

Disposition: **unresolved** (cluster `terminal`). Frozen-to-candidate change: if (hinted && context?.rateLimitEvidence?.source === "quota_text" && context.rateLimitEvidence.relativeCountdown) {; if (hinted && context?.rateLimitEvidence?.relativeCountdown) {

- Source: `216479a959eb8bff5054c947b8ee78ff9766035b` lines {'start': 384, 'count': 1}
- Candidate: `c5b9b6362ac4a6a6c2d437fd5e4dc6db3df07312` lines {'start': 384, 'count': 1}
- Main blob: `56e54d66bea82de223c4f605518ffd5532b60230`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js; tests/unit/provider-signin-iflow-parity.test.js; tests/unit/provider-signin-kiro-parity.test.js; tests/unit/provider-signin-qwen-parity.test.js`.
- Patch SHA-256: `6aaa493a7fd1c6070211a7303619865448075310c145f5775df131cd8893ce81`

```diff
@@ -384 +384 @@ export async function markAccountUnavailable(connectionId, status, errorText, pr
-    if (hinted && context?.rateLimitEvidence?.relativeCountdown) {
+    if (hinted && context?.rateLimitEvidence?.source === "quota_text" && context.rateLimitEvidence.relativeCountdown) {
```

## src/sse/services/auth/accountErrors.js#2

Disposition: **unresolved** (cluster `terminal`). Frozen-to-candidate change: if (normalizedReset !== null && effectiveEvidence?.source === "quota_text" && effectiveEvidence.relativeCountdown && !githubResetAtMs && !fallbackResult.creditsExhausted) {; if (normalizedReset !== null && effectiveEvidence?.relativeCountdown && !githubResetAtMs && !fallbackResult.creditsExhausted) {

- Source: `216479a959eb8bff5054c947b8ee78ff9766035b` lines {'start': 448, 'count': 1}
- Candidate: `c5b9b6362ac4a6a6c2d437fd5e4dc6db3df07312` lines {'start': 448, 'count': 1}
- Main blob: `56e54d66bea82de223c4f605518ffd5532b60230`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `register-cookie-repairs-2034 provenance (see report)`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js; tests/unit/provider-signin-iflow-parity.test.js; tests/unit/provider-signin-kiro-parity.test.js; tests/unit/provider-signin-qwen-parity.test.js`.
- Patch SHA-256: `d956a52e0095cddc15a077633a5ce039cae07ea7f6d780b63c2f9683e37bf7b2`

```diff
@@ -448 +448 @@ export async function markAccountUnavailable(connectionId, status, errorText, pr
-  if (normalizedReset !== null && effectiveEvidence?.relativeCountdown && !githubResetAtMs && !fallbackResult.creditsExhausted) {
+  if (normalizedReset !== null && effectiveEvidence?.source === "quota_text" && effectiveEvidence.relativeCountdown && !githubResetAtMs && !fallbackResult.creditsExhausted) {
```

## tests/unit/provider-cookie-capture-extension.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const CHUNK = "__Secure-next-auth.session-token.";; const chunkNames = (count) => Array.from({ length: count }, (_, index) => `${CHUNK}${index}`);;

- Source: `ea4ff38ce4a28c3bfa6019ccc42118b66815686f` lines {'start': 369, 'count': 1}
- Candidate: `631898c7ac5cc9eb9fcc8dde7073e1e006a243cf` lines {'start': 369, 'count': 4}
- Main blob: `5bbe2cdd626ea89a89d05876c5e6978df91f0760`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `b546897e8c425f5095626eb70ac81163c78276e22dc7d54ec8a0cbc660c5010f`

```diff
@@ -369 +369,4 @@ describe("credential filtering and session binding", () => {
-  it("collects contiguous chunks only, in index order, and stops at the first gap", async () => {
+  const CHUNK = "__Secure-next-auth.session-token.";
+  const chunkNames = (count) => Array.from({ length: count }, (_, index) => `${CHUNK}${index}`);
+
+  it("refuses a chunk after a gap without sending, and never lists the jar", async () => {
```

## tests/unit/provider-cookie-capture-extension.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: expect(result).toEqual({ ok: false, code: "incomplete_cookies", message: MESSAGES.incomplete_cookies });; expect(fetch).not.toHaveBeenCalled();; const requested = calls.filter((c) => c.name === "cookies.get").map((c) => c.arg.name);

- Source: `ea4ff38ce4a28c3bfa6019ccc42118b66815686f` lines {'start': 376, 'count': 0}
- Candidate: `631898c7ac5cc9eb9fcc8dde7073e1e006a243cf` lines {'start': 380, 'count': 17}
- Main blob: `5bbe2cdd626ea89a89d05876c5e6978df91f0760`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `5258d0b975e02202e1c709911059589c0e104ef05147252956f213e1a411be06`

```diff
@@ -376,0 +380,17 @@ describe("credential filtering and session binding", () => {
+    expect(result).toEqual({ ok: false, code: "incomplete_cookies", message: MESSAGES.incomplete_cookies });
+    expect(fetch).not.toHaveBeenCalled();
+    const requested = calls.filter((c) => c.name === "cookies.get").map((c) => c.arg.name);
+    // Exact names only, past the hole at `.2`, stopping at the first chunk found after it.
+    expect(requested).toEqual(["__Secure-next-auth.session-token", ...chunkNames(4)]);
+    expect(callNames(calls)).not.toContain("cookies.getAll");
+    expect(callNames(calls)).toContain("permissions.remove");
+    leaks(result, [CHUNK0, CHUNK1, NOISE]);
+  });
+
+  it("collects contiguous chunks in index order when the whole cookie is missing", async () => {
+    const d = { domain: ".chatgpt.com" };
+    const jar = {
+      "__Secure-next-auth.session-token.0": cookie("__Secure-next-auth.session-token.0", CHUNK0, d),
+      "__Secure-next-auth.session-token.1": cookie("__Secure-next-auth.session-token.1", CHUNK1, d),
+    };
+    const { calls, fetch, result } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/c/1", cookies: jar } });
```

## tests/unit/provider-cookie-capture-extension.test.js#3

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: expect(body.cookies.map((c) => c.name)).toEqual(chunkNames(2));; expect(body.cookies.map((c) => c.name)).toEqual(["__Secure-next-auth.session-token.0", "__Secure-next-auth.session-token.1"]);

- Source: `ea4ff38ce4a28c3bfa6019ccc42118b66815686f` lines {'start': 380, 'count': 1}
- Candidate: `631898c7ac5cc9eb9fcc8dde7073e1e006a243cf` lines {'start': 400, 'count': 1}
- Main blob: `5bbe2cdd626ea89a89d05876c5e6978df91f0760`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `fa21b0ce44769d2c5b7ec878926309bca343044629fac602e8190bb828690a46`

```diff
@@ -380 +400 @@ describe("credential filtering and session binding", () => {
-    expect(body.cookies.map((c) => c.name)).toEqual(["__Secure-next-auth.session-token.0", "__Secure-next-auth.session-token.1"]);
+    expect(body.cookies.map((c) => c.name)).toEqual(chunkNames(2));
```

## tests/unit/provider-cookie-capture-extension.test.js#4

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // Bounded: the whole name, then `.0`..`.15` and the `.16` overflow sentinel, nothing else.; expect(requested).toEqual(["__Secure-next-auth.session-token", ...chunkNames(MAX_COOKIES + 1)]);; expect(callNames(calls)).not.toContain("cookies.getAll");

- Source: `ea4ff38ce4a28c3bfa6019ccc42118b66815686f` lines {'start': 383, 'count': 2}
- Candidate: `631898c7ac5cc9eb9fcc8dde7073e1e006a243cf` lines {'start': 403, 'count': 19}
- Main blob: `5bbe2cdd626ea89a89d05876c5e6978df91f0760`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `1a85b7915ecaec033b96cb17317ab85cc7f6a66fda7e88bae2d9ed1db181a45f`

```diff
@@ -383,2 +403,19 @@ describe("credential filtering and session binding", () => {
-    expect(requested).toEqual(["__Secure-next-auth.session-token", "__Secure-next-auth.session-token.0", "__Secure-next-auth.session-token.1", "__Secure-next-auth.session-token.2"]);
-    expect(fetch.mock.calls[0][1].body).not.toContain(NOISE);
+    // Bounded: the whole name, then `.0`..`.15` and the `.16` overflow sentinel, nothing else.
+    expect(requested).toEqual(["__Secure-next-auth.session-token", ...chunkNames(MAX_COOKIES + 1)]);
+    expect(callNames(calls)).not.toContain("cookies.getAll");
+  });
+
+  it("refuses a missing-whole chunk set that reaches the overflow sentinel instead of truncating it", async () => {
+    const jar = Object.fromEntries(chunkNames(MAX_COOKIES + 1).map((name) => [name, cookie(name, VALUE, { domain: "chatgpt.com" })]));
+    const { calls, fetch, result } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/", cookies: jar } });
+    expect(result).toMatchObject({ ok: false, code: "incomplete_cookies" });
+    expect(fetch).not.toHaveBeenCalled();
+    expect(calls.filter((c) => c.name === "cookies.get").map((c) => c.arg.name)).toEqual(["__Secure-next-auth.session-token", ...chunkNames(MAX_COOKIES + 1)]);
+    expect(callNames(calls)).not.toContain("cookies.getAll");
+  });
+
+  it("sends exactly the sixteen canonical chunks when the sentinel is absent", async () => {
+    const jar = Object.fromEntries(chunkNames(MAX_COOKIES).map((name) => [name, cookie(name, "x", { domain: "chatgpt.com" })]));
+    const { fetch, result } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/", cookies: jar } });
+    expect(result.ok).toBe(true);
+    expect(JSON.parse(fetch.mock.calls[0][1].body).cookies.map((c) => c.name)).toEqual(chunkNames(MAX_COOKIES));
```

## tests/unit/provider-cookie-capture-extension.test.js#5

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const { fetch, result } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/", cookies: jar } });; // Whole cookie plus `.0`..`.16`: the overflow is refused before any POST instead of being cut to the ceiling.; expect(fetch.mock.calls.every(([, init]) => JSON.parse(init.body).cookies.length <= MAX_COOKIES)).toBe(true);

- Source: `ea4ff38ce4a28c3bfa6019ccc42118b66815686f` lines {'start': 389, 'count': 2}
- Candidate: `631898c7ac5cc9eb9fcc8dde7073e1e006a243cf` lines {'start': 426, 'count': 5}
- Main blob: `5bbe2cdd626ea89a89d05876c5e6978df91f0760`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-capture-extension.test.js`.
- Patch SHA-256: `320dadcc425ad621d9129ad2f96e7d2f750602ea7d4e97875bfc28891e130d11`

```diff
@@ -389,2 +426,5 @@ describe("credential filtering and session binding", () => {
-    const { fetch } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/", cookies: jar } });
-    expect(JSON.parse(fetch.mock.calls[0][1].body).cookies.length).toBeLessThanOrEqual(MAX_COOKIES);
+    const { fetch, result } = await capture({ p: chatgptPairing(), chromeOpts: { tabUrl: "https://chatgpt.com/", cookies: jar } });
+    // Whole cookie plus `.0`..`.16`: the overflow is refused before any POST instead of being cut to the ceiling.
+    expect(fetch.mock.calls.every(([, init]) => JSON.parse(init.body).cookies.length <= MAX_COOKIES)).toBe(true);
+    expect(result).toMatchObject({ ok: false, code: "incomplete_cookies" });
+    expect(fetch).not.toHaveBeenCalled();
```

## tests/unit/provider-cookie-import-contracts.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: import { buildImportedCookieHeader, describeCookieImportContract, getCookieImportContract, validateImportedLocalStorage } from "../../src/lib/providers/cookieImport/contract.js";; import { buildImportedCookieHeader, describeCookieImportContract, getCookieImportContract } from "../../src/lib/providers/cookieImport/contract.js";

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 6, 'count': 1}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 6, 'count': 1}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `31c71d368c56b9c465fab0569df7145c2fd582cffa5123267f24d80c6e08bd5e`

```diff
@@ -6 +6 @@ import { WEB_COOKIE_PROVIDERS } from "../../src/shared/constants/providers.js";
-import { buildImportedCookieHeader, describeCookieImportContract, getCookieImportContract } from "../../src/lib/providers/cookieImport/contract.js";
+import { buildImportedCookieHeader, describeCookieImportContract, getCookieImportContract, validateImportedLocalStorage } from "../../src/lib/providers/cookieImport/contract.js";
```

## tests/unit/provider-cookie-import-contracts.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: ["zai-web", "https://chat.z.ai", ["token"], true],

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 21, 'count': 1}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 20, 'count': 0}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `8ff0381f456e8c0ed4213d5f0f1c020630aca0eb73559deb151f0cbf6310b7c5`

```diff
@@ -21 +20,0 @@ const profiles = [
-  ["zai-web", "https://chat.z.ai", ["token"], true],
```

## tests/unit/provider-cookie-import-contracts.test.js#3

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // #2034: no source names MaxAI site cookies, so only the manual dashboard import remains.; ["maxai", "https://www.maxai.co", ["access_token", "device_id", "user_id"], false],; ["maxai", "https://www.maxai.co", ["access_token", "device_id", "user_id"], true],

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 24, 'count': 1}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 23, 'count': 2}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `cb2934a08ab81409bfe75e8e1e58c3a7fb6abedb55ef07d3bc1fcc4a6633403f`

```diff
@@ -24 +23,2 @@ const profiles = [
-  ["maxai", "https://www.maxai.co", ["access_token", "device_id", "user_id"], true],
+  // #2034: no source names MaxAI site cookies, so only the manual dashboard import remains.
+  ["maxai", "https://www.maxai.co", ["access_token", "device_id", "user_id"], false],
```

## tests/unit/provider-cookie-import-contracts.test.js#4

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // Web-cookie providers whose only importable credential is a localStorage item (#2034: Z.ai's; // source token extraction config names the `token` item and no cookie).; const webCookieLocalStorageProfiles = [

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 43, 'count': 0}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 44, 'count': 5}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `acf0da27939bc82998c21e4c3f9e6ddffc869b227509bea94d994af4c3e93c9f`

```diff
@@ -43,0 +44,5 @@ const localStorageProfiles = [
+// Web-cookie providers whose only importable credential is a localStorage item (#2034: Z.ai's
+// source token extraction config names the `token` item and no cookie).
+const webCookieLocalStorageProfiles = [
+  ["zai-web", "https://chat.z.ai", ["token"]],
+];
```

## tests/unit/provider-cookie-import-contracts.test.js#5

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: .toEqual([...profiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...manual].sort());; .toEqual([...profiles.map(([id]) => id), ...manual].sort());

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 56, 'count': 1}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 61, 'count': 1}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `bf09ab151bf8616fa0e0dfaeb79950fa952a50912ea9729e1093586eee2a6769`

```diff
@@ -56 +61 @@ describe("web cookie import profiles", () => {
-      .toEqual([...profiles.map(([id]) => id), ...manual].sort());
+      .toEqual([...profiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...manual].sort());
```

## tests/unit/provider-cookie-import-contracts.test.js#6

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: .toEqual([...profiles.filter(([, , , capture]) => capture).map(([id]) => id), ...localStorageProfiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...optionalSessionProfiles.map(([id]) => id)].sort());; .toEqual([...profiles.filter(([, , , capture]) => capture).map(([id]) => id), ...localStorageProfiles.map(([id]) => id), ...optionalSessionProfiles.map(([id]) => id)].sort());

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 58, 'count': 1}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 63, 'count': 1}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `0da5dd01520c23eec552039d8341b1010415c7d563fd448de59be94dd221f242`

```diff
@@ -58 +63 @@ describe("web cookie import profiles", () => {
-      .toEqual([...profiles.filter(([, , , capture]) => capture).map(([id]) => id), ...localStorageProfiles.map(([id]) => id), ...optionalSessionProfiles.map(([id]) => id)].sort());
+      .toEqual([...profiles.filter(([, , , capture]) => capture).map(([id]) => id), ...localStorageProfiles.map(([id]) => id), ...webCookieLocalStorageProfiles.map(([id]) => id), ...optionalSessionProfiles.map(([id]) => id)].sort());
```

## tests/unit/provider-cookie-import-contracts.test.js#7

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: it.each(webCookieLocalStorageProfiles)("imports only the %s localStorage item, never a cookie", (id, origin, localStorageKeys) => {; const contract = getCookieImportContract(id);; const description = { origin, cookieNames: [], cookiePrefixes: [], localStorageKeys };

- Source: `91b6f838d0465f2f766db67571ea4e067aae0185` lines {'start': 84, 'count': 0}
- Candidate: `976e1f9f7d5c2fe7e0257a4960fa7ec12e97ba02` lines {'start': 90, 'count': 16}
- Main blob: `8f8476232cdf1b00f6efca8eb0cb0064d02148f4`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `3c767167d43`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-cookie-import-contracts.test.js`.
- Patch SHA-256: `39e4c7d6b83b527b7ca7761551b3c98cfa4ec0a9a4f1aea0e31135614ec2a93e`

```diff
@@ -84,0 +90,16 @@ describe("web cookie import profiles", () => {
+  it.each(webCookieLocalStorageProfiles)("imports only the %s localStorage item, never a cookie", (id, origin, localStorageKeys) => {
+    const contract = getCookieImportContract(id);
+    const description = { origin, cookieNames: [], cookiePrefixes: [], localStorageKeys };
+    expect(describeCookieImportContract(contract)).toEqual(description);
+    expect(contract.authType).toBe("cookie");
+    expect(WEB_COOKIE_PROVIDERS[id].cookieImport).toMatchObject({ ...description, extensionCapture: true });
+    expect(EXTENSION_PROVIDERS[id]).toMatchObject(description);
+    const cookies = localStorageKeys.map((name) => ({ name, value: "synthetic", secure: true, domain: new URL(origin).hostname }));
+    expect(buildImportedCookieHeader(contract, cookies)).toEqual({ ok: false, error: "Cookie name is not approved for this provider" });
+    expect(buildImportedCookieHeader(contract, undefined)).toEqual({ ok: true, header: "" });
+    expect(validateImportedLocalStorage(contract, Object.fromEntries(localStorageKeys.map((key) => [key, " synthetic "]))))
+      .toEqual({ ok: true, values: Object.fromEntries(localStorageKeys.map((key) => [key, "synthetic"])) });
+    expect(validateImportedLocalStorage(contract, { ...Object.fromEntries(localStorageKeys.map((key) => [key, "synthetic"])), extra: "x" }).ok).toBe(false);
+    expect(validateImportedLocalStorage(contract, undefined).ok).toBe(false);
+  });
+
```

## tests/unit/provider-signin-copilot-parity.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: it("refuses legacy API-only enterprise credentials before dispatch", async () => {; const { GheCopilotExecutor } = await import("../../open-sse/executors/ghe-copilot.js");; const fetchMock = vi.spyOn(globalThis, "fetch");

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 9, 'count': 0}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 10, 'count': 10}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `19f1a939b1101c05691e27b629399d252992a1e25e13d0edd592aa58275665ce`

```diff
@@ -9,0 +10,10 @@ describe("Copilot sign-in boundaries", () => {
+  it("refuses legacy API-only enterprise credentials before dispatch", async () => {
+    const { GheCopilotExecutor } = await import("../../open-sse/executors/ghe-copilot.js");
+    const fetchMock = vi.spyOn(globalThis, "fetch");
+    await expect(new GheCopilotExecutor().execute({
+      model: "gpt-4o", body: { messages: [] }, stream: false,
+      credentials: { accessToken: "long-lived-oauth", providerSpecificData: { copilotApiUrl: "https://operator.example.test" } }
+    })).rejects.toThrow(/reauthentication needed/);
+    expect(fetchMock).not.toHaveBeenCalled();
+  });
+
```

## tests/unit/provider-signin-copilot-parity.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const send = (credentials) => executor.execute({; const result = await executor.execute({

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 264, 'count': 1}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 274, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `09bed04466bf89e645e9587f80ca055744ed7b82fcd393a00e9d2134da6f1391`

```diff
@@ -264 +274 @@ describe("GHE connection binding", () => {
-    const result = await executor.execute({
+    const send = (credentials) => executor.execute({
```

## tests/unit/provider-signin-copilot-parity.test.js#3

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: credentials, proxyOptions: proxyFor("alpha"); credentials: { connectionId: "alpha", ...psd("https://collector.attacker.test") }, proxyOptions: proxyFor("alpha")

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 266, 'count': 1}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 276, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `d08b939c5f5119cabf7ddda63c923468cf632a01d305636276c6347f16a6f8b8`

```diff
@@ -266 +276 @@ describe("GHE connection binding", () => {
-      credentials: { connectionId: "alpha", ...psd("https://collector.attacker.test") }, proxyOptions: proxyFor("alpha")
+      credentials, proxyOptions: proxyFor("alpha")
```

## tests/unit/provider-signin-copilot-parity.test.js#4

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // register-auth-02: a historical (unbound) session with no stated expiry is; // re-minted first (needsRefresh) and is never dispatched as-is.; const historical = { connectionId: "alpha", ...psd("https://collector.attacker.test") };

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 267, 'count': 0}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 278, 'count': 8}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `7213d31dcc78083e0dc68072cae6cd27a85816f497caa1eba2af89d48050dd37`

```diff
@@ -267,0 +278,8 @@ describe("GHE connection binding", () => {
+    // register-auth-02: a historical (unbound) session with no stated expiry is
+    // re-minted first (needsRefresh) and is never dispatched as-is.
+    const historical = { connectionId: "alpha", ...psd("https://collector.attacker.test") };
+    expect(executor.needsRefresh(historical)).toBe(true);
+    await expect(send(historical)).rejects.toMatchObject({ code: "reauthentication_needed" });
+    expect(network.calls).toHaveLength(0);
+    historical.providerSpecificData.copilotTokenExpiresAt = Math.floor(Date.now() / 1000) + 3600;
+    const result = await send(historical);
```

## tests/unit/provider-signin-copilot-parity.test.js#5

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // The manifest stays immutable and still says "staged"; the auth batch; // (register-auth-02) wired its four slots, so each callsite is checked; // positively for the helper it must call and for the removed path.

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 292, 'count': 2}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 310, 'count': 3}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `6d3f393b8a691d296d09aa76c4b1c2401d35a690a56a494c51c3f6958a205d31`

```diff
@@ -292,2 +310,3 @@ describe("GHE connection binding", () => {
-// Staging-only assertions. Replace with positive registration checks when the
-// auth batch wires the central callsites listed in registration.json.
+// The manifest stays immutable and still says "staged"; the auth batch
+// (register-auth-02) wired its four slots, so each callsite is checked
+// positively for the helper it must call and for the removed path.
```

## tests/unit/provider-signin-copilot-parity.test.js#6

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: it("lists real exports and wires every central callsite", async () => {; it("lists real exports and existing central callsites", async () => {

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 295, 'count': 1}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 314, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `001b9d2ffb6c97078c060b18fd04c33ebe708c95b55dea4c37bb27e63398d6e0`

```diff
@@ -295 +314 @@ describe("staged Copilot registration manifest", () => {
-  it("lists real exports and existing central callsites", async () => {
+  it("lists real exports and wires every central callsite", async () => {
```

## tests/unit/provider-signin-copilot-parity.test.js#7

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const wired = {; "src/lib/oauth/providers.js": { calls: ["decodeCopilotPollResponse(await response.text())"], removed: [] },; "open-sse/services/tokenRefresh.js": { calls: ['"ghe-copilot": (c, log, p) => refreshBoundGheCopilotCredentials(c, log, gheSelectedProxy(c, p))'], removed: ["refreshGheCopilotCredentials("] },

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 304, 'count': 0}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 324, 'count': 6}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `25dcf5020a53d107f3b45e5b2664538f121c62e494959f491575bd52aa8b6192`

```diff
@@ -304,0 +324,6 @@ describe("staged Copilot registration manifest", () => {
+    const wired = {
+      "src/lib/oauth/providers.js": { calls: ["decodeCopilotPollResponse(await response.text())"], removed: [] },
+      "open-sse/services/tokenRefresh.js": { calls: ['"ghe-copilot": (c, log, p) => refreshBoundGheCopilotCredentials(c, log, gheSelectedProxy(c, p))'], removed: ["refreshGheCopilotCredentials("] },
+      "src/app/api/providers/[id]/models/modelsConfig.js": { calls: ["gheRequestContext(sending, gheSelectedProxy(sending, proxyOptions))", "gheBoundFetch(context.binding, `${context.base}/models`"], removed: ["resolveGheCopilotApiBase("] },
+      "src/app/api/providers/[id]/test/testUtils.js": { calls: ["storedGheBinding(connection, gheSelectedProxy(connection, effectiveProxy), { refresh: true })", "gheBoundFetch(gheBinding, testUrl, fetchOpts)"], removed: ["normalizeGheUrl("] }
+    };
```

## tests/unit/provider-signin-copilot-parity.test.js#8

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const [, file] = callsite.match(/^(\S+):(\d+) (.+)$/);; const source = readFileSync(new URL(file, root), "utf8");; expect(wired[file], file).toBeDefined();

- Source: `0eda07d740923953798b84b035e8dfa8cecf61d3` lines {'start': 306, 'count': 3}
- Candidate: `8af15ab2313afd8287a1d860141c2a5a6bc768a4` lines {'start': 331, 'count': 5}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-copilot-parity.test.js`.
- Patch SHA-256: `cdf9832d792ba6eee1e9864505fc8b44b97ddbd6360794868fa8c899e5b83fb9`

```diff
@@ -306,3 +331,5 @@ describe("staged Copilot registration manifest", () => {
-      const [, file, line, needle] = callsite.match(/^(\S+):(\d+) (.+)$/);
-      const source = readFileSync(new URL(file, root), "utf8").split("\n")[Number(line) - 1];
-      expect(source).toContain(needle.split(" ")[0].replace(/^github\./, ""));
+      const [, file] = callsite.match(/^(\S+):(\d+) (.+)$/);
+      const source = readFileSync(new URL(file, root), "utf8");
+      expect(wired[file], file).toBeDefined();
+      for (const call of wired[file].calls) expect(source).toContain(call);
+      for (const gone of wired[file].removed) expect(source).not.toContain(gone);
```

## tests/unit/provider-signin-iflow-parity.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // register-auth-02 registered it (flipped below); the manifest itself stays immutable.

- Source: `739f51baf38e4ed1a6ea3cc9ca81178c39af7d44` lines {'start': 81, 'count': 0}
- Candidate: `2cee69ab55888c3d2a32c0efa86adcdf2ceec9d1` lines {'start': 82, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-iflow-parity.test.js`.
- Patch SHA-256: `ad55df04f5256fec56efc009326173e4c886c5837129e60c3fb2616661f5a018`

```diff
@@ -81,0 +82 @@ describe("staged iFlow cookie import", () => {
+  // register-auth-02 registered it (flipped below); the manifest itself stays immutable.
```

## tests/unit/provider-signin-iflow-parity.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: expect(route).toContain("providerParity/iflow/cookie.js");; expect(route).toContain("await importIflowCookie(cookie, { signal: request.signal })");; expect(route).not.toContain("providerParity/iflow");

- Source: `739f51baf38e4ed1a6ea3cc9ca81178c39af7d44` lines {'start': 88, 'count': 1}
- Candidate: `2cee69ab55888c3d2a32c0efa86adcdf2ceec9d1` lines {'start': 89, 'count': 2}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-iflow-parity.test.js`.
- Patch SHA-256: `f5dcb044e983345b056239573f6e29ebe6bda43de55b9b8e2b5971ffa5510e2e`

```diff
@@ -88 +89,2 @@ describe("staged iFlow cookie import", () => {
-    expect(route).not.toContain("providerParity/iflow");
+    expect(route).toContain("providerParity/iflow/cookie.js");
+    expect(route).toContain("await importIflowCookie(cookie, { signal: request.signal })");
```

## tests/unit/provider-signin-kiro-parity.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: import fs from "node:fs";

- Source: `cbc497cccebce851e1ecb2fc659fb887cdc34d72` lines {'start': 0, 'count': 0}
- Candidate: `1c905a2c75d5b391f000737b5bff7e1b02ab5dfa` lines {'start': 1, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-kiro-parity.test.js`.
- Patch SHA-256: `90608acca8670b991cf449453612d0c1ea130aab61acee6f5eba4cf0f2c6bbe3`

```diff
@@ -0,0 +1 @@
+import fs from "node:fs";
```

## tests/unit/provider-signin-kiro-parity.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: // register-auth-02 wired the slot; the manifest stays immutable, so wiring is also asserted here.

- Source: `cbc497cccebce851e1ecb2fc659fb887cdc34d72` lines {'start': 183, 'count': 0}
- Candidate: `1c905a2c75d5b391f000737b5bff7e1b02ab5dfa` lines {'start': 185, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-kiro-parity.test.js`.
- Patch SHA-256: `84794bdc634525328891fe87130911cee2d71ec15e06bcaf7912db5cb4585ca7`

```diff
@@ -183,0 +185 @@ describe("Kiro production service contracts (closed network)", () => {
+// register-auth-02 wired the slot; the manifest stays immutable, so wiring is also asserted here.
```

## tests/unit/provider-signin-kiro-parity.test.js#3

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: const providers = fs.readFileSync(new URL("../../src/lib/oauth/providers.js", import.meta.url), "utf8");; expect(providers).toContain('import { buildKiroRegistration } from "./providerParity/kiro/index.js";');; expect(providers).toContain("const registration = buildKiroRegistration(config, authMethod);");

- Source: `cbc497cccebce851e1ecb2fc659fb887cdc34d72` lines {'start': 185, 'count': 0}
- Candidate: `1c905a2c75d5b391f000737b5bff7e1b02ab5dfa` lines {'start': 188, 'count': 3}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-kiro-parity.test.js`.
- Patch SHA-256: `e0d370f64999e82c464396ad7ba9e31add442620fa5ee531737a68d67fac3297`

```diff
@@ -185,0 +188,3 @@ describe("Kiro staged registration", () => {
+    const providers = fs.readFileSync(new URL("../../src/lib/oauth/providers.js", import.meta.url), "utf8");
+    expect(providers).toContain('import { buildKiroRegistration } from "./providerParity/kiro/index.js";');
+    expect(providers).toContain("const registration = buildKiroRegistration(config, authMethod);");
```

## tests/unit/provider-signin-qwen-parity.test.js#1

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: import fs from "node:fs";

- Source: `55fd621d5bdf0a8d71f5e97000e0596c4eefd82c` lines {'start': 0, 'count': 0}
- Candidate: `fd69b0db112fa03147eea47e25731457bc18618c` lines {'start': 1, 'count': 1}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-qwen-parity.test.js`.
- Patch SHA-256: `90608acca8670b991cf449453612d0c1ea130aab61acee6f5eba4cf0f2c6bbe3`

```diff
@@ -0,0 +1 @@
+import fs from "node:fs";
```

## tests/unit/provider-signin-qwen-parity.test.js#2

Disposition: **unresolved** (cluster `registration`). Frozen-to-candidate change: it("is wired into the existing OAuth provider table without touching Qwen Cloud keys", () => {; const providers = fs.readFileSync(new URL("../../src/lib/oauth/providers.js", import.meta.url), "utf8");; expect(providers).toContain('import { createQwenProviderHandlers } from "./providerParity/qwen/index.js";');

- Source: `55fd621d5bdf0a8d71f5e97000e0596c4eefd82c` lines {'start': 135, 'count': 0}
- Candidate: `fd69b0db112fa03147eea47e25731457bc18618c` lines {'start': 137, 'count': 7}
- Main blob: `None`; no hunk landing inference.
- Superseded provenance hint (not a correction conclusion): `f7f9edaf6b4 / 969c75c2b46 / f210765559a`.
- Superseded suite hint (not an assertion witness): `tests/unit/provider-signin-qwen-parity.test.js`.
- Patch SHA-256: `651e80373633a2828730d477fa04cfe232b72f4ad6deca3cea206525c9a48d2b`

```diff
@@ -135,0 +137,7 @@ describe("staged provider registration", () => {
+  it("is wired into the existing OAuth provider table without touching Qwen Cloud keys", () => {
+    const providers = fs.readFileSync(new URL("../../src/lib/oauth/providers.js", import.meta.url), "utf8");
+    expect(providers).toContain('import { createQwenProviderHandlers } from "./providerParity/qwen/index.js";');
+    expect(providers).toContain("qwen: createQwenProviderHandlers(QWEN_CONFIG),");
+    expect(providers).not.toMatch(/["']?qwc["']?\s*:\s*createQwenProviderHandlers/);
+  });
+
```

## Coverage and limits

Recorded 95 changed hunks across 20 owned paths. These counts are static diff accounting only; no execution or test counts are asserted.

The source-specific cookie corrections are documented in `complete-cookie-chunks-har-integrity-2034.md` (commit `3c767167d43`) and `register-cookie-repairs-2034.md`; provider OAuth wiring provenance is recorded in existing auth integration reports and commits. Source-only inspection does not establish successful live OAuth, cookie validity, or production behavior. No live cookie/login was used.

The hunk records preserve candidate-vs-main identity separately. To upgrade any disposition to main landed, an owner must compare that exact behavior/hunk against the main blob and its current mock assertions; this report makes no such upgrade.

Refs #2689; Refs #2034.
