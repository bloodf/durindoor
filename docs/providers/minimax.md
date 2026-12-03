# MiniMax video

The existing MiniMax provider (`minimax`) serves video on two endpoints:

- `POST /v1/videos`: the asynchronous job proxy. It returns a job id that you
  poll. Its models and behavior are unchanged.
- `POST /v1/video/generations`: one synchronous request that creates a MiniMax
  v1 video task, polls it and answers with the result URL.

This page covers the synchronous endpoint. `minimax-cn` and `minimax-code` are
not covered.

## Connect

Use the same MiniMax API key connection as chat. The selected connection's
key is sent as `Authorization: Bearer <key>`, and only to
`https://api.minimax.io`. A base URL saved on the connection does not change
that host, and redirects are refused.

## Models

| Model | Text-to-video | With a first frame |
| --- | --- | --- |
| `minimax/MiniMax-Hailuo-2.3` | 6 s at 768P or 1080P, 10 s at 768P | 6 s at 768P or 1080P, 10 s at 768P |
| `minimax/MiniMax-Hailuo-02` | 6 s at 768P or 1080P, 10 s at 768P | 6 s at 512P, 768P or 1080P, 10 s at 512P or 768P |
| `minimax/T2V-01-Director` | 6 s at 720P | not offered |

Other MiniMax video rows (H3, H3 Max, Hailuo 2.3 Fast) run on `/v1/videos` only
and are refused here.

## Request

`model` and `prompt` (at most 2,000 characters). Optional: `duration`,
`resolution`, a first frame (public `https` URL), `prompt_optimizer` and
`fast_pretreatment`. `timeout_ms` (up to 600,000; default 300,000) and
`poll_interval_ms` (1,000 to 120,000; default 5,000) bound the gateway's own
wait and are not sent to MiniMax.

The answer is `{ created, data: [{ url, format: "mp4" }] }`. The URL must be
public `https` and is returned without being downloaded. `response_format`
`url` is the only format.

## Results and usage

A combination the model does not offer is refused with 400 before anything is
sent. A refused key returns 401, spent credits 402 (marking only the selected
connection) and a rate limit 429. MiniMax application errors reported on HTTP
200 are handled the same way. Usage records one video per success, with
unknown cost. A task whose outcome is unknown after the submit (a timeout,
cancellation or an unreadable answer) is recorded once on the selected
connection with unknown cost and is never retried on another account, model or
combo member. Error messages never echo the key, the prompt or MiniMax's own
error text.
