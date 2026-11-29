# #2305 original 19: evidence gap packet

This is a docs-only evidence packet, not a completion receipt. The exact historical
19 importer paths could not be reconstructed from the bounded sources below.
No per-path disposition is asserted without that membership evidence.

## Sources inspected

- Author-retrieved issue #2305 body and comments, retrieved 2026-11-29 with
  `gh issue view 2305 --repo bloodf/durindoor --json body,comments`.
  Item 1 names legacy Button/Card/Modal/Input/Badge/Drawer/Pagination and reports
  41 legacy importers, 156 DS importers, and V5 Forms/DataTable as a third set.
  The author reported that the body does not enumerate 19 paths and no comment
  matched `19` or `517`. No immutable issue-response copy accompanies this
  packet; these observations are not independently verified here.
- Current `internal/docs/2305-dashboard-cleanup.md`, especially item 1.
  It records adapter/primitive status, not an exact historical importer list.
- That checklist at `b0e9f04fc` and before `6473bbca7` and `b38357c49`.
  Bounded searches for `19`, `import`, and `census` found no 19-path membership.
  Matches inside commit `a4ce362ba19` are commit text, not importer counts.
- `git log --all -S '19' -- internal/docs/2305-dashboard-cleanup.md` and
  `git log --all -- internal/docs/2305-primitive-importers.tsv` identified the
  relevant checklist/census revisions without changing either artifact. Review
  in a separate clone encountered missing object `50f2a571` during `--all`
  traversal, so these searches do not establish exhaustive history coverage.
- Renderer-branch census revisions below are not ancestors of the pinned base;
  the TSV is absent from that base tree.
- Census at `6473bbca7`: 456 rows, 204 unique paths; schema
  `path, primitives, module` (tab-separated).
- Census at `b38357c49`: 517 rows, 216 unique paths; schema adds import kind,
  imported/local binding and resolved module. This is the expanded binding
  census, not evidence that the historical 19 were migrated.

Counts above were calculated directly from each Git-stored TSV with Python's
CSV reader. Neither historical census contains an explicit original19 label.
A row or path subset chosen merely because its count equals 19 would not prove
membership or completion. The renderer-branch checklist also explicitly says
the binding census is not the historical 19-importer acceptance inventory.

## Current authority and limits

Base for this packet: fetched main `736cbb4e41a96c20e28e6b29b96e9aa439f409a2`.
The separate renderer candidate remains frozen on its original branch at
`481e92c5eb8659a86cb3d52a22383b623b829702` (PR #2804).

The current checklist identifies Card/Modal/Drawer/Pagination and Tooltip legacy
files as DS adapters. Toggle's description hook is shared on main. PR #2804
proposes shared Toggle/SegmentedControl button rendering, retaining adapter
policy. Button/Badge/Input/Select remain separately owned. Forms/DataTable remain
feature compositions requiring independent assessment of actual duplication.
None of these facts proves the disposition of an unidentified historical caller.

## Exact missing evidence

Needed: the immutable historical source revision plus the command/filter that
produced the original 19, or the original 19-path output with its source revision.
The record must distinguish production importers from stories/tests, direct
imports from barrel bindings, and callers from adapter modules. An original
handoff or review receipt enumerating those paths would also establish membership
if it identifies the revision.

Until supplied or located, each of the 19 per-path authoritative render routes
and remaining migrations is unresolved. No concrete required caller path can be
named from this evidence without fabricating membership. Parent/Review can use
this packet to locate that precise missing historical record; it must not close
item 1 from the 517-binding census or from adapter consolidation alone.

Only this new document changed. No renderer, feature caller, frozen report,
checklist, census, inventory or generated artifact changed. Documentation-only
verification: separate `git diff --check`; no product gate or test run.
