import type { NavMainItem, SidebarMenuData } from '@cloudrive/shared/types'

import {
  ChartPie,
  Clock3,
  Cloud,
  Database,
  Folder,
  House,
  Layers,
  LayoutGrid,
  Settings,
  Star,
  Tags,
  Trash2,
  Users,
} from 'lucide-react'

// Sidebar menus mapped to the API surface in apps/api routes.go.
// `scope` marks entries that require an active organization/workspace;
// NavMain appends the current context to their links.

export const NAV_FILES: NavMainItem[] = [
  {
    title: 'Home',
    url: '/dashboard',
    icon: House as unknown as NavMainItem['icon'],
    isActive: false,
    items: [],
  },
  {
    title: 'All Files',
    url: '/drive',
    icon: Folder as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Categories',
    url: '/categories',
    icon: LayoutGrid as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Shared',
    url: '/shared',
    icon: Users as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Recent',
    url: '/recent',
    icon: Clock3 as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Starred',
    url: '/starred',
    icon: Star as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Collections',
    url: '/collections',
    icon: Tags as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Trash',
    url: '/trash',
    icon: Trash2 as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
]

export const NAV_STORAGE: NavMainItem[] = [
  {
    title: 'Storage Pools',
    url: '/pools',
    icon: Database as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Storage Manager',
    url: '/storage-manager',
    icon: ChartPie as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Virtual Drives',
    url: '/virtual-drives',
    icon: Layers as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
  {
    title: 'Accounts',
    url: '/storage',
    icon: Cloud as unknown as NavMainItem['icon'],
    isActive: false,
    scope: 'workspace',
    items: [],
  },
]

/**
 * Secondary destinations. The S3 gateway and providers are configuration
 * rather than places to browse, so they live in Settings instead of the main
 * sidebar groups.
 */
const NAV_SETTINGS: NavMainItem[] = [
  {
    title: 'Settings',
    url: '/settings',
    icon: Settings as unknown as NavMainItem['icon'],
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
  navDrive: [...NAV_FILES, ...NAV_STORAGE],
  navSetting: NAV_SETTINGS,
}
