# TTOken

TTOken (`ttoken`) is an API-key chat provider. DurinDoor sends every TTOken
request to `https://api.ttoken.dev/v1/chat/completions`.

## Connection

1. Create a **Gateway** product API key at
   [ttoken.dev/dashboard/keys](https://ttoken.dev/dashboard/keys).
2. In DurinDoor, add a TTOken connection and paste the key as its API key.

DurinDoor checks the key against `https://api.ttoken.dev/v1/models` only. If that
list fails with a 429, a redirect or a 5xx error, DurinDoor does not send a test
chat message. Test messages could be charged to a prepaid balance.

## Clients

OpenAI clients (`/v1/chat/completions`) and Anthropic clients
(`/v1/messages`) both work. DurinDoor converts each request to OpenAI chat
completions and sends it to the chat completions endpoint. It never uses a
TTOken messages or responses endpoint.

## Model ids

Model ids keep their vendor prefix after `ttoken/`. Only the first slash is
read as the provider separator:

| You request | DurinDoor sends |
| --- | --- |
| `ttoken/deepseek/deepseek-v4.1-flash` | `deepseek/deepseek-v4.1-flash` |
| `ttoken/ttoken/auto` | `ttoken/auto` |
| `ttoken/auto` | `auto` |

The seeded auto entry is `ttoken/ttoken/auto`. Asking for `ttoken/auto` sends
`auto`. We have not verified which spelling TTOken accepts.

Images are passed through only for the four vendor models in the built-in list.
DurinDoor does not claim image support for TTOken. For `ttoken/ttoken/auto`, and for ids DurinDoor does not know, DurinDoor replaces
images with a text placeholder.

## Model list

Each key can see a different model list. The **Models** page asks TTOken with
the connection's own key every time, follows no redirect and does not cache the answer.
With several TTOken connections, synced model lists are stored separately for
each connection. A client API key limited to one connection never sees another
connection's models.

The built-in list (`deepseek/deepseek-v4.1-flash`, `z-ai/glm-5.3-flash`,
`qwen/qwen3.8-27b`, `netra/deepseek-v4.1-flash-netra`, `ttoken/auto`) is only an
offline default. It does not show what a key can run, and it does not check a
key.

## Errors

| Status | Meaning |
| --- | --- |
| 401 | TTOken rejected the key. |
| 403 | TTOken refused the key. Check that it is a Gateway product key. This is not a quota message. |
| 429 | Rate limited. |
| 5xx | TTOken is unavailable. |

DurinDoor does not pass TTOken error bodies through from model listing. We do not
know the status or wording TTOken uses when a balance runs out, so DurinDoor has
no TTOken-specific quota handling.
