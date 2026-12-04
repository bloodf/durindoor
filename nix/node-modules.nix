# Root node_modules, installed offline from the fixed-output store, with the
# native steps from the packaging contract run explicitly (no lifecycle scripts):
# - better-sqlite3: node-gyp rebuild from the locked source against the pinned
#   Node headers (no prebuild download), in its own derivation (betterSqlite)
# - koffi: keep only the linux_x64 prebuilt shipped in the locked tarball
# - tls-client-node: no download; the package supplies a pinned library instead
# - puppeteer and every other download step: never run
# Prebuilt .node/ELF files are patched for the Nix loader with autoPatchelf.
#
# Stages are separate derivations so each realization fits one 300 s command.
# The generic fixup is replaced by patching only the ELF files: running it
# over the whole tree (~80k files) alone took about 90 s.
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
let
  version = (lib.importJSON ../package.json).version;

  # Stage 1: the offline install with the prebuilt binaries patched.
  # better-sqlite3 is present as locked source only (no build/ directory).
  nodeModules = stdenv.mkDerivation {
    pname = "durindoor-node-modules";
    inherit version;

    # Same lockfile-only source as the fetcher, so app source edits reuse this output.
    inherit (deps.root) src;

    nativeBuildInputs = [
      nodejs
      pnpm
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

      # pnpm install state records absolute build paths and is not needed later.
      rm -f node_modules/.modules.yaml node_modules/.pnpm-workspace-state-v1.json
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      mkdir -p $out
      mv node_modules $out/node_modules
      durindoorAssertContainedLinks $out
      durindoorPatchElfs $out
      runHook postInstall
    '';

    # Replaced by durindoorPatchElfs above; no strip, shebang or rpath pass over the tree.
    dontFixup = true;

    doInstallCheck = true;
    installCheckPhase = ''
      runHook preInstallCheck
      node -e '
        const { createRequire } = require("node:module");
        const path = require("node:path");
        const req = createRequire(path.join(process.argv[1], "node_modules", "_"));
        const tlsReq = createRequire(req.resolve("tls-client-node"));
        if (typeof tlsReq("koffi").load !== "function") throw new Error("koffi did not load");
        console.log("node-modules native load OK: koffi");
      ' "$out"
      runHook postInstallCheck
    '';

    passthru = { inherit betterSqlite; };
  };

  # Stage 2: better-sqlite3 compiled from the locked source in stage 1.
  # $out/node_modules holds better-sqlite3 (runtime files and the module) plus
  # its runtime-only dependencies, ready to merge into a node_modules tree.
  betterSqlite = stdenv.mkDerivation {
    pname = "durindoor-better-sqlite3";
    inherit version;

    dontUnpack = true;
    dontConfigure = true;

    nativeBuildInputs = [
      nodejs
      python3
      autoPatchelfHook
    ];
    buildInputs = [ stdenv.cc.cc.lib ];

    buildPhase = ''
      runHook preBuild
      export HOME=$TMPDIR/home
      mkdir -p "$HOME"
      bs=$(readlink -f ${nodeModules}/node_modules/better-sqlite3)
      cp -R "$bs" better-sqlite3
      chmod -R u+w better-sqlite3
      (
        cd better-sqlite3
        node ${nodejs}/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js \
          rebuild --release --nodedir=${nodejs} --jobs="$NIX_BUILD_CORES"
      )
      runHook postBuild
    '';

    installPhase = ''
      runHook preInstall
      bs=$(readlink -f ${nodeModules}/node_modules/better-sqlite3)
      bindings=$(readlink -f "$(dirname "$bs")/bindings")
      fileUri=$(readlink -f "$(dirname "$bindings")/file-uri-to-path")
      dest=$out/node_modules/better-sqlite3
      # Keep only the module; build intermediates record build-directory paths.
      mkdir -p "$dest/build/Release"
      cp -R better-sqlite3/package.json better-sqlite3/lib better-sqlite3/LICENSE "$dest"/
      cp better-sqlite3/build/Release/better_sqlite3.node "$dest/build/Release"/
      cp -R "$bindings" $out/node_modules/bindings
      cp -R "$fileUri" $out/node_modules/file-uri-to-path
      chmod -R u+w $out/node_modules
      runHook postInstall
    '';

    dontStrip = true;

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
        console.log("better-sqlite3 native load OK");
      ' "$out"
      runHook postInstallCheck
    '';
  };
in
nodeModules
