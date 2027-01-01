---
name: Cloudrive
description: "Unified multi-cloud file manager and S3 gateway design system across web-ui, main-web, shared primitives, and docs."
colors:
  deep-maritime-blue: "#003f78"
  sky-signal-dark: "#9addff"
  deep-hull-ink: "#081929"
  cloudrive-azure: "#0078d4"
  cloudrive-azure-hover: "#106ebe"
  cloudrive-azure-app-hover: "#0069bf"
  active-channel-blue: "#006abf"
  active-channel-blue-dark: "#7ec0ff"
  focus-beacon-light: "#005da8"
  focus-beacon-dark: "#82ccff"
  harbor-navy: "#12243e"
  harbor-navy-hover: "#1e3352"
  harbor-navy-border: "#2a3b54"
  harbor-beacon: "#60aff1"
  harbor-rail-text: "#d1e1f7"
  sea-pine-success: "#00452d"
  seafoam-success-dark: "#8defc1"
  amber-shoal-warning: "#573400"
  sunbeam-warning-dark: "#ffda89"
  crimson-buoy-destructive: "#850f25"
  coral-destructive-dark: "#ffbdbd"
  marketing-alert-red: "#c02626"
  deep-indigo-info: "#472581"
  lavender-info-dark: "#e1ceff"
  pure-canvas: "oklch(1 0 0)"
  marketing-mist-canvas: "#f7f9fb"
  cool-mist-panel: "oklch(0.9812 0.0034 247.9)"
  pale-surf-muted: "oklch(0.968 0.007 247.896)"
  sidebar-active-wash: "#e0eefe"
  fine-hull-border: "oklch(0.929 0.013 255.508)"
  control-slate-outline: "#707e91"
  deep-slate-ink: "oklch(0.208 0.042 265.755)"
  harbor-muted-ink: "#39475b"
  shell-secondary-ink: "#536881"
  midnight-rail-panel: "oklch(0.135 0.018 258)"
  deep-slate-canvas: "oklch(0.16 0.02 258)"
  tidal-card-dark: "oklch(0.205 0.022 258)"
  slate-muted-dark: "oklch(0.24 0.022 258)"
  elevated-popover-dark: "oklch(0.255 0.024 258)"
  slate-border-dark: "oklch(0.3 0.024 258)"
  control-outline-dark: "#8e9eb5"
  frost-ink-dark: "oklch(0.95 0.006 258)"
  mist-muted-dark: "#d1dbea"
  sidebar-active-wash-dark: "#14294a"
typography:
  display:
    fontFamily: "'Nunito', ui-sans-serif, system-ui, sans-serif"
    fontSize: "5.25rem"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "'Nunito', ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 900
    lineHeight: 1.2
    letterSpacing: "-0.023em"
  title:
    fontFamily: "'Nunito', ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 800
    lineHeight: 1.35
    letterSpacing: "-0.018em"
  body:
    fontFamily: "'Nunito', ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
    letterSpacing: "0em"
  label:
    fontFamily: "'Nunito', ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: 1.38
    letterSpacing: "0em"
  mono:
    fontFamily: "'Geist Mono', ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.33
    letterSpacing: "0.02em"
rounded:
  kbd: "5px"
  badge: "7px"
  sm: "8px"
  md: "10px"
  lg: "12px"
  menu: "15px"
  xl: "16px"
  auth: "24px"
  full: "9999px"
spacing:
  action-gap: "4px"
  row-inset: "12px"
  workspace-gap: "14px"
  panel-pad: "20px"
  row-compact: "46px"
  row-comfortable: "54px"
  rail-width: "60px"
  header-height: "68px"
  sidebar-total: "337px"
