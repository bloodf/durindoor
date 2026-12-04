# Package-local runtime check for the installed closure. Synthetic state only:
# private HOME and DATA_DIR in the build directory, loopback only, no
# providers, no browser, no network. It proves:
# - `durindoor --version` / `--help` run from the store
# - both wrappers force DURINDOOR_INSTALL_METHOD=nix and the pinned TLS library
# - the Nix-built better-sqlite3, koffi (+ the pinned tls-client library) and
#   the wreq-js binding load from inside the package, never from elsewhere
# - `durindoor-server` starts from the read-only output on loopback, answers
#   /api/health, logs the better-sqlite3 driver, and writes nothing into $out
{
  runCommand,
  writeText,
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
    nativeBuildInputs = [ nodejs ];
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

    # 2. Managed-install contract in both wrappers.
    for w in durindoor durindoor-server; do
      grep -qE "DURINDOOR_INSTALL_METHOD='?nix'?" ${durindoor}/bin/$w
      grep -qF "${tlsLibrary}" ${durindoor}/bin/$w
    done
    test -f ${tlsLibrary}

    # 3. Native and optional modules load from inside the package.
    node ${loadCheck} ${app} ${tlsLibrary}

    # 4. Minimal server start on loopback with synthetic secrets.
    port=$(node -e 'const s=require("node:net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
    env -i PATH="${nodejs}/bin" HOME="$HOME" DATA_DIR="$DATA_DIR" TMPDIR="$TMPDIR" \
      XDG_CONFIG_HOME="$XDG_CONFIG_HOME" XDG_CACHE_HOME="$XDG_CACHE_HOME" XDG_DATA_HOME="$XDG_DATA_HOME" \
      HOSTNAME=127.0.0.1 PORT="$port" \
      INITIAL_PASSWORD="synthetic-$RANDOM-$RANDOM-password" \
      JWT_SECRET=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))') \
      API_KEY_SECRET=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))') \
      AUTH_COOKIE_SECURE=false DURINDOOR_BROWSER_AUTO_INSTALL=0 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
      ${durindoor}/bin/durindoor-server > server.log 2>&1 &
    pid=$!
    ready=0
    for _ in $(seq 1 240); do
      if ! kill -0 "$pid" 2>/dev/null; then break; fi
      if node -e 'fetch(process.argv[1]).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))' \
        "http://127.0.0.1:$port/api/health"; then
        ready=1
        break
      fi
      sleep 0.5
    done
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    cat server.log
    test "$ready" = 1 || { echo "durindoor-server did not become healthy" >&2; exit 1; }
    grep -q "\[DB\] Driver: better-sqlite3" server.log || { echo "better-sqlite3 driver not logged" >&2; exit 1; }
    ! grep -q "better-sqlite3 unavailable" server.log

    # 5. Nothing was written into the package output.
    changed=$(find ${durindoor} -newer "$TMPDIR/start-marker" | head -n 20)
    test -z "$changed" || { echo "runtime wrote into the store output:" >&2; echo "$changed" >&2; exit 1; }
    find "$DATA_DIR" -maxdepth 2 > data-dir.txt

    mkdir -p $out
    cp help.txt server.log data-dir.txt $out/
    echo "runtime check OK for ${durindoor}" > $out/result.txt
  ''
