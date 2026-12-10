# `src/shared/ui` — Durin DS

This directory holds the dashboard's production primitives alongside the
Storybook previews that exercise them. The two are not interchangeable, so
every path in the map below records whether the shipped app imports it.

## What ships and what does not

**Production.** The React primitives in `components/` are rendered by the
dashboard: 185 non-story source files outside `src/shared/ui/` import them,
and the adapters in `src/shared/components/` compose the primitives and
renderers under `components/` so the older call sites keep working.
`tokens.css` is imported by `src/app/layout.js`, so the `--dd-*` custom
properties ship with the app. `editorTheme.js` is imported by the translator
workspace, and `login/durinDoorBackdrop.js` is imported by
`v5/login/gate-scene.js` for the shipped login view.

`v5/` is mixed. The shipped slice is `v5/production/` — `v5-tokens.css` imported
by the root layout (with the former switch and client hook retired) — plus
`v5/NativeSelect.jsx`, `v5/motion/MotionIcon.jsx`,
`v5/login/GateScene.jsx`, `v5/providers/providers.css`,
`v5/usage/UsageWidgetLayout.jsx` and the app-imported files under
`v5/combos/` and `v5/dashboards/`. The rest of `v5/` is the Storybook review
lane and the archived prototype; [v5/DESIGN.md](./v5/DESIGN.md) names each
file and lane.

**Preview.** The pages under `pages/` and the shell under `shell/` are
Storybook previews. No production file imports either directory: the mocked
pages and the preview shell exist to be rendered in Storybook, not to be the
shipped dashboard. The shipped shell is implemented by
`src/shared/components/Sidebar.js` and `src/shared/components/Header.js`,
which have their own Storybook stories.

## Run the previews

```bash
# From the repository root of your isolated worktree:
pnpm install --frozen-lockfile
pnpm run storybook            # http://localhost:6006
```

The Theme toolbar (sun/moon, top of the canvas) flips between
**Dark — Moria stone** (default) and **Light — Parchment**.

## Directory map

| Path | Status | Contents |
| --- | --- | --- |
| `tokens.css` | Production | Raw `--dd-*` custom properties + Tailwind v4 `@theme inline` mapping. Imported by `src/app/layout.js`. Self-contained Tailwind root. |
| `components/` | Production | Production React primitives, each with matching `*.stories.jsx` files. |
| `editorTheme.js` | Production | Translator workspace theme. |
| `login/` | Production | `durinDoorBackdrop.js`, imported by `v5/login/gate-scene.js` for the shipped login view. |
| `v5/production/` | Production | `v5-tokens.css`, the V5 token file the root layout imports (switch and client hook retired). |
| `v5/` | Mixed | The shipped V5 slice, the Storybook review lane and the archived prototype. [v5/DESIGN.md](./v5/DESIGN.md) names each file and lane. |
| `shell/` | Preview | Storybook preview shell, header and sidebar; these preview the UI and are not the shipped shell. |
| `foundation/` | Preview | Token proof: swatches, shape/elevation, typography. |
| `pages/` | Preview | Mocked dashboard page previews, one directory per slug: `<Slug>Page.jsx` and `<Slug>Page.stories.jsx`. |

## Conventions

- **Token-only styling.** No hex values in component sources. Use
  `*-dd-*` utilities (`bg-dd-surface`, `text-dd-muted`,
  `border-dd-border-subtle`, …) so every component flips with the Theme
  toolbar.
- **Literal class strings.** Tailwind v4 scans source text; do not
  interpolate class names. Branch on tone / size / density with lookup
  maps of full literals, then join at render time.
- **CSF3 stories.** `meta` declares `title` and `component`; `tags:
  ["autodocs"]` is opt-in, not required. Check neighboring story before
  adding it. `argTypes` controls are per-story where useful.
- **Page identity.** Every page mock renders `PageHeader` with `icon`,
  `title`, and `subtitle`; `withDashboardShell` supplies preview navigation
  chrome with `activePath` and optional actions. Decorator does not accept or
  render page identity values.

> **Campaign gate:** token text contrast needs foundation remediation before
> page ports. Source token pairs are not served-surface contrast proof, and
> Storybook build, screenshots, or axe alone cannot certify WCAG 2.2 AAA.
> Workers return diffs only; orchestrator owns approved integration and
> measured current-SHA runtime evidence.

## Full documentation

- [internal/docs/design-system.mdx](../../../internal/docs/design-system.mdx)
  tokens, primitives, Storybook, and authoring rules
- [v5/DESIGN.md](./v5/DESIGN.md) the V5 lanes: shipped slice, review lane and
  archived prototype
