# shellcheck shell=bash
# Offline pnpm install from a fetchPnpmDeps (fetcherVersion 5) store.
# Mirrors nixpkgs' pnpmConfigHook, but takes the store explicitly so the root
# app and cli/ can each use their own fixed-output store in one derivation.
#
#   durindoorPnpmInstall <fetchPnpmDeps output> <writable store dir> [extra pnpm flags...]
#
# Runs in the current directory. Lifecycle scripts never run here; the
# package build performs each required native step explicitly.
durindoorPnpmInstall() {
    local deps=$1 store=$2
    shift 2

    export pnpm_config_pm_on_fail=ignore
    export pnpm_config_trust_lockfile=true
    export pnpm_config_update_notifier=false
    export pnpm_config_side_effects_cache=false
    # Keep the virtual store inside node_modules so every link stays relative.
    export pnpm_config_enable_global_virtual_store=false
    export pnpm_config_package_import_method=clone-or-copy
    export pnpm_config_reporter=append-only
    export npm_config_arch=x64 pnpm_config_arch=x64
    export npm_config_platform=linux pnpm_config_platform=linux

    if [ ! -e "$store/.durindoor-prepared" ]; then
        mkdir -p "$store"
        tar --zstd -xf "$deps/pnpm-store.tar.zst" -C "$store"
        chmod -R +w "$store"
        if [ -f "$store/v11/index.db.sql" ]; then
            sqlite3 "$store/v11/index.db" < "$store/v11/index.db.sql"
            rm "$store/v11/index.db.sql"
        fi
        touch "$store/.durindoor-prepared"
    fi

    pnpm install --offline --frozen-lockfile --ignore-scripts --store-dir "$store" "$@"
}

# Fail if any symlink under $1 resolves outside $1.
durindoorAssertContainedLinks() {
    local root=$1 link target
    while IFS= read -r -d '' link; do
        target=$(realpath -m "$link")
        case "$target" in
            "$root"/*) ;;
            *) echo "symlink escapes $root: $link -> $target" >&2; return 1 ;;
        esac
    done < <(find "$root" -type l -print0)
}

# Print every regular ELF file under the given directories (no symlinks followed).
# Used to patch only the prebuilt binaries instead of running the generic
# fixup over a tree of ~80k files, which does not fit one 300 s command.
durindoorElfFiles() {
    node -e '
      const fs = require("node:fs");
      const path = require("node:path");
      const magic = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
      const buf = Buffer.alloc(4);
      const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const file = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(file);
          else if (entry.isFile()) {
            const fd = fs.openSync(file, "r");
            const n = fs.readSync(fd, buf, 0, 4, 0);
            fs.closeSync(fd);
            if (n === 4 && buf.equals(magic)) console.log(file);
          }
        }
      };
      for (const root of process.argv.slice(1)) walk(root);
    ' "$@"
}

# Run nixpkgs autoPatchelf on the ELF files under the given directories only.
durindoorPatchElfs() {
    local -a elfs
    mapfile -t elfs < <(durindoorElfFiles "$@")
    echo "durindoor: patching ${#elfs[@]} ELF files"
    if [ "${#elfs[@]}" -gt 0 ]; then
        autoPatchelf -- "${elfs[@]}"
    fi
}

# Fail if any symlink under $1 is dangling.
durindoorAssertNoBrokenLinks() {
    local root=$1 link
    while IFS= read -r -d '' link; do
        [ -e "$link" ] || { echo "dangling symlink: $link -> $(readlink "$link")" >&2; return 1; }
    done < <(find "$root" -type l -print0)
}