components:
  button-primary:
    backgroundColor: "{colors.deep-maritime-blue}"
    textColor: "{colors.pure-canvas}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 12px"
  button-cta-pill:
    backgroundColor: "{colors.cloudrive-azure}"
    textColor: "{colors.pure-canvas}"
    typography: "{typography.body}"
    rounded: "{rounded.full}"
    height: "40px"
    padding: "0 20px"
  button-cta-pill-hover:
    backgroundColor: "{colors.cloudrive-azure-hover}"
  button-outline:
    backgroundColor: "{colors.pure-canvas}"
    textColor: "{colors.deep-slate-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 12px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.shell-secondary-ink}"
    rounded: "{rounded.sm}"
    size: "28px"
    padding: "0"
  input-default:
    backgroundColor: "{colors.pure-canvas}"
    textColor: "{colors.deep-slate-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 12px"
  search-bar:
    backgroundColor: "{colors.cool-mist-panel}"
    textColor: "{colors.shell-secondary-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "40px"
    padding: "0 14px"
  badge-default:
    backgroundColor: "{colors.pale-surf-muted}"
    textColor: "{colors.deep-slate-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.badge}"
    padding: "2px 8px"
  card-workspace:
    backgroundColor: "{colors.cool-mist-panel}"
    textColor: "{colors.deep-slate-ink}"
    rounded: "{rounded.md}"
    padding: "20px"
  nav-item-active:
    backgroundColor: "{colors.sidebar-active-wash}"
    textColor: "{colors.active-channel-blue}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: "38px"
    padding: "0 12px"
---

# Design System: Cloudrive

## Overview

**Creative North Star: "The Harbor Control Room"**

Cloudrive is a calm, professional file manager: users identify a file, see which cloud holds it, act on it, and return to the same spot. A fixed 60 px Harbor Navy rail anchors flat, border-defined cool-mist surfaces. Strong blues stay reserved for primary actions, active nav, progress, and attention.

Unifies [packages/shared](packages/shared/src/components/ui), `apps/web-ui`, `apps/main-web`, and `apps/docs`. Per [PRODUCT.md](PRODUCT.md), files stay in connected providers (zero-copy honesty). Rejects neon AI gradients, heavy glassmorphism, per-item file cards, and dark-by-default costumes.

**Dials:** `apps/web-ui` (Operate) `1/1/1` · `apps/main-web` (Persuade) `2/2/2` · `apps/docs` (Read) `1/1/1` (ENERGY/RHYTHM/MOTION).

**Key Characteristics:**
- Fixed 60 px Harbor Navy rail + cool-mist workspace sidebar.
- Flat workspace surfaces; shadows only on overlays and showcases.
- `Nunito` + `Geist Mono` for S3 URIs, paths, keycaps, eyebrows.
- Two blues by role: Deep Maritime Blue vs Cloudrive Azure.
- 46 px/54 px rows; 44 px touch targets on narrow/coarse screens.
- Zero-copy honesty in labels, virtual drives, and confirmations.

## Colors

Frontmatter holds canonical values (`apps/web-ui/src/styles.css`, `apps/main-web/app/globals.css`).

### Primary
- **Deep Maritime Blue** (`deep-maritime-blue`) / **Sky Signal Dark** (`sky-signal-dark` + `deep-hull-ink`): Signed-in `--primary`.
- **Cloudrive Azure** (`cloudrive-azure`): Pill CTAs, active rail org/settings tiles, `main-web` accents (`cloudrive-azure-hover`, `cloudrive-azure-app-hover`).
- **Active Channel Blue** (`active-channel-blue` / `-dark`): Active nav rows and workspace links.
- **Focus Beacon** (`focus-beacon-light` / `-dark`): `--ring`.
- **Harbor Navy Rail** (`harbor-navy`, `-hover`, `-border`, `harbor-beacon`, `harbor-rail-text`): 60 px rail in both themes with 3 px active bar.

### Secondary
- **Status pairs** (always with text): Success (`sea-pine-success`/`seafoam-success-dark`), Warning (`amber-shoal-warning`/`sunbeam-warning-dark`), Destructive (`crimson-buoy-destructive`/`coral-destructive-dark`, `marketing-alert-red`), Info (`deep-indigo-info`/`lavender-info-dark`).
- **Provider bars** (`storage-by-provider.tsx`): `#1478D7`, `#0DA29E`, `#8668D7`, `#E8A33A`, `#C2417F`, `#5B7F3A`.
- **User accent presets** (`appearance.tsx`): `teal` (`#00473f`/`#7de4d4`), `violet` (`#492191`/`#d6c0ff`), `amber` (`#643300`/`#ffd685`), `red` (`#85132a`/`#ffb7bd`). Filter menus inherit; shell menus stay blue.

