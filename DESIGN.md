# Cloudrive Design Core

Cloudrive should feel like a professional file manager. People can identify a
file, see where it lives, act on it, and return to the same spot in a long list.
Use these defaults for the signed-in web app. [Product principles](PRODUCT.md)
describe the wider product.

## A stable workspace

- Keep the workspace, account and location visible. Use the shell title once.
  In a folder, show breadcrumbs with Back, Forward and Up. Collapse intermediate
  segments first. Keep the current folder and its parent identifiable.
- Use the sidebar for destinations, the toolbar for actions on the current view,
  and the list for content. Keep related controls beside their subject.
  For example, place Manage and Show originals together beside Virtual Drives.
- On desktop, put view selection, scoped search and filters on one line. Align
  primary actions at the start and view controls at the end. Move explanatory
  copy into contextual help. Keep warnings visible where the decision is made.
- Preserve path, sort, filters, scroll anchor and focus across inspection and
  back navigation. A background refresh must not move the user's selection.
  Scope selection and cached results to the current workspace and permissions.

## Density and visual hierarchy

| Element     | Desktop default                                    | Narrow screens and touch                             |
| ----------- | -------------------------------------------------- | ---------------------------------------------------- |
| List row    | 46 px target, 44–48 px for a typical single line   | Stack identity, location and actions as needed       |
| Row spacing | 12 px horizontal inset, 8–12 px between groups     | Keep names readable before adding secondary metadata |
| Text        | 13–14 px primary, 12 px secondary, tabular numbers | Keep readable sizes and allow zoom and wrapping      |
| Icons       | 15–16 px glyph in a 28 × 28 px action target       | At least 44 × 44 px for touch actions                |
| Details     | Right-hand sheet, up to 32 rem wide                | Full-width sheet with a visible close control        |

Use the shared theme tokens for surfaces, borders, focus and text in both
themes. Use one continuous list, a subtle sticky header, fine separators and a
quiet hover state. Give the selected row a persistent highlight and a checked
control. Reserve strong color for the primary action, progress and attention.
Pair every status color with text. Align sizes and dates consistently.

Use [shared controls](packages/shared/src/components/ui) for buttons, Select,
DropdownMenu, Tooltip, Command and Sheet. Use a searchable picker for long
account lists. Avoid native select menus, decorative cards per item and
repeated provider names. Use the [account icon](apps/web-ui/src/components/layout/account-identity.tsx)
with an identifiable account label. Distinguish accounts with similar names.

## Interaction contract

- A folder opens in place. A file opens its preview. A checkbox selects without
  opening. Where selection is supported, provide range selection and keyboard
  access. State the selection scope and any limit before bulk actions.
- Use borderless ghost buttons for row actions with a 4 px gap. Show the background on hover and a visible ring on keyboard focus. Give each a tooltip,
  a row-specific accessible name and visible keyboard focus. Reveal secondary
  actions on hover and focus, and keep them reachable without hover on touch.
  Reserve their space so columns stay aligned.
- Keep Copy and Move in view while browsing long lists. Show selection count,
  direction, destination and estimated size before approval. Spell out actions
  with consequences in the confirmation dialog.
- Let Escape close the topmost overlay and return focus to its trigger. Keep full
  names, paths, timestamps and errors available without relying on hover.
- Distinguish loading, empty folder, no matches, incomplete indexing, denied
  access and provider failure. Give a useful next step. Unknown capacity is
  different from zero capacity.

## Apply the pattern

| Surface          | Information to keep visible                                 | Details on demand                                 |
| ---------------- | ----------------------------------------------------------- | ------------------------------------------------- |
| All Files        | File name, account, size, modified date                     | Full location, original shortcuts and access      |
| Categories       | Category, active account or pool filter, indexing state     | Source locations and indexing progress            |
| Virtual Drives   | Pool name, health, shortcut count                           | Membership, account capacity and distribution     |
| Transfer browser | Both locations, selection, direction and available actions  | Conflicts, sharing impact and space estimate      |
| Transfer Center  | Transfer, source → destination, size, status, time, actions | Files, timeline, speed limit, errors and recovery |

Group shortcuts by verified target identity. Preserve original locations and
keep unrelated same-name files separate. A virtual drive must not imply that
its contents have been copied.

### Reference flow for long transfer histories

Use the [Transfer Center](apps/web-ui/src/components/block/manager/transfers)
as the reference. Show the file name for a single item and an operation with
a count for a batch. Use provider icons at both ends of a consistent route
column. Show active progress inline. Keep completed rows quiet. Report blocked
items explicitly when no files qualify.

Search file paths and account names across pages. Reset the cursor when the
query or filter changes. Fetch item details only when a row opens. Inspect in
a sheet so neighboring rows retain their position. Keep recovery actions
discoverable and explain whether a restore leaves the destination copy intact.

Connecting an account leaves files in place. An explicit Move has a different
contract. Explain what happens to the original after verification, whether
sharing is preserved and when space becomes available. Require separate consent
for Force Move. Preserve ownership checks and show uncertain outcomes clearly.

## Review before shipping

- Try a long history, a single file, long emails, duplicate names, zero eligible
  files, a running job, failures and a restored transfer. Check 500 records
  across pages, including a match beyond page one.
- At 1366 × 844 aim for 12 ordinary rows. At 1707 × 1230 aim for 20. Measure
  with the sidebar open at default zoom. Allow extra height for warnings,
  larger text and touch controls.
- At 320 px, verify no page-level horizontal scrolling, overlapping labels or
  obscured controls. Check light and dark themes, keyboard and touch.
- Open and close details, change a filter, retry an action and switch workspaces.
  Verify focus, scroll position, selection scope and access after each step.
