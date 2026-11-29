# Codex context windows and profiles

Open the Codex card under CLI Tools. Choose a model, then choose a context preset
or enter an integer from 1 to 100000000 tokens. **Model default** (or an empty
custom value) clears the override. Apply saves the settings and updates the model
catalog. Restart or reopen Codex manually afterward.

The override sets both catalog context limits for the main model. A different
subagent model retains its catalog defaults; when the models are identical, the
main override takes precedence. A larger advertised window does not increase a
provider's actual supported capacity.

Apply removes the obsolete top-level `model_max_output_tokens` field. Nested
limits and unrelated settings remain intact. Reset clears the managed main
context override, restores the previous catalog pointer through the existing
backup, and leaves unrelated profiles intact. A config using a different provider
retains its context override when reset.

Use **Add profile** to create a named model/context configuration. Names contain
1–64 letters, digits, dashes or underscores, except `config`; names are normalized
to lowercase. Edit a profile to change its model or clear its context override.
Deletion requires confirmation. Run the displayed `codex -p <name>` command as
supported by your Codex installation.

Profiles live in `~/.codex/<name>.config.toml`. Each profile references its own
`durindoor-profile-<name>-models.json` catalog, so profiles can use different windows
for the same model without modifying main settings. Existing unrelated profile
fields are preserved. A malformed file, foreign provider/owner, or linked path
must be repaired by the operator before editing. Profile reads expose only the
name, model, context and command. Profile operations do not touch `auth.json` or
create a main `config.toml`. Deleting a profile keeps its catalog for already-open
sessions; it does not delete other profiles or catalogs.

For API callers, omitting `contextWindow` preserves an existing explicit override.
Send `null` or `""` to clear it. New profiles without that field use defaults.
Numeric strings follow the same integer bounds as numeric values; booleans,
objects, arrays, fractions, nonfinite and out-of-range values are rejected before
writes. Profile saving needs a usable bundled catalog; failures preserve the
previous profile and catalog. No background daemon is restarted automatically.