### Neutral
- **Light:** `pure-canvas`, `marketing-mist-canvas`, `cool-mist-panel`, `pale-surf-muted`, `sidebar-active-wash`, `fine-hull-border`, `control-slate-outline`, `deep-slate-ink`, `harbor-muted-ink`, `shell-secondary-ink`.
- **Dark (258 deg OKLCH):** `midnight-rail-panel` (`0.135`) -> `deep-slate-canvas` (`0.16`) -> `tidal-card-dark` (`0.205`) -> `slate-muted-dark` (`0.24`) -> `elevated-popover-dark` (`0.255`), plus `slate-border-dark`, `control-outline-dark`, `frost-ink-dark`, `mist-muted-dark`, `sidebar-active-wash-dark`.

### Named Rules
**The Two-Blue Role Rule.** Deep Maritime Blue (`sky-signal-dark` dark) for app controls; Cloudrive Azure only for pill CTAs, active rail tiles, and `main-web`.

**The Paired-Status Rule.** Strong color signals action/progress/attention; always pair status color with text.

**The Stepped-Slate Dark Rule.** Keep the 4-step 258-degree lightness ladder across rail, canvas, card, and popover.

## Typography

**Body/Display:** `Nunito` (400-900). **Mono:** `Geist Mono` (400, 700) for S3 URIs, paths, keycaps, eyebrows.

- **Display** (`display`, 800, `3.25rem`-`5.25rem`, lh `1.02`, `-0.025em`): `main-web` hero only.
- **Headline** (`headline`, 900, `1.5rem`-`1.75rem`, lh `1.2`, `-0.023em`): Page/welcome titles (`sr-only` when matching `ShellTitle`).
- **Title** (`title`, 800, `1rem`-`1.3125rem`, lh `1.35`, `-0.018em`): Cards, panels, dialogs.
- **Body** (`body`, 600, `0.875rem`, lh `1.43`): Rows, inputs, prose (`15px` in `pageShell`/`main-web`; `46ch`-`75ch` max).
- **Label** (`label`, 700, `0.8125rem`, lh `1.38`): Raised 13 px `--text-xs` headers, metadata, badges. Sidebar group labels: 11 px uppercase, `1px` tracking.
- **Mono** (`mono`, 700, `0.75rem`, lh `1.33`): S3 URIs, IDs, 11 px `kbd`, eyebrows (`0.18em`).

Honor Appearance scale (`93.75%`/`100%`/`106.25%`); avoid fixed text-clipping heights.

### Named Rules
**The Tabular Metadata Rule.** Use `tabular-nums` for sizes, quotas, counts, page numbers, and counters.

**The Raised Micro-Text Rule.** Never drop table metadata below 13 px (`--text-xs`). 11 px is only for sidebar labels and `kbd`.

## Layout

- **`apps/web-ui`:** `60px` rail + `277px` sidebar (`337px`), `68px` top bar (toggle, breadcrumbs, search max `420px`, actions), `#app-main` (`scrollbar-gutter: stable`). `.core-workspace` caps at `100rem` (`14px` gap, `12px`/`20px` pad). Dashboard: `AccountHealthStrip` over `1fr` + `21rem`/`xl: 27.5rem`.
- **`apps/main-web`:** `72px` sticky header, `1440px` container (`24px`/`120px` pad).
- **`apps/docs`:** Fumadocs neutral preset with `scrollbar-gutter: stable`.

### A stable workspace
- Keep workspace, account, and location visible; use shell title once. Show Back/Forward/Up breadcrumbs; collapse middle segments first (`xl` in header).
- Sidebar: destinations. Toolbar: view actions. List: content. Keep related controls beside their subject (Manage + Show originals beside Virtual Drives).
- Desktop: view selection, scoped search, and filters on one line (primary start, view end). Help in contextual help; warnings beside the decision.
- Preserve path, sort, filters, scroll anchor, focus, and workspace-scoped selection across inspection, back nav, and refreshes.

