# cloudrive

## Agent skills

### Issue tracker

Issues are tracked as GitHub issues in `montara-project/cloudrive` (via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default label vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Multi-context: `CONTEXT-MAP.md` at the root points to per-app `CONTEXT.md` files under `apps/`; system-wide ADRs live in `docs/adr/`, context-scoped ADRs in `apps/<app>/docs/adr/`. See `docs/agents/domain.md`.

## Workflow

- **Feature development & wiring**: When building or wiring a feature, use `/plan` mode first and ask the user about their expectations for the feature and plan before writing code.
- **Verify every finished task**: Before reporting a task as done, run `/ponytail-review` on the diff, fix its findings, and re-run the checks those fixes affect.
- **Review SQL changes**: When a finished task touches SQL or raw queries (including migrations), also check the diff against the `postgres-best-practices` skill and fix every violation before reporting it as done.

## Code comments

- Keep each comment simple and at most 2 lines.
- When an explanation needs more, write it in the workspace's `docs/` directory and leave a comment of at most 2 lines pointing to it:
  - `apps/api/docs/<feature>.md`
  - `apps/main-web/docs/<block>.md`, where `<block>` matches the folder in `src/components/block/`
  - `apps/web-ui/docs/<block>.md`, where `<block>` matches the folder in `src/components/block/`
  - Other workspaces: `apps/<app>/docs/<feature>.md`

## Frontend conventions

- **Design system & product truth (all frontend workspaces)**: Before designing, building, or editing any UI across `packages/shared`, `apps/web-ui`, `apps/main-web`, `apps/docs`, or `apps/admin-ui`, read [DESIGN.md](DESIGN.md) (tokens, typography, layout, density, elevation, shapes, component contracts, surface dials, and shipping review checks) and [PRODUCT.md](PRODUCT.md) (product positioning, zero-copy honesty, and no fabricated proof).
- **UI consistency**: Follow `"The Harbor Control Room"` system and named rules in [DESIGN.md](DESIGN.md): reuse controls from `packages/shared/src/components/ui`, separate `Deep Maritime Blue` (`#003f78` / `#9addff`) and `Cloudrive Azure` (`#0078d4`) by role, keep `.core-workspace` flat with 1 px borders, reserve pill geometry for focal CTAs, pair every status color with text, and enforce 44 px touch targets on narrow/coarse screens. Keep `.impeccable/design.json` in sync when `DESIGN.md` tokens change.

### App architecture (`apps/web-ui`, `apps/admin-ui`)

- **Forms**: Always use `useAppForm` from TanStack Form for any form.
- **API call flow**: Follow `src/lib/api/services` -> `src/lib/api/queries` -> `src/components`:
  - `src/lib/api/dtos/`: Request and response types for each model.
  - `src/lib/api/models/`: Mappers for transforming API response objects.
  - `src/lib/api/services/`: Raw API call functions.
  - `src/lib/api/queries/`: Query/mutation definitions consumed by components.
- **Routes & components**: Keep files under `src/routes/` strictly for rendering the page (or page content) and SEO metadata. Place partial components in `src/components/` organized by their respective page, and place other logic in `src/hooks/`, `src/lib/`, or `src/components/`.
