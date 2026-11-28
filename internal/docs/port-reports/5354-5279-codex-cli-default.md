# Codex CLI default from frozen #5354 and #5279

Codex quick setup offers `cx/gpt-6.1-sol` as its default only when that exact ID is in the available, selectable model list. Enter accepts it; `0` cancels. If the default is unavailable, Enter cancels. Numbered selection and other clients retain their existing behavior. The endpoint, prompted API key, and settings payload remain unchanged.

This is one shared CLI facet of frozen heads `638d6fb4e014319723798524115867456ddb5b62` and `29c4faf46850fd0d5b0ca58595396710d75fb8b1`, both compared against `1855aa44473e88feac9d3f131b9c0c5fc9706b68`. It does not close either port. SSE output commitment, header negotiation and catalog equivalence remain separate. Prior image, tool-history and compact-route credits remain as recorded in `frozen-sync-qualification-b.md`. No live account behavior is claimed.

The selector and quick-setup files match qualified candidate `5d05a76cab27d89f080fef7dbe98bd3dc09bd2f3`. That head's focused evidence passed. Its checks step did not run `scripts/checks.sh`.

## Runner-only checks failure

Gate attempt 1 on `5d05a76cab27d89f080fef7dbe98bd3dc09bd2f3`:

- evidence exit 0, 969 ms. `unit/codex-cli-default-5354.test.js`, 8 passed, 28 ms, file duration 370 ms, start 17:25:47.
- checks exit 2, 7 ms. Tail: `/bin/sh: 1: Syntax error: "(" unexpected`
- checks retry exit 2, 7 ms. Same tail.

Attempt 2 stayed on that same head, added no commit, and failed again with checks exit 2. The parse error is the parent log-retention wrapper, not the Codex selector, the focused test, or `scripts/checks.sh`. The unit command, coverage selection, and exit propagation in `scripts/checks.sh` are unchanged. No product or test edit is a fix for that parse error.

Root corrected the wrapper through supported project config at `.orq/config.json` key `checks.unit`. Root validated `sh -n` and ran success exit 0 and failure exit 7 fixture probes, with private logs retained. This report does not re-run those probes and does not claim their logs. On this turn, `sh -n` of the configured inner script exited 0. Full `checks.unit` sha256 is `fbffd202a83fa9353b6fc99a3dd6ca12b1733ee3318ca0d970482b777dbbf8bb`. Inner script sha256 is `0d4b07bc6d52434275017bbc661015b9b358080110173862d17519193575f2e7`.

Corrected configured `checks.unit` command:

```
dd_gate_root=$(mktemp -d /var/tmp/dd-orq.XXXXXX) || exit 1; mkdir -p "$dd_gate_root/home" "$dd_gate_root/data" "$dd_gate_root/tmp" "$dd_gate_root/cache"; set -- PATH="$PATH" LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC CI=1 HOME="$dd_gate_root/home" DATA_DIR="$dd_gate_root/data" TMPDIR="$dd_gate_root/tmp" XDG_CACHE_HOME="$dd_gate_root/cache"; if [ "${ORQ_BASE_SHA+x}" = x ]; then set -- "$@" "ORQ_BASE_SHA=$ORQ_BASE_SHA"; fi; if [ "${ORQ_CHANGED_FILES+x}" = x ]; then set -- "$@" "ORQ_CHANGED_FILES=$ORQ_CHANGED_FILES"; fi; if [ "${ORQ_DELETED_FILES+x}" = x ]; then set -- "$@" "ORQ_DELETED_FILES=$ORQ_DELETED_FILES"; fi; if [ "${ORQ_GATE+x}" = x ]; then set -- "$@" "ORQ_GATE=$ORQ_GATE"; fi; exec env -i "$@" sh -c 'dd_unit_log="$TMPDIR/orq-unit-output.log"
sh scripts/checks.sh unit > "$dd_unit_log" 2>&1
dd_unit_status=$?
cat "$dd_unit_log"
if [ "$dd_unit_status" -ne 0 ]; then
  echo "ORQ failed-command summary:"
  grep "^FAILED:" "$dd_unit_log" || true
  echo "ORQ first assertion context:"
  grep -m 1 -A 24 -E '"'"'^[[:space:]]*(FAIL[[:space:]]|AssertionError:|FAILED:)'"'"' "$dd_unit_log" || true
fi
printf '"'"'\nORQ retained-check head='"'"'
git rev-parse HEAD
printf '"'"'ORQ retained-check exit=%s log=%s\n'"'"' "$dd_unit_status" "$dd_unit_log"
exit "$dd_unit_status"'
```

The `c155` and `a525` lost-assertion failures are separate and still unresolved. This CLI facet does not recover them.
