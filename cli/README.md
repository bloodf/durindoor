# DurinDoor CLI

The `durindoor` package installs and runs the self-hosted DurinDoor AI gateway.

Requires Node.js `>=24.22.2 <25`; the package installs with npm. Start a local instance with an explicit loopback address:

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
export INITIAL_PASSWORD="CHANGE_ME_STRONG_PASSWORD"
npm install --global durindoor
durindoor --host 127.0.0.1
```

Launcher options include `--host <host>` (`-H`) and `--port <port>` (`-p`). Both
require a value; the port must be an integer from 1 through 65535. Use
`--headless` to run without a browser, tray or interactive menu.
The terminal UI sends API requests to the selected listener host and port. For
wildcard hosts (`0.0.0.0` or `::`), it uses the corresponding loopback address.

Replace the password before running the command. Keep the signing secret stable across restarts. Open `http://localhost:20128/dashboard`, sign in, connect a provider, and create a gateway key.

For unattended startup, use `durindoor --headless --skip-update --host 127.0.0.1`.
`--headless` disables the browser, tray preparation and tray launch, and interactive menu.
It overrides `--tray` regardless of flag order and clears inherited `TRAY_MODE`.
Worker crash restarts, validated handoff and MITM recovery remain active in headless mode.
Without `--headless`, detached `--skip-update` launches retain the existing tray fallback;
`--no-browser` keeps its existing meaning and does not select headless mode.
Tray preparation runs when the interactive or tray UI initializes. A loadable tray
implementation already supplied through the package or `NODE_PATH` avoids runtime installation.
Headless mode still checks required SQLite fallback assets. It does not promise offline
startup when SQL.js WASM or other selected runtime dependencies are missing.

The CLI performs startup cleanup before launching. Use the [CLI reference](../docs/reference/cli.mdx) for flags, updates, tray behavior, port handling, and recovery. Follow [Installation](../docs/getting-started/installation.mdx) for other install methods and first-run configuration.

If the requested port is already taken, startup stops a listener only when that listener is still a verified stale DurinDoor or legacy 9router process from this installation at the moment of the stop. A foreign listener, a listener DurinDoor cannot verify, and a listener whose command changes before the stop are left running, and startup exits with an error instead of taking the port. The launcher's own process, its ancestors, and PID 1 are never stopped.

- [First request](../docs/getting-started/first-request.mdx)
- [npm package](https://www.npmjs.com/package/durindoor)
- [Docker image](https://github.com/bloodf/durindoor/pkgs/container/durindoor)
- [MIT license](LICENSE)

## Read a local combo from scripts

With the gateway already running, use its combo ID (not its name):

```bash
durindoor admin combos get <id>
durindoor admin combos get <id> --port 20129
```

This prints the existing `/api/combos/{id}` response as JSON to stdout. IDs are
encoded as a single path parameter. Errors are JSON on stderr: exit status `1`
means an API or connection failure, and `2` means invalid arguments. Use
`durindoor admin --help` for syntax.

The command uses loopback HTTP and the existing local CLI management token from
the same `DATA_DIR` as the server. It does not start the gateway, run updates, or
contact model providers. Remote profiles and credential provisioning remain
outside this command's scope. Launcher flags such as `--host` are not accepted.

### Foreground supervision

Use `durindoor --foreground --host 127.0.0.1` for an attached launcher with
worker stdout/stderr inherited and stdin ignored. It skips browser, menu and tray
initialization, rejects `--tray`, and never automatically restarts a serving
worker. The worker has a separate POSIX process group or Windows detached console
group; keep the launcher running so it can perform authenticated manager cleanup.
Existing interactive, tray and `--headless` restart behavior is unchanged.

SIGINT, SIGTERM or SIGHUP requests manager cleanup before stopping the verified
owned worker. A clean intentional shutdown exits 0. Unexpected worker exit or
signal, spawn failure, rejected ownership handoff, and recovery-required shutdown
report status 1. If cleanup or identity verification fails, the launcher remains
alive with status 1 pending, retains the worker and ownership records, and accepts
another signal to retry. Supervisors must allow cleanup time rather than forcibly
killing the process tree.

If the worker already died while ownership remains, the launcher reports and
starts at most one identity-verified cleanup-only recovery worker. That worker
admits only health and authenticated manager cleanup requests; inference and
upgrades are rejected. It is never a replacement serving worker. Failed recovery
retains state for operator recovery rather than claiming successful cleanup.
SIGKILL, terminal destruction that kills the entire process tree, container
destruction and supervisor-wide process-tree termination cannot be made safe by
this mode. Ordinary interactive/tray mode remains available by omitting
`--foreground`.

### Provider sign-in in the terminal

The Providers menu supports browser authorization for Claude Code, Codex,
Gemini CLI, Antigravity and iFlow, and device authorization for GitHub Copilot,
Qwen Code and Kiro. For browser authorization, paste the complete callback URL,
including its `code` and `state`. Claude also accepts the `code#state` shown by
its authorization page. A missing or mismatched state is rejected; start a new
sign-in instead of reusing an old callback. Raw access tokens are not accepted
in this wizard.

The CLI retains the server-issued sign-in flow ID through completion. Device
sign-in follows the provider's polling interval, slows down when requested,
and stops when the server session expires. Press Esc or Ctrl+C while waiting
to cancel. If sign-in expires, is declined, or has already been used, restart
it from Add New Connection. Keep the CLI and server up to date together.

## Developer boundary: package-local runtime predicates

The published package ships `cli/` as `src/`, so an installed launcher has no
repository tree next to it. Modules under `cli/src/cli/` therefore load the
runtime predicates from the packaged copy in
`cli/src/shared/utils/typeChecks.cjs`, using the package-local
`../../shared/utils/typeChecks.cjs` specifier.

A relative import that climbs above the package root resolves outside
`node_modules/durindoor` and fails at runtime with `MODULE_NOT_FOUND`, even
though the same import works in a repository checkout. Keep every CLI import
inside the package.

The packaged copy mirrors the canonical `src/shared/utils/typeChecks.cjs`. Keep
the two in sync when the predicates change.
`tests/unit/cli-package-predicate-boundary.test.js` loads the real CLI modules
out of a private installed-package layout and fails when an import escapes the
package.
