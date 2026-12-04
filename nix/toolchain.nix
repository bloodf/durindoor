# Pinned toolchain inputs for the DurinDoor Nix package (x86_64-linux only).
#
# Every hash below is a published upstream digest, not a value produced here:
# - Node.js: SHA-256 from https://nodejs.org/dist/v24.22.2/SHASUMS256.txt
# - pnpm: the sha512 integrity of @pnpm/exe.linux-x64@12.18.0 that
#   pnpm-lock.yaml already tracks (same value as the npm registry dist.integrity)
# - tls-client: the SHA-256 digest GitHub reports for the v1.18.1 release asset
# The fetchers verify each one; a mismatch fails the build.
{
  lib,
  stdenv,
  fetchurl,
  autoPatchelfHook,
  nodejs-slim,
}:
let
  # The repository pins (.nvmrc, packageManager) are the source of truth;
  # evaluation fails if they drift from the pinned binaries below.
  nodeVersion = "24.22.2";
  pnpmVersion = "12.18.0";
  nvmrc = lib.removeSuffix "\n" (builtins.readFile ../.nvmrc);
  rootManifest = lib.importJSON ../package.json;
  cliManifest = lib.importJSON ../cli/package.json;

  nodejs = stdenv.mkDerivation {
    pname = "nodejs-official-bin";
    version = nodeVersion;
    src = fetchurl {
      url = "https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-linux-x64.tar.xz";
      sha256 = "48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75";
    };
    nativeBuildInputs = [ autoPatchelfHook ];
    # The official build links libstdc++ and libgcc_s dynamically.
    buildInputs = [ stdenv.cc.cc.lib ];
    dontConfigure = true;
    dontBuild = true;
    dontStrip = true;
    # include/ supplies the headers node-gyp needs for better-sqlite3 without a download.
    installPhase = ''
      runHook preInstall
      mkdir -p $out
      cp -R bin include lib share $out/
      runHook postInstall
    '';
    doInstallCheck = true;
    installCheckPhase = ''
      test "$($out/bin/node --version)" = "v${nodeVersion}"
    '';
    meta = {
      description = "Official Node.js ${nodeVersion} linux-x64 binary distribution";
      homepage = "https://nodejs.org/";
      license = lib.licenses.mit;
      sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
      platforms = [ "x86_64-linux" ];
      mainProgram = "node";
    };
  };

  pnpm = stdenv.mkDerivation {
    pname = "pnpm-exe";
    version = pnpmVersion;
    src = fetchurl {
      url = "https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-${pnpmVersion}.tgz";
      hash = "sha512-OJ+X2wcraldCwj75pCIerWARQSRpdfj0eBTs/2ODyhfeW46ylOnjTIE/GKra6Mn6E72/gBmXS8igrUioa+F9fQ==";
    };
    nativeBuildInputs = [ autoPatchelfHook ];
    buildInputs = [ stdenv.cc.cc.lib ];
    dontConfigure = true;
    dontBuild = true;
    dontStrip = true;
    installPhase = ''
      runHook preInstall
      install -Dm755 pnpm $out/bin/pnpm
      install -Dm644 LICENSE $out/share/doc/pnpm/LICENSE
      install -Dm644 THIRD-PARTY-NOTICES.md $out/share/doc/pnpm/THIRD-PARTY-NOTICES.md
      runHook postInstall
    '';
    doInstallCheck = true;
    installCheckPhase = ''
      export HOME=$TMPDIR
      test "$($out/bin/pnpm --version)" = "${pnpmVersion}"
    '';
    # fetchPnpmDeps reads these. nodejs-slim only runs nixpkgs' store-db fixup
    # tool inside the dependency fetcher; it is not part of the package closure.
    passthru = {
      inherit nodejs-slim;
      majorVersion = lib.versions.major pnpmVersion;
    };
    meta = {
      description = "pnpm ${pnpmVersion} prebuilt executable";
      homepage = "https://pnpm.io/";
      license = lib.licenses.mit;
      sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
      platforms = [ "x86_64-linux" ];
      mainProgram = "pnpm";
    };
  };

  # tls-client-node 0.2.0 would download the *latest* release at first use.
  # The package passes this exact file through DURINDOOR_TLS_NATIVE_LIBRARY_PATH.
  tlsClientVersion = "1.18.1";
  tlsClientLibrary = stdenv.mkDerivation {
    pname = "tls-client-library";
    version = tlsClientVersion;
    src = fetchurl {
      url = "https://github.com/bogdanfinn/tls-client/releases/download/v${tlsClientVersion}/tls-client-linux-ubuntu-amd64-${tlsClientVersion}.so";
      sha256 = "719ad7f9772d4a72572e4eb9c1aace289a13eaa9bf3862c32f5dce6222d5644f";
    };
    dontUnpack = true;
    nativeBuildInputs = [ autoPatchelfHook ];
    dontStrip = true;
    installPhase = ''
      runHook preInstall
      install -Dm555 $src $out/lib/tls-client-linux-amd64-${tlsClientVersion}.so
      runHook postInstall
    '';
    passthru.libraryPath = "lib/tls-client-linux-amd64-${tlsClientVersion}.so";
    meta = {
      description = "bogdanfinn/tls-client ${tlsClientVersion} shared library (prebuilt)";
      homepage = "https://github.com/bogdanfinn/tls-client";
      license = lib.licenses.bsd3;
      sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
      platforms = [ "x86_64-linux" ];
    };
  };
in
assert lib.assertMsg (nvmrc == nodeVersion) ".nvmrc (${nvmrc}) does not match the pinned Node.js ${nodeVersion}";
assert lib.assertMsg (
  rootManifest.packageManager == "pnpm@${pnpmVersion}"
) "package.json packageManager is not pnpm@${pnpmVersion}";
assert lib.assertMsg (
  cliManifest.packageManager == "pnpm@${pnpmVersion}"
) "cli/package.json packageManager is not pnpm@${pnpmVersion}";
{
  inherit nodejs pnpm tlsClientLibrary;
}
