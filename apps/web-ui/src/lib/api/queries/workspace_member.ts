import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { AddWorkspaceMemberDto } from '../dtos/workspace/schema'

import { services } from '../services'
import { loadAccounts } from './load-accounts'

export const LIST_WORKSPACE_MEMBER_QUERY_KEY = (wsId: string, params?: PaginateDto) => {
  return ['workspaces/members', wsId, params]
}

export const GET_WORKSPACE_MEMBER_QUERY_KEY = (wsId: string, userId: string) => {
  return ['workspaces/members/id', wsId, userId]
}

const list = (wsId: string, params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_WORKSPACE_MEMBER_QUERY_KEY(wsId, params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.workspaces.members.list(wsId, pagination)
      return res.data
    },
    enabled: !!wsId,
  })

const add = (wsId: string) =>
  mutationOptions({
    // The response may carry a one-time invitation token; never cache it.
    gcTime: 0,
    mutationFn: async (reqBody: AddWorkspaceMemberDto) => {
      const res = await services.workspaces.members.add(wsId, reqBody)
      return res.data
    },
    onSuccess: () => {
      const client = getQueryClient()
      client.invalidateQueries({ queryKey: ['workspaces/members', wsId] })
      client.invalidateQueries({ queryKey: ['organizations/invitations'] })
    },
  })

const update = (wsId: string) =>
  mutationOptions({
    mutationFn: async ({ userId, role }: { userId: string; role: string }) => {
      const res = await services.workspaces.members.update(wsId, userId, { role })
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['workspaces/members', wsId] })
    },
  })

const remove = (wsId: string) =>
  mutationOptions({
    mutationFn: async (userId: string) => {
      const res = await services.workspaces.members.remove(wsId, userId)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['workspaces/members', wsId] })
    },
  })

export const workspaceMemberQueries = {
  all: (id: string) =>
    queryOptions({
      queryKey: ['workspaces/members', id, 'all'],
      queryFn: () => loadAccounts(id, services.workspaces.members.list),
      enabled: !!id,
    }),
  list,
  add,
  update,
  remove,
} as const