### Density and visual hierarchy

| Element | Desktop | Narrow / touch |
| --- | --- | --- |
| List row | 46 px (`54px` comfortable); 44-48 px target | Stack identity, location, actions |
| Spacing | 12 px inset, 8-12 px group gap | Keep names readable first |
| Text | 13-14 px primary, 12 px secondary, tabular | Allow zoom and wrapping |
| Icons | 15-16 px in 28×28 px (`36px` comfortable) | >= 44×44 px (`<48rem`, `coarse`) |
| Details | Right sheet, max 32 rem | Full-width sheet with close button |

### Surface contracts

| Surface | Keep visible | Details on demand |
| --- | --- | --- |
| All Files | Name, account, size, modified | Full location, shortcuts, access |
| Categories | Category, account/pool filter, indexing | Sources, indexing progress |
| Virtual Drives | Pool name, health, shortcut count | Membership, capacity, distribution |
| Transfer browser | Both locations, selection, direction, actions | Conflicts, sharing, space estimate |
| Transfer Center | Transfer, source->dest, size, status, time, actions | Files, timeline, speed, errors, recovery |

Group shortcuts by verified target identity; keep unrelated same-name files separate. Virtual drives must not imply copied contents.

### Transfer Center reference flow
In [Transfer Center](apps/web-ui/src/components/block/manager/transfers): single-item name or batch op+count, provider icons on route ends, inline active progress, quiet completed rows, explicit blocked items. Search across pages; reset cursor on query/filter change; fetch details only on row open in a sheet; explain whether restore keeps destination copy. Connecting leaves files in place; explicit Move explains verification, sharing, space, and requires separate Force Move consent.

### Named Rules
**The Stable Anchor Rule.** Inspection, filtering, paging, and refreshes never steal focus, wipe selection, or jump scroll. Reset cursor only when query/filter changes.

**The Touch-Target Escalation Rule.** Icon actions use `--action-size` (`28px`/`36px`), escalating to `44px` below `48rem` or on `pointer: coarse`.

## Elevation & Depth

Tonal layering by default; shadows only on floating overlays, dialogs, auth cards, and hero frames.

- **Control Subtle:** `0 1px 2px 0 rgb(0 0 0 / 0.05)` on shared controls outside flat workspace cards.
- **Menu Floating:** `0 12px 32px #1228491f, 0 2px 6px #1228490e` on `.dashboard-menu`.
- **Auth Card:** `0 20px 48px #0F172B1A` over `.bg-finegrid`.
- **Hero Window:** `0 40px 90px -32px rgba(15, 23, 43, 0.35)` on `main-web`.
- **Dialog Scrim:** `#0D203C63`, `backdrop-filter: none`.

**Motion:** `AnimatedThemeToggler` View Transitions wipe (`animation: none` on roots). `.reduce-motion` collapses transitions to `0.08s` (`.animate-spin` stays `1s`). `cloudrive-shimmer` (`1.9s`), `cloudrive-breathe` (`2s`), and `main-web` `[data-reveal]` (`0.45s`) respect `prefers-reduced-motion`.

### Named Rules
**The Flat-Workspace Rule.** `.core-workspace` surfaces have `box-shadow: none` at rest; use 1 px borders and tint steps.

**The Glass-Free Overlay Rule.** Flat navy scrims without heavy blur; never stack glass across shell layers.

## Shapes

Rooted in `--radius: 0.75rem`: `kbd` `5px`, `badge` `7px`, `sm` `8px` (buttons, inputs, selects, icons; rail tiles `8-11px`), `md` `10px` (workspace cards, drive search; `9px` active nav, `11px` header search), `lg` `12px` (dashboard cards), `menu` `15px`, `xl` `16px` (welcome/hero), `auth` `24px`, `full` `9999px` (focal CTAs, OAuth, waitlist capsule). Crisp 1 px `border-border` dividers, raised `--input` outlines; `.bg-finegrid`/`.bg-dotgrid` only on auth, error, and hero/CTA bands.

### Named Rules
**The Reserved-Pill Rule.** Reserve `9999px` strictly for focal CTAs, OAuth buttons, and the waitlist capsule.

