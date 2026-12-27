import type { ApiListResponse, Metadata } from '@cloudrive/shared/types'

import { createFileRoute, notFound } from '@tanstack/react-router'
import { useQueryState } from 'nuqs'
import { useEffect, useState } from 'react'

import type { Models } from '@/lib/api/models'

import SessionLoading from '@/components/block/auth/session-loading'
import DashboardContent from '@/components/block/dashboard/content'
import SettingContent from '@/components/block/settings/content'
import SidebarLayout from '@/components/layout/sidebar/layout'
import { MOCK_ORG, MOCK_USER, MOCK_WORKSPACES } from '@/data/mock/dashboard'
import { SESSION_QUERY_KEY } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'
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

const ACCOUNTS: Models.StorageAccount[] = [
  {
    id: 'acc-preview-gdrive',
    organization_id: ORG.id,
    workspace_id: WORKSPACES[0].id,
    provider_id: PROVIDERS[0].id,
    owner_user_id: 'user_preview',
    display_name: 'Google Drive — Ruben',
    account_email: MOCK_USER.email,
    external_account_id: 'gdrive-1',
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
    display_name: 'Dropbox — Ruben',
    account_email: MOCK_USER.email,
    external_account_id: 'dropbox-1',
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
    display_name: 'NAS — Media Share',
    external_account_id: 'nas.local/media',
    status: 'active',
    created_at: NOW,
    updated_at: NOW,
  },
]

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
        by_provider: [],
        quota: { accounts: 3, used_bytes: (499.3 + 1.4 * 1024) * GIB, total_bytes: 3072 * GIB },
        used_only: { accounts: 0, used_bytes: 0, partial_accounts: 0 },
        unknown_accounts: ACCOUNTS.length - 3,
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
      queries.organizations.members.list(ORG.id, { limit: 100 }).queryKey,
      listResponse([
        {
          id: 'mem-preview-1',
          organization_id: ORG.id,
          user_id: 'user_preview',
          role: 'owner',
          created_at: '2025-11-02T09:00:00.000Z',
          updated_at: NOW,
        },
        {
          id: 'mem-preview-2',
          organization_id: ORG.id,
          user_id: 'user_joko',
          role: 'admin',
          created_at: '2026-01-12T09:00:00.000Z',
          updated_at: NOW,
        },
        {
          id: 'mem-preview-3',
          organization_id: ORG.id,
          user_id: 'user_sari',
          role: 'member',
          created_at: '2026-02-03T09:00:00.000Z',
          updated_at: NOW,
        },
      ]),
    ],
    [
      queries.organizations.invitations.list(ORG.id, { limit: 100 }).queryKey,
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
      [
        queries.workspaces.members.list(ws.id, { limit: 100 }).queryKey,
        listResponse([
          {
            id: `wsm-${ws.id}-1`,
            workspace_id: ws.id,
            organization_id: ORG.id,
            user_id: 'user_preview',
            role: 'admin',
            created_at: NOW,
            updated_at: NOW,
          },
          {
            id: `wsm-${ws.id}-2`,
            workspace_id: ws.id,
            organization_id: ORG.id,
            user_id: 'user_joko',
            role: 'member',
            created_at: NOW,
            updated_at: NOW,
          },
        ]),
      ] as [readonly unknown[], unknown],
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
  // The settings content reads `?tab=` / `?view=` (nuqs) as usual, so
  // /preview?content=settings&view=providers deep-links a settings panel.
  return (
    <SidebarLayout>
      <PreviewSurface />
    </SidebarLayout>
  )
}

function PreviewSurface() {
  const [content] = useQueryState('content')

  if (content === 'settings') {
    return <SettingContent />
  }

  return <DashboardContent />
}
