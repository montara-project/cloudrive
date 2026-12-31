import type { ApiListResponse, Metadata } from '@cloudrive/shared/types'

import { createFileRoute, notFound, useRouter } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'
import { useEffect, useState } from 'react'

import type { Models } from '@/lib/api/models'
import type { DriveEntry } from '@/lib/api/services/types/s3'

import SessionLoading from '@/components/block/auth/session-loading'
import DashboardContent from '@/components/block/dashboard/content'
import SidebarLayout from '@/components/layout/sidebar/layout'
import { MOCK_ORG, MOCK_USER, MOCK_WORKSPACES } from '@/data/mock/dashboard'
import { settingsPathForTab } from '@/data/settings-menu'
import { SESSION_QUERY_KEY } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'
import { DRIVE_LIST_QUERY_KEY } from '@/lib/api/queries/drive'
import { getOptimisticSession } from '@/lib/auth/handler'
import { getQueryClient } from '@/lib/providers/query-client'

/**
 * DEV-ONLY design preview for the redesigned dashboard — never linked from
 * the nav; production builds answer 404 (see `beforeLoad`).
 *
 * The real /dashboard gates on a live session probe and seeded organizations;
 * this route renders the same shell + content with the React Query cache
 * pre-seeded so the layout can be reviewed (and screenshotted) with mock data
 * and no backend. Seeds are reapplied when a seeded query errors or the
 * session probe answers null, so the preview stays stable across refocuses
 * and the session poll.
 */
export const Route = createFileRoute('/preview/')({
  beforeLoad: () => {
    if (import.meta.env.PROD) throw notFound()
  },
  head: () => ({ meta: [{ title: 'Preview | Cloudrive' }] }),
  component: PreviewPage,
})

const NOW = '2026-10-24T09:00:00.000Z'
const GIB = 1024 ** 3

const ORG: Models.Organization = {
  id: MOCK_ORG.id,
  name: MOCK_ORG.name,
  slug: MOCK_ORG.slug,
  created_by: 'user_preview',
  created_at: NOW,
  updated_at: NOW,
}

const WORKSPACES: Models.Workspace[] = MOCK_WORKSPACES.map((ws, index) => ({
  id: ws.id,
  organization_id: ORG.id,
  name: ws.name,
  slug: ws.slug,
  created_by: 'user_preview',
  created_at: NOW,
  updated_at: NOW,
  description: index === 0 ? 'Everything the Acme team shares' : undefined,
}))

const PROVIDERS: Models.Provider[] = [
  {
    id: 'prv-preview-gdrive',
    slug: 'google_drive',
    name: 'Google Drive',
    protocol: 'oauth2_cloud',
    auth_type: 'oauth2',
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
  },
  {
    id: 'prv-preview-dropbox',
    slug: 'dropbox',
    name: 'Dropbox',
    protocol: 'oauth2_cloud',
    auth_type: 'oauth2',
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
  },
  {
    id: 'prv-preview-smb',
    slug: 'smb',
    name: 'SMB / Network Share',
    protocol: 'smb',
    auth_type: 'password',
    is_active: true,
    created_at: NOW,
    updated_at: NOW,
  },
]

// Usage is part of the account row, so the dashboard's provider split, health
// counts and near-capacity state all read the same fixture.
const usage = (used: number, total: number | null) => ({
  used_bytes: used,
  total_bytes: total,
  partial: false,
  checked_at: NOW,
})

const ACCOUNTS: Models.StorageAccount[] = [
  {
    id: 'acc-preview-gdrive',
    organization_id: ORG.id,
    workspace_id: WORKSPACES[0].id,
    provider_id: PROVIDERS[0].id,
    owner_user_id: 'user_preview',
    display_name: 'Studio Drive',
    account_email: MOCK_USER.email,
    external_account_id: 'gdrive-1',
    usage: usage(8.2 * 1024 * GIB, 12 * 1024 * GIB),
    status: 'active',
    created_at: NOW,
    updated_at: NOW,
  },
  {
    id: 'acc-preview-dropbox',
    organization_id: ORG.id,
    workspace_id: WORKSPACES[0].id,
    provider_id: PROVIDERS[1].id,
    owner_user_id: 'user_preview',
    display_name: 'Projects',
    account_email: MOCK_USER.email,
    external_account_id: 'dropbox-1',
    usage: usage(1.8 * 1024 * GIB, 2 * 1024 * GIB),
    status: 'active',
    created_at: NOW,
    updated_at: NOW,
  },
  {
    id: 'acc-preview-smb',
    organization_id: ORG.id,
    workspace_id: WORKSPACES[0].id,
    provider_id: PROVIDERS[2].id,
    owner_user_id: 'user_preview',
    display_name: 'Marketing',
    external_account_id: 'nas.local/media',
    usage: usage(6.4 * 1024 * GIB, null),
    status: 'active',
    created_at: NOW,
    updated_at: NOW,
  },
]

