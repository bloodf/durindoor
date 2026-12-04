# Root node_modules, installed offline from the fixed-output store, with the
# native steps from the packaging contract run explicitly (no lifecycle scripts):
# - better-sqlite3: node-gyp rebuild from the locked source against the pinned
#   Node headers (no prebuild download)
# - koffi: keep only the linux_x64 prebuilt shipped in the locked tarball
# - tls-client-node: no download; the package supplies a pinned library instead
# - puppeteer and every other download step: never run
# Prebuilt .node/ELF files are patched for the Nix loader by autoPatchelfHook.
{
  lib,
  stdenv,
  nodejs,
  pnpm,
  deps,
  python3,
  sqlite,
  zstd,
  autoPatchelfHook,
}:
assert lib.assertMsg deps.recorded
  "pnpm dependency hashes for ${deps.system} are not recorded in nix/pnpm-deps-hashes.json; generate them with the Nix fetcher (nix/README.md)";
stdenv.mkDerivation {
  pname = "durindoor-node-modules";
  version = (lib.importJSON ../package.json).version;

  # Same lockfile-only source as the fetcher, so app source edits reuse this output.
  inherit (deps.root) src;

  nativeBuildInputs = [
    nodejs
    pnpm
    python3
    sqlite
    zstd
    autoPatchelfHook
  ];
  buildInputs = [ stdenv.cc.cc.lib ];
  # Optional packages may carry musl variants next to the glibc ones.
  autoPatchelfIgnoreMissingDeps = [ "libc.musl-x86_64.so.1" ];

  env = {
    CI = "1";
    TLS_CLIENT_SKIP_DOWNLOAD = "1";
    PUPPETEER_SKIP_DOWNLOAD = "1";
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
  };

  dontConfigure = true;
  dontStrip = true;

  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR/home
    mkdir -p "$HOME"
    source ${./pnpm-offline.sh}

    durindoorPnpmInstall ${deps.root} "$TMPDIR/pnpm-store-root"

    for k in node_modules/.pnpm/koffi@*/node_modules/koffi; do
      find "$k/build/koffi" -mindepth 1 -maxdepth 1 -type d ! -name linux_x64 -exec rm -rf {} +
      test -f "$k/build/koffi/linux_x64/koffi.node"
    done

    for b in node_modules/.pnpm/better-sqlite3@*/node_modules/better-sqlite3; do
      (
        cd "$b"
        node ${nodejs}/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js \
          rebuild --release --nodedir=${nodejs} --jobs="$NIX_BUILD_CORES"
        # Keep only the module; intermediates record build-directory paths.
        mv build/Release/better_sqlite3.node "$TMPDIR/better_sqlite3.node"
        rm -rf build
        mkdir -p build/Release
        mv "$TMPDIR/better_sqlite3.node" build/Release/better_sqlite3.node
      )
    done

    # pnpm install state records absolute build paths and is not needed later.
    rm -f node_modules/.modules.yaml node_modules/.pnpm-workspace-state-v1.json
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out
    mv node_modules $out/node_modules
    durindoorAssertContainedLinks $out
    runHook postInstall
  '';

  # Runs after autoPatchelf: the patched native modules must load from $out.
  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    node -e '
      const { createRequire } = require("node:module");
      const path = require("node:path");
      const req = createRequire(path.join(process.argv[1], "node_modules", "_"));
      const Database = req("better-sqlite3");
      const db = new Database(":memory:");
      if (db.prepare("select 41 + 1 as v").get().v !== 42) throw new Error("better-sqlite3 query failed");
      db.close();
      const tlsReq = createRequire(req.resolve("tls-client-node"));
      if (typeof tlsReq("koffi").load !== "function") throw new Error("koffi did not load");
      console.log("node-modules native load OK: better-sqlite3, koffi");
    ' "$out"
    runHook postInstallCheck
  '';

  # Intermediate output: pnpm may leave links to optional packages for other platforms.
  dontCheckForBrokenSymlinks = true;
}
