import type { PaginateDto } from '@cloudrive/shared/dtos'

import { DEFAULT_PAGINATE } from '@cloudrive/shared/constants'
import { mutationOptions, queryOptions } from '@tanstack/react-query'

import { getQueryClient } from '@/lib/providers/query-client'

import type { CreateWorkspaceDto, UpdateWorkspaceDto } from '../dtos/workspace/schema'
import type { GetBaseParams } from './types/param'

import { services } from '../services'

export const LIST_WORKSPACE_QUERY_KEY = (orgId: string, params?: PaginateDto) => {
  return ['workspaces', orgId, params]
}

export const GET_WORKSPACE_QUERY_KEY = (id: string) => {
  return ['workspaces/id', id]
}

const list = (orgId: string, params?: PaginateDto) =>
  queryOptions({
    queryKey: LIST_WORKSPACE_QUERY_KEY(orgId, params),
    queryFn: async () => {
      const pagination = {
        offset: params?.offset ?? DEFAULT_PAGINATE.offset,
        limit: params?.limit ?? DEFAULT_PAGINATE.limit,
        order_by: params?.order_by,
        order: params?.order,
      }

      const res = await services.workspaces.list(orgId, pagination)
      return res.data
    },
    enabled: !!orgId,
  })

const get = (params: GetBaseParams) =>
  queryOptions({
    queryKey: GET_WORKSPACE_QUERY_KEY(params.id),
    queryFn: async () => {
      const res = await services.workspaces.get(params.id)
      return res.data
    },
  })

const create = (orgId: string) =>
  mutationOptions({
    mutationFn: async (reqBody: CreateWorkspaceDto) => {
      const res = await services.workspaces.create(orgId, reqBody)
      return res.data
    },
    onSuccess: () => {
      getQueryClient().invalidateQueries({ queryKey: ['workspaces', orgId] })
    },
  })

const update = (wsId: string) =>
  mutationOptions({
    mutationFn: async (reqBody: UpdateWorkspaceDto) => {
      const res = await services.workspaces.update(wsId, reqBody)
      return res.data
    },
    onSuccess: () => {
      const qc = getQueryClient()
      qc.invalidateQueries({ queryKey: ['workspaces'] })
      qc.invalidateQueries({ queryKey: GET_WORKSPACE_QUERY_KEY(wsId) })
    },
  })

const del = () =>
  mutationOptions({
    mutationFn: async (wsId: string) => {
      const res = await services.workspaces.delete(wsId)
      return res.data
    },
    onSuccess: (_, wsId) => {
      const qc = getQueryClient()
      qc.invalidateQueries({ queryKey: ['workspaces'] })
      qc.invalidateQueries({ queryKey: GET_WORKSPACE_QUERY_KEY(wsId) })
    },
  })

// Creation and membership are separate requests. Never retry creation after a membership error.
const createWithAdmin = (orgId: string) =>
  mutationOptions({
    mutationFn: async (body: CreateWorkspaceDto) => {
      const {
        data: { data: workspace },
      } = await services.workspaces.create(orgId, body)
      try {
        await services.workspaces.members.add(workspace.id, {
          user_id: workspace.created_by,
          role: 'admin',
        })
        return { workspace, added: true }
      } catch {
        return { workspace, added: false }
      }
    },
    onSuccess: () => getQueryClient().invalidateQueries({ queryKey: ['workspaces', orgId] }),
  })

export const workspaceQueries = {
  createWithAdmin,
  list,
  get,
  create,
  update,
  delete: del,
} as const