## Components

Refined and utilitarian. Reuse [shared controls](packages/shared/src/components/ui) (searchable pickers for long lists; no native selects or item cards) and [account identity](apps/web-ui/src/components/layout/account-identity.tsx) to distinguish similar names.

- **Buttons:** `button-primary` (`8px`, `36px`, Deep Maritime Blue/Sky Signal). `button-cta-pill` (`full`, `40px`/`44px` mobile, Cloudrive Azure). Row ghost (`button-ghost`): `28`/`36`/`44px`, `4px` gap, hover wash, 2 px `--ring`, tooltip + row `aria-label`, touch-reachable, reserved `--row-actions-width`.
- **Badges:** `badgeVariants` (`default`, `light` 5%, `outline`, `ghost`). Sidebar counters: `7px`, `12px` `tabular-nums`. Sign-in chips: `10.5px` mono + 8 px provider dot.
- **Cards:** Workspace: flat `10px`, 1 px border, `46px` header. Dashboard: flat `12px`, `border-b`. Welcome: `16px`, `fetchPriority="high"` art.
- **Inputs:** 1 px `--input`, `8px` (`10px` drive search), `36px` `md` (`sm` 32, `lg` 40, `xl` 48), mobile `text-base`, 3 px `--ring` focus. Header `search-bar`: `40px`, `11px` radius, `1.5px` Cloudrive Azure focus, `⌘ K`/`Esc`, portal results.
- **Navigation:** `60px` Harbor Navy rail (`32px` tiles, 3 px indicator, Add, Settings) + `277px` sidebar (`68px` header, `52px` switcher, `9px` active nav, accounts, folders, `NavStorageCard`). Mobile drawer: 44 px targets. `lineTabs`: `48px` min-height.
- **File List & Sheet:** Continuous list, `38px` sticky header, selected highlight + checkbox. Folder opens in place; file previews; checkbox selects; range + keyboard select; scope/limits stated. Copy/Move visible with count/dest/size/verification/sharing/space confirmation; separate Force Move consent; `Escape` returns focus. Separate loading, empty, no matches, incomplete indexing, denied, failure, unknown vs zero capacity.
- **Icons:** `lucide-react` (shell chrome, `16-20px`), `@tabler/icons-react` (lists/transfers, `15-18px`), `AccountIcon`/`ProviderIcon` (`16px`). No decorative emoji.

## Do's and Don'ts

### Do:
- **Do** reuse `packages/shared/src/components/ui` and searchable pickers for long account lists.
- **Do** follow **The Two-Blue Role Rule**, pair status color with text, and use `tabular-nums`.
- **Do** preserve path, sort, filters, scroll, focus, and workspace-scoped selection across nav and refreshes.
- **Do** use 44×44 px targets below `48rem` or on `pointer: coarse`; return focus on `Escape`.
- **Do** keep names/paths/timestamps/errors reachable without hover; separate unknown vs zero capacity.
- **Do** stay zero-copy honest; require explicit confirmation (and Force Move consent) before moving/deleting originals.

### Don't:
- **Don't** use neon gradients, pervasive glows, stacked glass, or dark-by-default costumes.
- **Don't** wrap files/transfers in cards or add drop shadows inside `.core-workspace`.
- **Don't** use native `<select>`, repeated provider names, ambiguous account labels, or pill-shaped utility controls.
- **Don't** imply connecting an account or Virtual Drive copies/syncs files.
- **Don't** fabricate metrics, testimonials, logos, or pricing (per [PRODUCT.md](PRODUCT.md), `main-web` proof is placeholder).
- **Don't** drop table metadata below `13px`, hide focus rings, or eagerly fetch transfer item details for every row.

### Shipping Review Checklist
- Test long history, single file, long emails, duplicate names, zero eligible, running job, failures, restored transfer, and 500 records across pages (match beyond page one).
- At `1366×844` aim for 12 rows; at `1707×1230` aim for 20 (sidebar open, default zoom). Allow room for warnings/touch.
- At `320px`: zero horizontal overflow, no overlapping/obscured controls. Verify light/dark, keyboard, touch, focus, scroll, selection scope, and access.
