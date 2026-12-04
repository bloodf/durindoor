# Package-local runtime check for the installed closure. Synthetic state only:
# private HOME and DATA_DIR in the build directory, loopback only, no
# providers, no browser, no network. It proves:
# - `durindoor --version` / `--help` run from the store
# - the app came out of the staged build: its BUILD_ID is the content-derived
#   build ID and no stage marker reached the package
# - both wrappers force DURINDOOR_INSTALL_METHOD=nix and the pinned TLS library
# - the Nix-built better-sqlite3, koffi (+ the pinned tls-client library) and
#   the wreq-js binding load from inside the package, never from elsewhere
# - `durindoor-server` and `durindoor --foreground` start from the read-only
#   output on loopback, answer /api/health and log the better-sqlite3 driver
# - neither start calls npm/npx, writes into $out or writes files into HOME
{
  runCommand,
  runtimeShell,
  writeText,
  procps,
  durindoor,
  nodejs,
}:
let
  app = "${durindoor}/lib/durindoor";
  tlsLibrary = "${durindoor.passthru.tlsClientLibrary}/${durindoor.passthru.tlsClientLibrary.passthru.libraryPath}";

  loadCheck = writeText "durindoor-load-check.mjs" ''
    import { createRequire } from "node:module";
    import fs from "node:fs";
    import path from "node:path";
    import { pathToFileURL } from "node:url";

    const [root, tlsLibrary] = process.argv.slice(2);
    const inside = (file) => {
      const real = fs.realpathSync(file);
      if (!real.startsWith(root + path.sep)) throw new Error("resolved outside the package: " + real);
      return real;
    };
    const appRequire = createRequire(path.join(root, "app", "custom-server.js"));

    const sqlitePath = inside(appRequire.resolve("better-sqlite3"));
    if (!sqlitePath.startsWith(path.join(root, "node_modules") + path.sep)) {
      throw new Error("better-sqlite3 is not the packaged Nix build: " + sqlitePath);
    }
    const Database = appRequire("better-sqlite3");
    const db = new Database(":memory:");
    if (db.prepare("select 41 + 1 as v").get().v !== 42) throw new Error("better-sqlite3 query failed");
    db.close();

    inside(path.join(root, "app", "node_modules", "sql.js", "dist", "sql-wasm.wasm"));

    const tlsRequire = createRequire(inside(appRequire.resolve("tls-client-node")));
    inside(tlsRequire.resolve("koffi"));
    const koffi = tlsRequire("koffi");
    const library = koffi.load(tlsLibrary);
    if (typeof library.func !== "function") throw new Error("tls-client library did not load");
    library.unload?.();

    const wreq = await import(pathToFileURL(inside(appRequire.resolve("wreq-js"))).href);
    if (!wreq || Object.keys(wreq).length === 0) throw new Error("wreq-js exported nothing");

    console.log("load check OK: better-sqlite3, sql.js assets, koffi + tls-client " + path.basename(tlsLibrary) + ", wreq-js");
  '';
