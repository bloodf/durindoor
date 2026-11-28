# Trusted combo prompt and key saver runtime

Chat now applies the canonical saver policy and the combo `customPrompt` record through the existing caller path. This is the runtime handoff for frozen #5203 (`fe601c799ea2b5fa28b98f18360ae0a48b6bfc63`) and the prompt half of #5433 (`4ee6fdc64eda9dd7e78d62324b49c52bfab7a1d7`). It does not add storage.

## Saver policy

[chat.js](../../../src/sse/handlers/chat.js) calls [resolveKeyTokenSaverFlags](../../../src/lib/tokenSaver/keyPolicy.js) once, on the authenticated key row already loaded for the request. The four flags are `rtkEnabled`, `headroomEnabled`, `cavemanEnabled`, and `ponytailEnabled`.

- Override off, a missing saver, or no key: the flags copy the global module booleans from that same settings read.
- Override on: each flag is `enabled && moduleFlag`.
- A malformed stored saver returns HTTP 500. It does not inherit globals.
- The request body is not a source. The raw key is not read again. Settings are not written.

[dispatch.js](../../../src/sse/handlers/chat/singleModel/dispatch.js) uses that snapshot for every account attempt. Direct, nested, fusion, and the single-model transient retry closure all receive the same object from [combo.js](../../../src/sse/handlers/chat/combo.js). Levels, Headroom URL, pxpipe, and `compressionEnabled` / `compressionEngines` stay on settings. Header-off still wins inside [chatCore.js](../../../open-sse/handlers/chatCore.js): both `x-durindoor-token-saver: off` and `x-9router-token-saver: off` skip savers, and the local `/ponytail-help` interceptor stays on that header check. Cursor still runs RTK once, before translation, and only when the resolved `rtkEnabled` flag is on.

## Combo prompt

`getComboForModel` is the record API. When the record has `customPrompt`, a trimmed nonempty string replaces the inherited prompt and forces the global prompt slot on. A missing property (legacy row), `null`, a non-string, or a blank string inherits. Nested dispatch applies the child record on top of the parent, then the global prompt and `customPromptEnabled`.

`settings.comboPrompts` stays the ordered map injected by `appendComboPrompt`. `comboStrategies.customPrompt` is not read. Body `customPrompt` and body `tokenSaver` are not read.

This checkout's combo repository does not return `customPrompt` from SQL. Migration 39 owns that column. Until it lands, a real row inherits the global prompt. The runtime test supplies the string or `null` on the record returned by `getComboForModel`. That is not proof of relational persistence.

## Still required

Dashboard editing for the six saver booleans and for per-combo `customPrompt` is still required after the #2705 and #2738 file handoffs. The ChatGPT-plan dispatch in `providerHooks.js` still does not receive the four flags. This wiring is not whole-head parity with either frozen commit.
