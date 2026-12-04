# DurinDoor server and CLI, built from source with pinned inputs (x86_64-linux).
# Four derivations split the build across the opt-in stage contract
# (cli/scripts/BUILD-STAGES.md):
#   1. `durindoor-app-compile`: cli/scripts/build-cli.js --stage=compile
#   2. `durindoor-app-materialize`: cli/scripts/build-cli.js --stage=materialize
#   3. `durindoor-app-package`: cli/scripts/build-cli.js --stage=package
#   4. `durindoor`: installs that output with production dependencies and wrappers
#
# Layout of $out/lib/durindoor mirrors the published npm package (cli/package.json
# "files") plus the production dependencies an npm install would add:
#   cli.js src/ hooks/ app/ package.json README.md LICENSE
#   node_modules/  cli production deps (incl. optional wreq-js) and the
#                  Nix-built better-sqlite3 that build-cli.js strips from app/
# app/ resolves better-sqlite3 and wreq-js through that parent node_modules,
# so nothing is installed into DATA_DIR/runtime for them.
{
  lib,
  stdenv,
  nodejs,
  pnpm,
  tlsClientLibrary,
  deps,
  nodeModules,
  sqlite,
  zstd,
  autoPatchelfHook,
  makeWrapper,
}:
let
  rootManifest = lib.importJSON ../package.json;
  inherit (nodeModules.passthru) betterSqlite;
  cliManifest = lib.importJSON ../cli/package.json;
  version = cliManifest.version;

  # Tracked source, minus generated trees, local state and env files.
  excluded = lib.fileset.unions (
    map lib.fileset.maybeMissing [
      ../.git
      ../.codegraph
      ../node_modules
      ../.next
      ../.next-cli-build
      ../cli/node_modules
      ../cli/app
      ../cli/.build-home
      ../tests/node_modules
      ../website/node_modules
      ../result
    ]
    ++ [
      (lib.fileset.fileFilter (f: f.name == ".env" || lib.hasPrefix ".env." f.name) ../.)
    ]
  );
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.difference ../. excluded;
  };

  # Next.js build ID from content identity: the store hash of the filtered
  # source tree above (patches included). Identical trees give the same ID no
  # matter which commit or merge produced them; any source change changes it.
  buildId = "src-" + builtins.substring 0 32 (builtins.baseNameOf "${src}");

  tlsLibraryPath = "${tlsClientLibrary}/${tlsClientLibrary.passthru.libraryPath}";

  # Third-party terms in the closure that are not MIT. nixpkgs treats the
  # Commons Clause as non-free, so evaluation needs an explicit unfree opt-in.
  tlsClientNodeLicense = {
    shortName = "tls-client-node-asl20-commons-clause";
    fullName = "Apache License 2.0 with Commons Clause (tls-client-node 0.2.0)";
    url = "https://github.com/fatihkabakk/tls-client-node/blob/main/LICENSE";
    free = false;
    redistributable = true;
  };

  meta = {
    description = "Self-hosted AI gateway for OpenAI and Anthropic APIs (server and CLI)";
    homepage = "https://github.com/bloodf/durindoor";
    # DurinDoor itself is MIT. The closure also bundles third-party code under
    # other terms; nix/README.md keeps the provenance record.
    license = [
      lib.licenses.mit
      tlsClientNodeLicense
      lib.licenses.bsd3 # bogdanfinn/tls-client shared library
    ];
    sourceProvenance = [
      lib.sourceTypes.fromSource
      lib.sourceTypes.binaryNativeCode # Node.js, koffi, wreq-js, Next SWC, tls-client
    ];
    platforms = [ "x86_64-linux" ];
    mainProgram = "durindoor";
  };
in
assert lib.assertMsg deps.recorded
  "pnpm dependency hashes for ${deps.system} are not recorded in nix/pnpm-deps-hashes.json; generate them with the Nix fetcher (nix/README.md)";
# build-cli.js would otherwise rewrite package.json to the CLI version.
assert lib.assertMsg (rootManifest.version == cliManifest.version)
  "package.json version ${rootManifest.version} differs from cli/package.json version ${cliManifest.version}";
