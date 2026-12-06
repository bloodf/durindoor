---
name: "DurinDoor v5 admin review"
description: "Shipped V5 slice, Storybook review lane and archived prototype."
colors:
  canvas: "#f5f7f5"
  surface: "#ffffff"
  text: "#172a20"
  accent: "#17623f"
  info: "#235e43"
  dark-canvas: "#111a15"
  dark-surface: "#1b2921"
  dark-text: "#edf5ed"
  dark-accent: "#9cd9b0"
  dark-info: "#b6d6c0"
---

# Design System: DurinDoor v5 admin review

The `src/shared/ui/v5/` tree holds three lanes. This record names them,
because the shipped slice sits in the same directory as the archived
prototype and both carry stylesheets.

## Shipped lane

`src/shared/ui/v5/production/` is the part the dashboard renders:

- `production/uiVersion.js` — the `DURINDOOR_UI_V5` switch and the root
  attributes it produces. V5 is the default; `DURINDOOR_UI_V5=0` keeps the
  previous UI.
- `production/useUiV5.js` — the client hook the switched components read.
- `production/v5-tokens.css` — the V5 token values. The root layout imports
  it, and `.storybook/preview.jsx` imports it for the review.

App code also imports `NativeSelect.jsx`, `motion/MotionIcon.jsx`,
`combos/CapabilityIcons.jsx`, `combos/ModelSummary.jsx`, `combos/combos.css`,
`dashboards/MonitoringWidget.jsx`, `dashboards/TokenSaverDashboard.jsx`,
`dashboards/model.js`, `login/GateScene.jsx`, `providers/providers.css` and
`usage/UsageWidgetLayout.jsx`. The usage layout is the widget catalog the
shipped `/dashboard/usage` page renders: eight widgets from `usage/layout.js`.

## Review lane

`review.css` is imported by `ReviewFrame.jsx`, the frame that wraps the
review stories. It carries the review-scoped rules — information states,
focus, selection and portaled dialogs — over the token values in
`production/v5-tokens.css`. That token file and the review frame share the
`html[data-ui="v5"]` and `html[data-v5-review="true"]` selectors, so the
review and the shipped app read one token source.

## Archive lane

`v5.css` is the stylesheet of the archived generic prototype. It is
imported by exactly three files, and by nothing else:

- `AdminReview.jsx`
- `Foundation.stories.jsx`
- `Forms.stories.jsx`

Those three files are the archived prototype: their story titles are
`Archive/Rejected v5 prototype/…`, and acceptance excludes them. The
stylesheet is shipped and supported for that archive lane — it is what makes
the archived surfaces render as designed — and no production file imports
it. It is not the active design specification: the active direction is the
shipped slice and the review lane above.

## Design direction

The active direction uses Inter, green actions and forest-neutral
light/dark surfaces. The token source is `production/v5-tokens.css`, and
`review.css` adds information states, focus, selection and portaled dialogs.
Warning and destructive states retain distinct semantic colors and readable
labels. Provider logos keep their original artwork.

The existing dashboard shell keeps task groups, resource headings, theme,
language and account controls. The review bar exposes scenario discovery and
identifies synthetic operations. Page-specific fields and handlers come from
actual components rather than generic form schemas.

Usage is composed into eight independent widgets. Draft order, names, widths
and visibility commit through Save layout; Cancel restores the saved layout.
Pointer drag, keyboard drag and move buttons provide equivalent ordering
paths. Narrow viewports stack widgets and keep wide tables and period
controls in local scroll regions. Usage reset and layout reset have separate
confirmation flows.

Forms keep domain labels, validation, conditional fields, disabled states and
pending feedback. The Storybook native-select boundary uses the shared themed
Select while retaining successful native form serialization and required
validation. Existing modal components retain their focus and dismissal
behavior.

This record covers the shipped slice, the review lane and the archived
prototype. Source reuse and scoped styling do not prove every page has
received a complete visual redesign. Runtime, responsive and accessibility
evidence is recorded separately under `.impeccable/review/v5/`; no live
backend or release claim follows from this record.