in
runCommand "durindoor-runtime-check-${durindoor.version}"
  {
    nativeBuildInputs = [
      nodejs
      procps
    ];
    meta.platforms = [ "x86_64-linux" ];
  }
  ''
    set -euo pipefail
    export HOME=$TMPDIR/home DATA_DIR=$TMPDIR/data
    export XDG_CONFIG_HOME=$HOME/config XDG_CACHE_HOME=$HOME/cache XDG_DATA_HOME=$HOME/data
    mkdir -p "$HOME" "$DATA_DIR"
    touch "$TMPDIR/start-marker"

    # 1. CLI fast paths from the store.
    test "$(${durindoor}/bin/durindoor --version)" = "${durindoor.version}"
    ${durindoor}/bin/durindoor --help > help.txt
    grep -q -- "--foreground" help.txt

    # 1b. Staged app build (compile, materialize, package): content-derived
    #     BUILD_ID, and every stage marker consumed before installation.
    test "$(cat ${app}/app/.next-cli-build/BUILD_ID)" = "${durindoor.passthru.buildId}"
    test -z "$(find ${app} -name durindoor-stage.json -print -quit)"

    # 2. Managed-install contract in both wrappers.
    for w in durindoor durindoor-server; do
      grep -qE "DURINDOOR_INSTALL_METHOD='?nix'?" ${durindoor}/bin/$w
      grep -qF "${tlsLibrary}" ${durindoor}/bin/$w
    done
    test -f ${tlsLibrary}

    # 3. Native and optional modules load from inside the package.
    node ${loadCheck} ${app} ${tlsLibrary}

    # 4. Minimal starts on loopback with synthetic secrets: durindoor-server, then
    #    the CLI launcher with --foreground. npm and npx on PATH are stubs that
    #    record any call, so a runtime install attempt fails the check.
    mkdir -p "$TMPDIR/stub-bin"
    for tool in npm npx; do
      printf '#!${runtimeShell}\necho "$0 $*" >> %s/npm-calls.log\nexit 1\n' "$TMPDIR" > "$TMPDIR/stub-bin/$tool"
      chmod +x "$TMPDIR/stub-bin/$tool"
    done
    freePort() {
      node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'
    }
    runIsolated() {
      env -i PATH="$TMPDIR/stub-bin:${nodejs}/bin" HOME="$HOME" DATA_DIR="$DATA_DIR" TMPDIR="$TMPDIR" \
        XDG_CONFIG_HOME="$XDG_CONFIG_HOME" XDG_CACHE_HOME="$XDG_CACHE_HOME" XDG_DATA_HOME="$XDG_DATA_HOME" \
        INITIAL_PASSWORD="synthetic-$RANDOM-$RANDOM-password" \
        JWT_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')" \
        API_KEY_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')" \
        AUTH_COOKIE_SECURE=false DURINDOOR_BROWSER_AUTO_INSTALL=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
        "$@" # leading NAME=VALUE arguments are further assignments for env
    }
    # waitHealthy <pid> <port> <log>: poll /api/health, stop the process tree, show the log.
    waitHealthy() {
      local pid=$1 port=$2 log=$3 ready=0
      for _ in $(seq 1 240); do
        if ! kill -0 "$pid" 2>/dev/null; then break; fi
        if node -e 'fetch(process.argv[1]).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))' \
          "http://127.0.0.1:$port/api/health"; then
          ready=1
          break
        fi
        sleep 0.5
      done
      kill -TERM "$pid" 2>/dev/null || true
      for _ in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
      kill -KILL "$pid" 2>/dev/null || true
      wait "$pid" || true
      # The foreground launcher runs its worker in its own process group.
      pkill -KILL -f "${app}/app/custom-server.js" 2>/dev/null || true
      cat "$log"
      test "$ready" = 1 || { echo "$log: server did not become healthy" >&2; return 1; }
      grep -q "\[DB\] Driver: better-sqlite3" "$log" || { echo "$log: better-sqlite3 driver not logged" >&2; return 1; }
      if grep -q "better-sqlite3 unavailable" "$log"; then echo "$log: better-sqlite3 fallback" >&2; return 1; fi
    }

    port=$(freePort)
    runIsolated HOSTNAME=127.0.0.1 PORT="$port" ${durindoor}/bin/durindoor-server > server.log 2>&1 &
    waitHealthy $! "$port" server.log

    port=$(freePort)
    runIsolated ${durindoor}/bin/durindoor --foreground --host 127.0.0.1 --port "$port" > cli-foreground.log 2>&1 &
    waitHealthy $! "$port" cli-foreground.log

    if [ -e "$TMPDIR/npm-calls.log" ]; then
      echo "runtime invoked npm/npx:" >&2
      cat "$TMPDIR/npm-calls.log" >&2
      exit 1
    fi
    # State goes to DATA_DIR only; the private HOME must stay empty of files.
    homeFiles=$(find "$HOME" -type f | head -n 20)
    test -z "$homeFiles" || { echo "runtime wrote outside DATA_DIR:" >&2; echo "$homeFiles" >&2; exit 1; }

    # 5. Nothing was written into the package output.
    changed=$(find ${durindoor} -newer "$TMPDIR/start-marker" | head -n 20)
    test -z "$changed" || { echo "runtime wrote into the store output:" >&2; echo "$changed" >&2; exit 1; }
    find "$DATA_DIR" -maxdepth 2 > data-dir.txt

    mkdir -p $out
    cp help.txt server.log cli-foreground.log data-dir.txt $out/
    echo "runtime check OK for ${durindoor}" > $out/result.txt
  ''
