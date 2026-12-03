# Google Flow video (not supported)

Google Flow (`googleflow`, alias `flow`) is registered so that a request for it
gets a clear answer. It does not generate video.

Every `POST /v1/video/generations` request for `googleflow/<model>` or
`flow/<model>` answers HTTP 501 with this message:

> Google Flow video generation requires a browser-session transport
> (Flow/Cloud Code session with reCAPTCHA) and is not supported over the stored
> OAuth bearer. Generate video via labs.google/flow directly for now.

Nothing is sent to Google, no connection is selected or marked unavailable, and
no usage is recorded. Flow has no connection of its own, is hidden from the
provider list, and is not used by the default video route or auto models.
`/v1/videos` does not serve it.

The listed model ids are `veo-3.1-generate`, `veo-3.1-fast-generate` and
`veo-3.0-generate`. To generate Veo video through DurinDoor, use a provider
that supports it, such as Vertex AI.