let
  # Shared declared inputs for the three staged build derivations so compile,
  # materialize and package always see the exact same source, toolchain,
  # dependency setup and content-derived DURINDOOR_BUILD_ID.
  stageCommon = {
    inherit version src meta;

    nativeBuildInputs = [
      nodejs
      pnpm
      sqlite
      zstd
    ];

    env = {
      DURINDOOR_BUILD_ID = buildId;
      # next build exceeds V8's default ~2 GB old-space heap (contract 8.3).
      NODE_OPTIONS = "--max-old-space-size=6144";
      NEXT_TELEMETRY_DISABLED = "1";
      TZ = "UTC";
      LANG = "C.UTF-8";
      CI = "1";
      TLS_CLIENT_SKIP_DOWNLOAD = "1";
      PUPPETEER_SKIP_DOWNLOAD = "1";
      PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = "1";
    };

    configurePhase = ''
      runHook preConfigure
      export HOME=$TMPDIR/home
      mkdir -p "$HOME"
      source ${./pnpm-offline.sh}

      cp -a ${nodeModules}/node_modules node_modules
      chmod -R u+w node_modules
      # The Nix-built better-sqlite3 module, as an npm install would place it.
      bsDir=$(readlink -f node_modules/better-sqlite3)
      cp -R ${betterSqlite}/node_modules/better-sqlite3/build "$bsDir"/
      chmod -R u+w "$bsDir/build"

      # cli/ needs its dev dependencies (esbuild) for the MITM bundle.
      (cd cli && durindoorPnpmInstall ${deps.cli} "$TMPDIR/pnpm-store-cli")
      runHook postConfigure
    '';

    # Intermediate output; the final derivation patches ELF files in its copy.
    dontFixup = true;
  };

  # Stage 1a: Next.js compile only (cli/scripts/build-cli.js --stage=compile).
  # Emits the immutable .next-cli-build tree and its validated compile marker.
  appCompile = stdenv.mkDerivation (
    stageCommon
    // {
      pname = "durindoor-app-compile";

      buildPhase = ''
        runHook preBuild
        # Compiled-in values stay at their defaults; a different value is a different package.
        unset DURINDOOR_BASE_PATH NEXT_PUBLIC_BASE_URL NEXT_PUBLIC_CLOUD_URL DURINDOOR_CLI_APP_DIR
        (cd cli && node scripts/build-cli.js --stage=compile)
        test "$(cat .next-cli-build/BUILD_ID)" = "$DURINDOOR_BUILD_ID"
        test -f .next-cli-build/durindoor-stage.json
        test ! -L .next-cli-build/durindoor-stage.json
        runHook postBuild
      '';

      installPhase = ''
        runHook preInstall
        mkdir -p $out
        mv .next-cli-build $out/.next-cli-build
        test -f $out/.next-cli-build/BUILD_ID
        test -f $out/.next-cli-build/required-server-files.json
        test -f $out/.next-cli-build/durindoor-stage.json
        test ! -L $out/.next-cli-build/durindoor-stage.json
        node -e '
          const marker = require("./cli/scripts/buildStageMarker.js").readStageMarker(process.argv[1]);
          if (marker.stage !== "compile") throw new Error("unexpected stage: " + marker.stage);
          if (marker.buildId !== process.env.DURINDOOR_BUILD_ID) throw new Error("marker buildId mismatch");
        ' "$out/.next-cli-build/durindoor-stage.json"
        durindoorAssertContainedLinks $out
        runHook postInstall
      '';

      passthru = {
        inherit buildId;
        stage = "compile";
      };
    }
  );

  # Stage 1b: standalone materialization only (cli/scripts/build-cli.js --stage=materialize).
  # Copies the immutable compile output into a fresh private writable workspace
  # and chmods only that copy; build-cli.js and build-app.mjs validate the compile
  # marker, BUILD_ID, input fingerprint and artifacts fail-closed before mutating.
  appMaterialize = stdenv.mkDerivation (
    stageCommon
    // {
      pname = "durindoor-app-materialize";

      buildPhase = ''
        runHook preBuild
        unset DURINDOOR_BASE_PATH NEXT_PUBLIC_BASE_URL NEXT_PUBLIC_CLOUD_URL DURINDOOR_CLI_APP_DIR
        test ! -e .next-cli-build
        test -d ${appCompile}/.next-cli-build
        test -f ${appCompile}/.next-cli-build/durindoor-stage.json
        test ! -L ${appCompile}/.next-cli-build/durindoor-stage.json
        cp -a ${appCompile}/.next-cli-build .next-cli-build
        chmod -R u+w .next-cli-build
        (cd cli && node scripts/build-cli.js --stage=materialize)
        test "$(cat .next-cli-build/BUILD_ID)" = "$DURINDOOR_BUILD_ID"
        test -f .next-cli-build/durindoor-stage.json
        test ! -L .next-cli-build/durindoor-stage.json
        runHook postBuild
      '';

      installPhase = ''
        runHook preInstall
        mkdir -p $out
        mv .next-cli-build $out/.next-cli-build
        test -f $out/.next-cli-build/BUILD_ID
        test -f $out/.next-cli-build/durindoor-stage.json
        test ! -L $out/.next-cli-build/durindoor-stage.json
        node -e '
          const marker = require("./cli/scripts/buildStageMarker.js").readStageMarker(process.argv[1]);
          if (marker.stage !== "materialize") throw new Error("unexpected stage: " + marker.stage);
          if (marker.buildId !== process.env.DURINDOOR_BUILD_ID) throw new Error("marker buildId mismatch");
        ' "$out/.next-cli-build/durindoor-stage.json"
        durindoorAssertContainedLinks $out
        runHook postInstall
      '';

      passthru = {
        inherit buildId appCompile;
        stage = "materialize";
      };
    }
  );

  # Stage 1c: CLI packaging only (cli/scripts/build-cli.js --stage=package).
  # Copies the immutable materialize output into a fresh private writable
  # workspace; build-cli.js validates and clears the materialize marker before
  # running packaging steps 2 onward (no compile, no materialization).
  appPackage = stdenv.mkDerivation (
    stageCommon
    // {
      pname = "durindoor-app-package";

      buildPhase = ''
        runHook preBuild
        unset DURINDOOR_BASE_PATH NEXT_PUBLIC_BASE_URL NEXT_PUBLIC_CLOUD_URL DURINDOOR_CLI_APP_DIR
        test ! -e .next-cli-build
        test -d ${appMaterialize}/.next-cli-build
        test -f ${appMaterialize}/.next-cli-build/durindoor-stage.json
        test ! -L ${appMaterialize}/.next-cli-build/durindoor-stage.json
        cp -a ${appMaterialize}/.next-cli-build .next-cli-build
        chmod -R u+w .next-cli-build
        (cd cli && node scripts/build-cli.js --stage=package)
        test ! -e .next-cli-build/durindoor-stage.json
        test ! -e cli/app/.next-cli-build/durindoor-stage.json
        test "$(cat cli/app/.next-cli-build/BUILD_ID)" = "$DURINDOOR_BUILD_ID"
        runHook postBuild
      '';

      # The npm "files" layout (cli/package.json). Loader patching, wrappers and the
      # production dependencies are added by the final derivation.
      installPhase = ''
        runHook preInstall
        mkdir -p $out
        cp -R cli/cli.js cli/src cli/hooks cli/app cli/package.json cli/README.md cli/LICENSE $out/
        test -f $out/app/custom-server.js
        test -f $out/app/node_modules/sql.js/dist/sql-wasm.wasm
        test "$(cat $out/app/.next-cli-build/BUILD_ID)" = "$DURINDOOR_BUILD_ID"
        test ! -e $out/app/.next-cli-build/durindoor-stage.json
        durindoorAssertContainedLinks $out
        runHook postInstall
      '';

      passthru = {
        inherit buildId appCompile appMaterialize;
        stage = "package";
      };
    }
  );
