import {
  IconBell,
  IconBucket,
  IconBuildingCommunity,
  IconCloud,
  IconEye,
  IconInfoCircle,
  IconLink,
  IconPalette,
  IconRefresh,
  IconSettings,
  IconShield,
  IconStack2,
  IconUser,
} from '@tabler/icons-react'

/** Drives the settings sidebar, the shell breadcrumb and the legacy `?tab=` redirect. */
export const SETTINGS_MENU = [
  {
    label: 'Account',
    items: [
      { to: '/settings/account/profile', label: 'Profile', icon: IconUser },
      { to: '/settings/account/security', label: 'Security', icon: IconShield },
      { to: '/settings/account/notifications', label: 'Notifications', icon: IconBell },
    ],
  },
  {
    label: 'General',
    items: [
      { to: '/settings/general', label: 'General', icon: IconSettings },
      { to: '/settings/appearance', label: 'Appearance', icon: IconPalette },
    ],
  },
  {
    label: 'Storage & workspace',
    items: [
      { to: '/settings/storage', label: 'Storage', icon: IconCloud },
      { to: '/settings/sync', label: 'Sync & Indexing', icon: IconRefresh },
      { to: '/settings/s3', label: 'S3 Gateway', icon: IconBucket },
      { to: '/settings/organizations', label: 'Organizations', icon: IconBuildingCommunity },
      { to: '/settings/workspaces', label: 'Workspaces', icon: IconStack2 },
    ],
  },
  {
    label: 'Sharing & other',
    items: [
      { to: '/settings/sharing', label: 'Sharing & Links', icon: IconLink },
      { to: '/settings/privacy', label: 'Privacy', icon: IconEye },
      { to: '/settings/help', label: 'Help & About', icon: IconInfoCircle },
    ],
  },
] as const

export type SettingsPath = (typeof SETTINGS_MENU)[number]['items'][number]['to']

/** Breadcrumb labels for a settings URL; a group named like its page is not repeated. */
export function settingsCrumbs(pathname: string): string[] | undefined {
  const path = pathname.replace(/\/$/, '')
  for (const group of SETTINGS_MENU) {
    const page = group.items.find((item) => item.to === path)
    if (page) return [...new Set(['Settings', group.label, page.label])]
  }
}

/** Old `?tab=` values equal the last path segment; `account` and unknown ones open Profile. */
export function settingsPathForTab(tab?: string | null): SettingsPath {
  const items = SETTINGS_MENU.flatMap((group) => [...group.items])
  return items.find((item) => item.to.endsWith(`/${tab}`))?.to ?? '/settings/account/profile'
}