// Recent files rows for the dashboard fixture: account-root files, newest
// first, in the shape the Drive listing returns. Sizes are megabytes.
const RECENT: Array<[string, string, number, string, number, number]> = [
  ['Launch brief.pdf', 'file-pdf', 2.4, 'application/pdf', 6, 0],
  [
    'Campaign budget.xlsx',
    'file-xlsx',
    0.814,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    28,
    2,
  ],
  ['Homepage walkthrough.mp4', 'file-mp4', 146, 'video/mp4', 60, 1],
  ['Brand guidelines.pdf', 'file-pdf-2', 8.6, 'application/pdf', 180, 0],
  ['Product photos.zip', 'file-zip', 358, 'application/zip', 60 * 26, 1],
  [
    'Partner agreement.docx',
    'file-docx',
    0.125,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    60 * 30,
    2,
  ],
  ['Winter campaign.png', 'file-png', 5.3, 'image/png', 60 * 34, 0],
  ['Release notes.md', 'file-md', 0.024, 'text/markdown', 60 * 24 * 3, 1],
]

const PREVIEW_FILES: DriveEntry[] = RECENT.map(
  ([name, id, megabytes, contentType, minutes, account]) => ({
    id,
    name,
    type: 'file',
    size: Math.round(megabytes * 1024 ** 2),
    content_type: contentType,
    last_modified: new Date(Date.now() - minutes * 60_000).toISOString(),
    account_id: ACCOUNTS[account]!.id,
    account_name: ACCOUNTS[account]!.display_name,
    provider_slug: PROVIDERS[account]!.slug,
  })
)

const SESSION = {
  user: {
    id: 'user_preview',
    email: MOCK_USER.email,
    first_name: MOCK_USER.name.split(' ')[0],
    last_name: MOCK_USER.name.split(' ')[1],
    job_title: 'Head of Operations',
    bio: "Keeps Montara's files in order. Ask me about storage.",
    phone: '+62 812 3456 7890',
    role: 'user' as const,
    created_at: NOW,
    updated_at: NOW,
  },
  session: { token: 'preview-token' },
  data: { provider: 'custom' as const },
}

const listResponse = <T,>(data: T[]): ApiListResponse<T, Metadata> => ({
  data,
  metadata: { total: data.length, offset: 0, per_page: data.length },
})

/**
 * Every cache entry the preview needs: session (user card), organizations +
 * workspaces (context, folders, breadcrumb), providers + storage accounts +
 * quotas (search, storage card). Keys are derived from the real queryOptions
 * factories so the components read them unchanged.
 */
