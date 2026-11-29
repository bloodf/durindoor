# Nous and GapGPT staging inventory

At baseline head `b1fa2dedb385290e0459ee0465e1244b7ec57833`, the focused Nous suite had 79 passing assertions and one failure: the complete staging-directory equality expected only `nous.json`, while the directory contained the sorted entries `gapgpt.json` and `nous.json`.

The expectation now names both JSON files explicitly and retains strict complete equality. This records pureJSON staging coexistence only; it does not promote GapGPT or change Nous registration, aliases, imports, probes, activation guards, or executable-provider staging. The same focused suite passed after the change. This check covers only `unit/port9r-3363-nous-provider.test.js`; it makes no claim about the full suite or live providers.