in
# Stage 2: install layout, production dependencies, loader patching, wrappers.
stdenv.mkDerivation {
  pname = "durindoor";
  inherit version;

  dontUnpack = true;
  dontConfigure = true;
  dontBuild = true;

  nativeBuildInputs = [
    nodejs
    pnpm
    sqlite
    zstd
    autoPatchelfHook
    makeWrapper
  ];
  buildInputs = [ stdenv.cc.cc.lib ];
  autoPatchelfIgnoreMissingDeps = [ "libc.musl-x86_64.so.1" ];

  env = {
    CI = "1";
    LANG = "C.UTF-8";
  };

  installPhase = ''
    runHook preInstall
    export HOME=$TMPDIR/home
    mkdir -p "$HOME"
    source ${./pnpm-offline.sh}

    app=$out/lib/durindoor
    mkdir -p "$app"
    cp -R ${appPackage}/. "$app"/
    chmod -R u+w "$app"

    # CLI production dependencies only, from the same fixed-output store.
    mkdir "$TMPDIR/cli-prod"
    cp ${deps.cli.src}/package.json ${deps.cli.src}/pnpm-lock.yaml ${deps.cli.src}/pnpm-workspace.yaml "$TMPDIR/cli-prod"/
    chmod u+w "$TMPDIR"/cli-prod/*
    (cd "$TMPDIR/cli-prod" && durindoorPnpmInstall ${deps.cli} "$TMPDIR/pnpm-store-cli" --prod)
    rm -rf "$TMPDIR"/cli-prod/node_modules/{.bin,.modules.yaml,.pnpm-workspace-state-v1.json}
    mv "$TMPDIR/cli-prod/node_modules" "$app/node_modules"
    test -e "$app/node_modules/wreq-js/package.json"

    # Nix-built better-sqlite3 plus its runtime-only dependencies.
    cp -R ${betterSqlite}/node_modules/. "$app/node_modules"/
    chmod -R u+w "$app/node_modules"

    test -f "$app/app/custom-server.js"
    test -f "$app/app/node_modules/sql.js/dist/sql-wasm.wasm"
    test "$(cat "$app/app/.next-cli-build/BUILD_ID")" = "${buildId}"
    test ! -e "$app/app/.next-cli-build/durindoor-stage.json"
    durindoorAssertContainedLinks "$out"
    durindoorAssertNoBrokenLinks "$out"
    durindoorPatchElfs "$app"

    # Wrappers force the managed-install contract: no npm self-update, and the
    # pinned tls-client library instead of a runtime download.
    makeWrapper ${nodejs}/bin/node $out/bin/durindoor \
      --add-flags "$app/cli.js" \
      --set DURINDOOR_INSTALL_METHOD nix \
      --set DURINDOOR_TLS_NATIVE_LIBRARY_PATH ${tlsLibraryPath} \
      --set-default NEXT_TELEMETRY_DISABLED 1
    makeWrapper ${nodejs}/bin/node $out/bin/durindoor-server \
      --chdir "$app/app" \
      --add-flags "$app/app/custom-server.js" \
      --set DURINDOOR_INSTALL_METHOD nix \
      --set DURINDOOR_TLS_NATIVE_LIBRARY_PATH ${tlsLibraryPath} \
      --set-default NODE_ENV production \
      --set-default NEXT_TELEMETRY_DISABLED 1
    runHook postInstall
  '';

  # Replaced by durindoorPatchElfs and the link checks above: the generic fixup
  # over the whole tree does not fit the 300 s command limit. No shebangs are
  # patched; both wrappers start node explicitly.
  dontFixup = true;

  doInstallCheck = true;
  installCheckPhase = ''
    runHook preInstallCheck
    test "$(HOME=$TMPDIR/home $out/bin/durindoor --version)" = "${version}"
    runHook postInstallCheck
  '';

  passthru = {
    inherit
      appCompile
      appMaterialize
      appPackage
      buildId
      nodeModules
      betterSqlite
      tlsClientLibrary
      ;
    app = appPackage;
  };

  inherit meta;
}
