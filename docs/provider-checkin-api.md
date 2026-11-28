# Provider check-in API

Provider check-in is disabled by default. Only the persisted `autoCheckin` setting
can opt in; an absent or malformed value is disabled. An unrelated
`providerCheckin.enabled` setting grants no access or dispatch. Importing modules, reading status,
changing settings, or starting DurinDoor does not start scheduled check-ins.
The dashboard controls, navigation, and startup lifecycle wiring remain pending;
this API/persistence integration alone is **INCOMPLETE** for that feature.
This is account-only functionality; no live provider claims were tested.

Use an authenticated dashboard operator session or the existing machine-bound
CLI token. Application inference keys do not grant this endpoint access.
Browser mutations must follow the dashboard's existing same-origin policy;
the existing CLI exception and absent-Origin policy also apply.

- `GET /api/checkin`: configuration and `lifecycle: "stopped"`; no outbound call,
  opt-in, settings write, reservation, or background scheduling.
- `PATCH /api/checkin`: persist an explicit configuration through the existing
  settings repository as `autoCheckin`. Example: `{"enabled":true,"selections":[{"provider":
  "codebuddy-cn","accountId":"YOUR_EXISTING_CONNECTION_ID"}]}`. Select only active
  existing connections with the exact provider/region. Maximum: 100 selections.
  MiniMax additionally requires `"timezoneId":"Asia/Shanghai"` (valid IANA zone).
  Supported account providers: `codebuddy-cn`, `codebuddy-intl`, `qoder`,
  `qoder-cn`, `minimax-code`. MiniMax Code must already have `region: "cn"` and
  `enableSessionDispatch: true` in its existing provider metadata. International
  MiniMax accounts and the `minimax` API-key provider are ineligible; their
  credentials are never sent to the frozen CN account endpoint. CodeBuddy
  International requires an existing account access token; API keys are not
  substituted for account credentials.
- `POST /api/checkin` with `{"mode":"probe"}`: explicitly inspect the selected
  accounts without claiming or reserving a daily claim.
- `POST /api/checkin` with `{"mode":"claim"}`: explicitly claim for persisted
  opted-in accounts. It never accepts caller credentials, proxy overrides, other
  account IDs, refresh/replay flags, or a force option.
- Disable with `PATCH` body `{"enabled":false,"selections":[]}`. Active explicit
  requests check cancellation every 100ms and before/after each outbound step;
  request abort also cancels transport. No future scheduler is activated here.

`claimed` and `already-claimed` are the only proved success statuses. `unknown`,
`failed`, `inactive`, an empty result list, or HTTP 503 never prove credit.
Disabled actions return 409; invalid bodies/selections return 400. Mutations and
probes serialize across processes; concurrent requests fail closed with 503.
Requests have bounded body reads and action deadlines. Selected connections use
existing credential decryption and effective proxy routing without token refresh.

Permanent SHA-256 fences live under `DATA_DIR/provider-checkin-reservations`.
They contain no credentials or raw account IDs and require a local filesystem
supporting exclusive create, mkdir, and fsync. Capacity is 10,000 fences. Unknown
or failed attempts retain their fence, including failures before dispatch;
this can conservatively miss a day. A crashed `.lock` or `.action` directory
fails closed after restart. Do not delete fences or stale locks to retry an
uncertain claim. Recovery requires separate explicit operator reconciliation;
no automatic expiry, replay, cleanup, or recovery policy is installed.