function buildSeeds(): Array<[readonly unknown[], unknown]> {
  // The signed-in id is the browser's, not the fixture's: role lookups read
  // this list by user id, so the preview must claim a role for the real user.
  const me = getOptimisticSession()?.user.id ?? SESSION.user.id
  return [
    [SESSION_QUERY_KEY, SESSION],
    [queries.organizations.list({ limit: 100 }).queryKey, listResponse([ORG])],
    [queries.workspaces.list(ORG.id, { limit: 100 }).queryKey, listResponse(WORKSPACES)],
    ...WORKSPACES.slice(1).map(
      (ws) =>
        [
          queries.storageAccounts.summary(ws.id).queryKey,
          {
            accounts_total: 0,
            by_status: {},
            by_provider: [],
            quota: { accounts: 0, used_bytes: 0, total_bytes: 0 },
            used_only: { accounts: 0, used_bytes: 0, partial_accounts: 0 },
            unknown_accounts: 0,
          },
        ] as [readonly unknown[], unknown]
    ),
    [queries.providers.list({ offset: 0, limit: 100 }).queryKey, listResponse(PROVIDERS)],
    [
      queries.storageAccounts.summary(WORKSPACES[0].id).queryKey,
      {
        accounts_total: ACCOUNTS.length,
        by_status: { active: ACCOUNTS.length },
        by_provider: PROVIDERS.map((provider) => ({ provider_id: provider.id, count: 1 })),
        quota: { accounts: 2, used_bytes: 10 * 1024 * GIB, total_bytes: 14 * 1024 * GIB },
        used_only: { accounts: 1, used_bytes: 6.4 * 1024 * GIB, partial_accounts: 0 },
        unknown_accounts: ACCOUNTS.length - 3,
      },
    ],
    [
      DRIVE_LIST_QUERY_KEY(WORKSPACES[0].id),
      {
        pages: [
          {
            data: PREVIEW_FILES,
            metadata: { total: PREVIEW_FILES.length, offset: 0, limit: 200 },
          },
        ],
        pageParams: [0],
      },
    ],
    [
      queries.s3.buckets.list(WORKSPACES[0].id, { limit: 100 }).queryKey,
      listResponse([
        {
          id: 'bucket-preview-assets',
          organization_id: ORG.id,
          workspace_id: WORKSPACES[0].id,
          name: 'ws1-assets',
          storage_account_id: ACCOUNTS[0].id,
          root_prefix: '',
          created_by: 'user_preview',
          created_at: NOW,
          updated_at: NOW,
        },
      ]),
    ],
    [
      queries.s3.credentials.list(WORKSPACES[0].id, { limit: 100 }).queryKey,
      listResponse([
        {
          id: 'cred-preview-1',
          workspace_id: WORKSPACES[0].id,
          access_key_id: 'CRBACKUP2025XYZ4F2K',
          label: 'backup-2025',
          status: 'active',
          last_used_at: NOW,
          created_at: '2025-03-12T09:00:00.000Z',
        },
        {
          id: 'cred-preview-2',
          workspace_id: WORKSPACES[0].id,
          access_key_id: 'CR43LAPTOPSYNC9DXA',
          label: 'laptop-sync',
          status: 'active',
          last_used_at: '2026-12-11T08:00:00.000Z',
          created_at: '2026-01-04T09:00:00.000Z',
        },
      ]),
    ],
    [
      queries.organizations.members.all(ORG.id).queryKey,
      listResponse([
        {
          id: 'mem-preview-1',
          display_name: MOCK_USER.name,
          organization_id: ORG.id,
          user_id: me,
          role: 'owner',
          created_at: '2025-11-02T09:00:00.000Z',
          updated_at: NOW,
        },
        {
          id: 'mem-preview-2',
          display_name: 'Joko Santoso',
          organization_id: ORG.id,
          user_id: 'user_joko',
          role: 'admin',
          created_at: '2026-01-12T09:00:00.000Z',
          updated_at: NOW,
        },
        {
          id: 'mem-preview-3',
          display_name: 'Sari Utami',
          organization_id: ORG.id,
          user_id: 'user_sari',
          role: 'member',
          created_at: '2026-02-03T09:00:00.000Z',
          updated_at: NOW,
        },
      ]),
    ],
    [
      queries.organizations.invitations.all(ORG.id).queryKey,
      listResponse([
        {
          id: 'inv-preview-1',
          organization_id: ORG.id,
          email: 'dimas@montara.id',
          role: 'member',
          status: 'pending',
          token: 'preview-token',
          invited_by: 'user_joko',
          expires_at: '2026-12-15T09:00:00.000Z',
          created_at: '2026-12-08T09:00:00.000Z',
          updated_at: '2026-12-08T09:00:00.000Z',
        },
      ]),
    ],
    ...WORKSPACES.flatMap((ws) => [
      ...[
        queries.workspaces.members.list(ws.id, { limit: 100 }),
        queries.workspaces.members.all(ws.id),
      ].map(
        ({ queryKey }) =>
          [
            queryKey,
            listResponse([
              {
                id: `wsm-${ws.id}-1`,
                workspace_id: ws.id,
                organization_id: ORG.id,
                user_id: me,
                display_name: MOCK_USER.name,
                role: 'admin',
                created_at: NOW,
                updated_at: NOW,
              },
              {
                id: `wsm-${ws.id}-2`,
                workspace_id: ws.id,
                organization_id: ORG.id,
                user_id: 'user_joko',
                display_name: 'Joko Santoso',
                role: 'member',
                created_at: NOW,
                updated_at: NOW,
              },
            ]),
          ] as [readonly unknown[], unknown]
      ),
      [
        queries.storageAccounts.all(ws.id).queryKey,
        listResponse(ws.id === WORKSPACES[0].id ? ACCOUNTS : []),
      ] as [readonly unknown[], unknown],
    ]),
  ]
}

function PreviewPage() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const queryClient = getQueryClient()
    const seeds = buildSeeds()

    const applySeed = (key: readonly unknown[]) => {
      const seed = seeds.find(([seedKey]) => JSON.stringify(seedKey) === JSON.stringify(key))
      if (seed) queryClient.setQueryData(seed[0], seed[1])
    }

    seeds.forEach(([key, data]) => queryClient.setQueryData(key, data))
    // One frame of the loading shell before the seeded render — keeps the
    // ready flag out of a synchronous setState-in-effect.
    queueMicrotask(() => setReady(true))

    // Keep the preview sticky: the session probe answers null without a live
    // backend and list queries error on refetch — reapply the fixture data.
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      const { query } = event
      if (query.state.status === 'error') applySeed(query.queryKey)
      if (
        JSON.stringify(query.queryKey) === JSON.stringify(SESSION_QUERY_KEY) &&
        query.state.data === null
      ) {
        applySeed(query.queryKey)
      }
    })

    return unsubscribe
  }, [])

  if (!ready) {
    return <SessionLoading />
  }

  // `?content=` picks the page under review — defaults to the dashboard.
  // /preview?content=settings&tab=storage&view=providers deep-links a settings page.
  return (
    <SidebarLayout>
      <PreviewSurface />
    </SidebarLayout>
  )
}

function PreviewSurface() {
  const [content] = useQueryState('content')
  const [tab] = useQueryState('tab')
  const { routesByPath } = useRouter()
  // Reuse the page the real settings route lazy-loads.
  const SettingsPage = routesByPath[settingsPathForTab(tab)].options.component

  return content === 'settings' && SettingsPage ? <SettingsPage /> : <DashboardContent />
}
