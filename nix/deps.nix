# Fixed-output pnpm stores for the root app and the cli/ package.
#
# These are the only derivations in this package that use the network. Their
# hashes live in nix/pnpm-deps-hashes.json and must come from the Nix fetcher
# itself (see nix/README.md). A `null` entry means "not generated yet": the
# fetcher then runs with an empty hash so Nix reports the real one, and the
# consumers (node-modules.nix, package.nix) refuse to evaluate.
{
  lib,
  stdenv,
  fetchPnpmDeps,
  pnpm,
  nodejs,
}:
let
  system = stdenv.hostPlatform.system;
  recordedHashes = (lib.importJSON ./pnpm-deps-hashes.json).${system} or { };
  hashFor = name: recordedHashes.${name} or null;

  # Only the files pnpm reads during a frozen install. Changing either
  # lockfile (or a patch) without regenerating the hash fails the fetch.
  rootLockSource = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../package.json
      ../pnpm-lock.yaml
      ../pnpm-workspace.yaml
      ../patches
    ];
  };
  cliLockSource = lib.fileset.toSource {
    root = ../cli;
    fileset = lib.fileset.unions [
      ../cli/package.json
      ../cli/pnpm-lock.yaml
      ../cli/pnpm-workspace.yaml
    ];
  };

  mkDeps =
    name: src:
    let
      hash = hashFor name;
    in
    fetchPnpmDeps {
      pname = "durindoor-${name}";
      version = (lib.importJSON ../package.json).version;
      inherit src pnpm;
      fetcherVersion = 5;
      hash = if hash == null then "" else hash;
      # pnpm 12 checks engines against the Node it finds; give it the pinned one.
      nativeBuildInputs = [ nodejs ];
      passthru.hashRecorded = hash != null;
    };
in
{
  root = mkDeps "root" rootLockSource;
  cli = mkDeps "cli" cliLockSource;
  recorded = hashFor "root" != null && hashFor "cli" != null;
  inherit system;
}
