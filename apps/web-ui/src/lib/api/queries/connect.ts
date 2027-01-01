import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { ConnectAuthorizeDto } from '../dtos/connect/schema'

import { services } from '../services'
import { ORGANIZATION_QUERY_KEY } from './organization'

const app = (clientId: string, redirectUri: string, enabled: boolean) =>
  queryOptions({
    queryKey: ['connect/app', clientId, redirectUri],
    queryFn: async () => (await services.connect.app(clientId, redirectUri)).data.data,
    enabled,
    retry: false,
  })

const authorize = () =>
  mutationOptions({
    mutationFn: async (reqBody: ConnectAuthorizeDto) =>
      (await services.connect.authorize(reqBody)).data.data.code,
  })

/** Gives a user who skipped onboarding an organization and a workspace. */
const createWorkspace = () =>
  mutationOptions({
    mutationFn: async (orgId: string) => {
      const organizationId = orgId || (await createPersonalOrganization())
      await services.workspaces.create(organizationId, {
        name: 'Personal',
        slug: 'personal',
        description: '',
      })
    },
    // Also after a failure: the organization may exist without a workspace.
    onSettled: async () => {
      const client = getQueryClient()
      await client.invalidateQueries({ queryKey: ORGANIZATION_QUERY_KEY })
      await client.invalidateQueries({ queryKey: ['workspaces'] })
    },
  })

// Organization slugs are unique across Cloudrive, so this one is random.
async function createPersonalOrganization() {
  const slug = 'personal-' + crypto.randomUUID().slice(0, 13)
  const res = await services.organization.create({ name: 'Personal', slug, logo: '' })
  return res.data.data.id
}

export const connectQueries = { app, authorize, createWorkspace } as const
