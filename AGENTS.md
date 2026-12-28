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

## Frontend conventions (`apps/web-ui`, `apps/admin-ui`)

- **Cloudrive web UI**: Follow [Design Core](DESIGN.md) for file manager layout, interactions, responsive behavior and review checks.

- **Forms**: Always use `useAppForm` from TanStack Form for any form.
- **API call flow**: Follow `src/lib/api/services` -> `src/lib/api/queries` -> `src/components`:
  - `src/lib/api/dtos/`: Request and response types for each model.
  - `src/lib/api/models/`: Mappers for transforming API response objects.
  - `src/lib/api/services/`: Raw API call functions.
  - `src/lib/api/queries/`: Query/mutation definitions consumed by components.
- **Routes & components**: Keep files under `src/routes/` strictly for rendering the page (or page content) and SEO metadata. Place partial components in `src/components/` organized by their respective page, and place other logic in `src/hooks/`, `src/lib/`, or `src/components/`.
