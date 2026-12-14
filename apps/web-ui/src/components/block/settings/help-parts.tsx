import pkg from '../../../../package.json'

export const APP_VERSION: string = pkg.version

export type ShortcutRow = {
  combo: string[]
  action: string
  where: string
  litKey: string
}

/** Legend rows (Pen `Shortcut Legend`). Only ⌘K is wired in the app today
 *  (global-search.tsx); the rest are the design targets shown lit. */
export const SHORTCUTS: ShortcutRow[] = [
  { combo: ['⌘', 'K'], action: 'Search files', where: 'Everywhere', litKey: 'K' },
  { combo: ['⌘', 'U'], action: 'Upload files', where: 'In Drive', litKey: 'U' },
  { combo: ['⌘', '⇧', 'N'], action: 'New folder', where: 'In Drive', litKey: 'N' },
  { combo: ['[', ']'], action: 'Toggle sidebar', where: 'Everywhere', litKey: '[' },
  { combo: ['⌘', ','], action: 'Open Settings', where: 'From Drive', litKey: ',' },
  { combo: ['esc'], action: 'Back to Drive', where: 'In Settings', litKey: 'esc' },
  { combo: ['?'], action: 'Show shortcuts', where: 'Everywhere', litKey: '/' },
]

export const WHATS_NEW = ['Settings menu in the sidebar', 'Dark mode', 'Faster multipart uploads']

export const SPECIMEN_SPECS: Array<{ label: string; value: string }> = [
  { label: 'Region', value: 'ap-southeast-1' },
  { label: 'Gateway', value: 's3.cloudrive.app' },
  { label: 'Connectors', value: 'gdrive 1.8 · onedrive 1.5' },
  { label: ' ', value: 'dropbox 1.3 · s3_compatible 2.0' },
]

export const ARTICLES = [
  { title: 'Connect an S3-compatible bucket', time: '4 min' },
  { title: 'Rotate an access key without downtime', time: '3 min' },
  { title: 'Why did my upload go to OneDrive?', time: '2 min' },
]

export const DIAGNOSTIC_ITEMS = [
  { ok: true, text: 'App version, build and browser' },
  { ok: true, text: 'Last 200 gateway request IDs and status codes' },
  { ok: true, text: 'Connector errors from the past 7 days' },
  { ok: false, text: 'Never: file names, file contents, key secrets' },
]
