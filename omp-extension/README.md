# DurinDoor omp extension

Discovers DurinDoor models at session start and registers them in omp's in-memory model registry. Use `/durindoor-refresh` after gateway model changes.

## Install

Copy this directory into omp's user extension directory. The copy is self-contained: it includes `typeChecks.js` and does not import the DurinDoor source tree.

```bash
mkdir -p ~/.omp/agent/extensions/
cp -r omp-extension ~/.omp/agent/extensions/durindoor
```

Restart omp after installing.

## Configure

Set these environment variables before starting omp:

- `DURINDOOR_BASE_URL`: OpenAI-compatible API base URL. Defaults to `http://127.0.0.1:20128/v1`, the gateway port from `UPDATER_CONFIG.appPort` and the CLI install docs. Set this when the gateway listens elsewhere.
- `DURINDOOR_API_KEY`: Optional DurinDoor API key used for discovery and model requests. Leave unset when the gateway permits unauthenticated access. The extension logs whether a key is present and does not log the key itself.

```bash
export DURINDOOR_BASE_URL=http://127.0.0.1:20128/v1
export DURINDOOR_API_KEY=YOUR_DURINDOOR_KEY
omp
```

## Model capability mapping

omp always calls DurinDoor through `/v1/chat/completions`, so every discovered model is registered as `api: openai-completions`. DurinDoor is the translation boundary: it converts Chat Completions requests and OpenAI reasoning-effort labels to each model's upstream transport and native thinking shape.

| DurinDoor `/v1/models` field | omp model field |
| --- | --- |
| `id` | `id`, `name` (provider-qualified value preserved) |
| `capabilities.contextWindow` | `contextWindow` |
| `capabilities.maxOutput` | `maxTokens` |
| `capabilities.vision` | `input` includes `image` |
| `capabilities.tools` | `supportsTools` |
| `capabilities.reasoning` | `reasoning` and `thinking` availability |
| `capabilities.thinkingEfforts` | Declared omp effort literals, in order, before the format fallback. Unsupported labels such as `none` are dropped |
| `capabilities.thinkingFormat` | Supported omp `thinking.efforts` when `thinkingEfforts` has no supported literal; wire `compat.thinkingFormat` stays `openai` because gateway translates it |
| `capabilities.thinkingCanDisable` | `thinking.requiresEffort` when false |

omp exposes per-effort thinking budgets, but they apply to direct budget-based provider transports. This extension deliberately does not map DurinDoor's `thinkingRange`: omp speaks effort labels over Chat Completions, and DurinDoor owns native budget selection and range clamping.


## Test

Run the extension's Bun-only package script from the repository root:

```bash
cd omp-extension && bun test
```

## Verify

Start omp, then watch today's log for the `DurinDoor models refreshed` entry:

```bash
tail -f ~/.omp/logs/omp.$(date +%F).*.log
```

If DurinDoor is stopped or returns invalid model metadata, omp logs a warning and continues starting without DurinDoor models.
