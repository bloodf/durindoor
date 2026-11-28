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
