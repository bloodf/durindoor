---
title: TokenRouter
description: Connect a TokenRouter API key and optionally a Management Key for per-key quota and USD wallet tracking.
---

# TokenRouter

Create an API key at [TokenRouter](https://tokenrouter.com). In the dashboard, add a
**TokenRouter** provider connection, paste the key, and save it. The free tier includes the
MiniMax 3 model, and the live `/v1/models` catalog is fetched on refresh.

Use the complete provider-qualified ID, for example `tokenrouter/anthropic/claude-sonnet-4.6`.
Vendor prefixes remain part of the upstream model ID.

## Management Key (optional)

A connection can also store a **Management Key**, a second credential used only to read
quotas. Add it when creating the connection, or later from **Edit Connection**. It is stored
encrypted as its own connection field, separate from the inference API key, and it is never
returned to the browser: the edit field always starts blank, and leaving it untouched keeps
the stored key. Clearing it and saving removes it.

The Management Key is never validated with an inference request, and the inference key is
never sent to the Management API.

## Quota rows

With a Management Key saved, the usage page shows one row per TokenRouter API key plus the
account wallet:

- **Key rows** show the used and total quota. An unlimited key shows the used amount against
  an open-ended total, and a key with no expiry shows **Never expires**; an expiring key
  shows its expiry as a hard deadline.
- **Account Balance** shows the USD wallet (top-up balance plus voucher amount) as a credit
  figure rather than a percentage bar.

Without a Management Key the connection still works for inference, and the usage page reports
that the TokenRouter Management Key is unavailable.

## Limits

- Only the first 100 API keys are read; a larger account shows a notice beside the rows.
- A failed wallet read is reported as a notice and the key rows still render; no balance is
  invented.
- A relay (Vercel relay) connection cannot read usage, because the relay would receive the
  Management Key header. Selected connection proxies are used with strict routing and never
  fall back to a direct connection.
- An invalid or unauthorized key answers with a message instead of quota rows.

The Management API field names and behavior come from the upstream port and were verified
only against offline fixtures; DurinDoor has not validated them against a live TokenRouter
account.
