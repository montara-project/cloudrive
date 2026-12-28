import type { NavMainItem, SidebarMenuData } from '@cloudrive/shared/types'

import {
  IconClock,
  IconCategory,
  IconDatabase,
  IconChartPie,
  IconTrash,
  IconFolder,
  IconHome,
  IconSettings,
  IconStar,
  IconUsers,
} from '@tabler/icons-react'

// ── Sidebar menus — mapped to the API surface in apps/api routes.go ──
//
// `scope` marks entries that are meaningless without an active
// organization/workspace; NavMain appends the current context to their links
// so a click keeps the selection instead of dropping the user on an empty page.

const NAV_DRIVE: NavMainItem[] = [
  {
    title: 'Home',
    url: '/dashboard',
    icon: IconHome,
    isActive: false,
    items: [],
  },
  {
    title: 'All Files',
    url: '/drive',
    icon: IconFolder,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Categories',
    url: '/categories',
    icon: IconCategory,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Storage Pools',
    url: '/pools',
    icon: IconDatabase,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Storage Manager',
    url: '/storage-manager',
    icon: IconChartPie,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Recent',
    url: '/recent',
    icon: IconClock,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Starred',
    url: '/starred',
    icon: IconStar,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Shared',
    url: '/shared',
    icon: IconUsers,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Trash',
    url: '/trash',
    icon: IconTrash,
    isActive: false,
    scope: 'workspace',
    items: [],
  },
]

/**
 * Secondary destinations. The S3 gateway and providers are configuration
 * rather than places to browse, so they live in Settings (tabs S3 Gateway and
 * Storage → Providers) instead of the sidebar.
 */
const NAV_SETTINGS: NavMainItem[] = [
  {
    title: 'Settings',
    url: '/settings',
    icon: IconSettings,
    isActive: false,
    items: [],
  },
]

export const SIDEBAR_MENU: SidebarMenuData = {
  user: {
    name: 'User',
    email: '',
    avatar: '',
  },
  navDrive: NAV_DRIVE,
  navSetting: NAV_SETTINGS,
}
