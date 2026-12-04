# DurinDoor server and CLI, built from source with pinned inputs (x86_64-linux).
# The app is built by three derivations, one per opt-in stage of
# cli/scripts/build-cli.js (compile, materialize, package; the last is exposed as
# `durindoor-app`). `durindoor` installs that output with its production
# dependencies and wrappers.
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
  # The app build is split into the three opt-in stages of the producer
  # (cli/scripts/BUILD-STAGES.md), one derivation each, so every stage gets its
  # own command budget. Each stage unpacks the same filtered source into a fresh
  # build directory, prepares the same writable dependency tree, copies the
  # immutable dist dir of its predecessor in, runs one `build-cli.js --stage=…`
  # and publishes the result as its own output. Nothing is written into the
  # store and no working directory is shared between derivations.
  #
  # Shell helpers for that handoff. They are deliberately free of Nix
  # interpolation and escapes so tests/unit/nix-staged-consumer-v5.test.js runs
  # this exact text against the real producer scripts.
  stageHandoff = ''
    # durindoor-stage-handoff:begin
    # Copy the immutable dist dir of a predecessor stage into this stage's fresh
    # workspace and make the copy writable. The producer validates the marker,
    # BUILD_ID, input fingerprint and artifacts before it writes anything.
    durindoorRestoreStage() {
      local from=$1 dist=.next-cli-build
      if [ -e "$dist" ] || [ -L "$dist" ]; then
        echo "durindoor: $PWD/$dist already exists; a stage needs a fresh workspace" >&2
        return 1
      fi
      if [ ! -d "$from/$dist" ] || [ ! -f "$from/$dist/durindoor-stage.json" ]; then
        echo "durindoor: $from holds no $dist stage output" >&2
        return 1
      fi
      cp -R "$from/$dist" "$dist" || return 1
      chmod -R u+w "$dist"
    }

    # Re-read the marker the producer just wrote, with the producer's own
    # strict parser, and print its standaloneRel. Fails unless the marker
    # records the expected stage and build ID and its artifacts are present.
    durindoorCheckStageMarker() {
      local stage=$1
      node -e '
        const [helper, dist, stage, buildId] = process.argv.slice(1);
        const stages = require(helper);
        const marker = stages.readStageMarker(stages.markerPathFor(dist));
        if (marker.stage !== stage) throw new Error("stage marker records " + marker.stage + ", expected " + stage);
        if (marker.buildId !== buildId) throw new Error("stage marker buildId " + marker.buildId + " is not " + buildId);
        stages.assertDistBuildId(dist, buildId);
        if (stage === "materialize") stages.assertMaterializedArtifacts(dist, marker.standaloneRel);
        else stages.assertCompileArtifacts(dist, marker.standaloneRel);
        process.stdout.write(marker.standaloneRel);
      ' "$PWD/cli/scripts/buildStageMarker.js" "$PWD/.next-cli-build" "$stage" "$DURINDOOR_BUILD_ID"
    }

    # Publish a completed compile or materialize dist dir as an immutable output.
    durindoorExportStage() {
      local stage=$1 out=$2 dist=.next-cli-build rel
      rel=$(durindoorCheckStageMarker "$stage") || return 1
      if [ "$stage" = compile ]; then
        # Never read by a later stage: Next's own build cache, and the
        # standalone node_modules, which materialize deletes and rebuilds
        # before it reads anything (NFT may leave it as a link into the
        # workspace dependency pool).
        rm -rf "$dist/cache" "$dist/$rel/node_modules"
      fi
      mkdir -p "$out" || return 1
      cp -R "$dist" "$out/$dist" || return 1
      durindoorAssertContainedLinks "$out"
    }

    # Install the npm "files" layout (cli/package.json) produced by the
    # terminal package stage.
    durindoorInstallAppLayout() {
      local out=$1 dist=.next-cli-build
      if [ -e "$dist/durindoor-stage.json" ]; then
        echo "durindoor: the package stage left its materialize marker unconsumed" >&2
        return 1
      fi
      if [ "$(cat "cli/app/$dist/BUILD_ID")" != "$DURINDOOR_BUILD_ID" ]; then
        echo "durindoor: cli/app/$dist/BUILD_ID does not hold $DURINDOOR_BUILD_ID" >&2
        return 1
      fi
      if [ -n "$(find cli/app -name durindoor-stage.json -print -quit)" ]; then
        echo "durindoor: a stage marker reached the packaged app" >&2
        return 1
      fi
      mkdir -p "$out" || return 1
      cp -R cli/cli.js cli/src cli/hooks cli/app cli/package.json cli/README.md cli/LICENSE "$out"/ || return 1
      test -f "$out/app/custom-server.js" || return 1
      test -f "$out/app/node_modules/sql.js/dist/sql-wasm.wasm" || return 1
      durindoorAssertContainedLinks "$out"
    }
    # durindoor-stage-handoff:end
  '';
  stageHandoffScript = builtins.toFile "durindoor-stage-handoff.sh" stageHandoff;

  # One app stage. `previous` is the predecessor stage derivation, if any.
  mkAppStage =
    {
      stage,
      previous ? null,
      installPhase,
    }:
    stdenv.mkDerivation {
      pname = "durindoor-app-${stage}";
      inherit version src installPhase;

      nativeBuildInputs = [
        nodejs
        pnpm
        sqlite
        zstd
      ];

      # Identical in every stage: the marker compares the build ID and the Node
      # version, and the input fingerprint covers the manifests and Next version.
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

      # The same writable dependency tree the unstaged build used, rebuilt in
      # each stage's own build directory from the same store inputs.
      configurePhase = ''
        runHook preConfigure
        export HOME=$TMPDIR/home
        mkdir -p "$HOME"
        source ${./pnpm-offline.sh}
        source ${stageHandoffScript}

        cp -a ${nodeModules}/node_modules node_modules
        chmod -R u+w node_modules
        # The Nix-built better-sqlite3 module, as an npm install would place it.
        bsDir=$(readlink -f node_modules/better-sqlite3)
        cp -R ${betterSqlite}/node_modules/better-sqlite3/build "$bsDir"/
        chmod -R u+w "$bsDir/build"

        # cli/ needs its dev dependencies (esbuild) for the MITM bundle.
        (cd cli && durindoorPnpmInstall ${deps.cli} "$TMPDIR/pnpm-store-cli")
        ${lib.optionalString (previous != null) "durindoorRestoreStage ${previous}"}
        runHook postConfigure
      '';

      buildPhase = ''
        runHook preBuild
        # Compiled-in values stay at their defaults; a different value is a different package.
        unset DURINDOOR_BASE_PATH NEXT_PUBLIC_BASE_URL NEXT_PUBLIC_CLOUD_URL
        (cd cli && node scripts/build-cli.js --stage=${stage})
        runHook postBuild
      '';

      # Intermediate output; the final derivation patches the ELF files in its copy.
      dontFixup = true;
      passthru = { inherit buildId stage; } // lib.optionalAttrs (previous != null) { inherit previous; };
      inherit meta;
    };

  # Stage 1: `next build` only. Output: the dist dir with its compile marker.
  appCompile = mkAppStage {
    stage = "compile";
    installPhase = ''
      runHook preInstall
      durindoorExportStage compile "$out"
      runHook postInstall
    '';
  };

  # Stage 2: standalone materialization in a fresh workspace.
  appMaterialize = mkAppStage {
    stage = "materialize";
    previous = appCompile;
    installPhase = ''
      runHook preInstall
      durindoorExportStage materialize "$out"
      runHook postInstall
    '';
  };

  # Stage 3: CLI packaging. Output: the npm "files" layout (cli/package.json),
  # as the unstaged build produced. Loader patching, wrappers and the
  # production dependencies are added by the final derivation.
  appBuild = mkAppStage {
    stage = "package";
    previous = appMaterialize;
    installPhase = ''
      runHook preInstall
      durindoorInstallAppLayout "$out"
      runHook postInstall
    '';
  };
in
# Final derivation: install layout, production dependencies, loader patching, wrappers.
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
    cp -R ${appBuild}/. "$app"/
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
    app = appBuild;
    appStages = {
      compile = appCompile;
      materialize = appMaterialize;
      package = appBuild;
    };
    inherit buildId nodeModules betterSqlite tlsClientLibrary;
  };

  inherit meta;
}
