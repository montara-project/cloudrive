import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { CreateInvitationDto } from '../dtos/organization/schema'

import { services } from '../services'
import { loadAccounts } from './load-accounts'

export const LIST_ORGANIZATION_INVITATION_QUERY_KEY = (orgId: string, params?: PaginateDto) => {
  return ['organizations/invitations', orgId, params]
}

const list = (orgId: string, params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_ORGANIZATION_INVITATION_QUERY_KEY(orgId, params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.organization.invitations.list(orgId, pagination)
      return res.data
    },
    enabled: !!orgId,
  })

const create = (orgId: string) =>
  mutationOptions({
    gcTime: 0,
    mutationFn: async (reqBody: CreateInvitationDto) => {
      const res = await services.organization.invitations.create(orgId, reqBody)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['organizations/invitations', orgId] })
    },
  })

const update = (orgId: string) =>
  mutationOptions({
    mutationFn: async ({ invitationId, status }: { invitationId: string; status: string }) => {
      const res = await services.organization.invitations.update(orgId, invitationId, { status })
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['organizations/invitations', orgId] })
    },
  })

const del = (orgId: string) =>
  mutationOptions({
    mutationFn: async (invitationId: string) => {
      const res = await services.organization.invitations.delete(orgId, invitationId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['organizations/invitations', orgId] })
    },
  })

const accept = () =>
  mutationOptions({
    gcTime: 0,
    mutationFn: async (token: string) =>
      (await services.organization.invitations.accept(token)).data,
    onSuccess: ({ data }) => {
      const client = getQueryClient()
      client.invalidateQueries({ queryKey: ['organizations/members', data.organization_id] })
      client.invalidateQueries({ queryKey: ['organizations/invitations', data.organization_id] })
      if (data.workspace_name) client.invalidateQueries({ queryKey: ['workspaces/members'] })
      return client.invalidateQueries({ queryKey: ['organizations'] })
    },
  })

export const organizationInvitationQueries = {
  all: (id: string) =>
    queryOptions({
      queryKey: ['organizations/invitations', id, 'all'],
      queryFn: () => loadAccounts(id, services.organization.invitations.list),
      enabled: !!id,
    }),
  accept,
  list,
  create,
  update,
  delete: del,
} as const
