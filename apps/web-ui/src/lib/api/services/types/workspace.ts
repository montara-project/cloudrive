import type { PaginateDto } from '@cloudrive/shared/dtos'
import type {
  AxiosDeleteResponse,
  AxiosItemResponse,
  AxiosListResponse,
} from '@cloudrive/shared/types'

import type {
  AddWorkspaceMemberDto,
  CreateWorkspaceDto,
  UpdateWorkspaceDto,
} from '../../dtos/workspace/schema'
import type { Models } from '../../models'

export type WorkspaceResources = {
  list: (orgId: string, params: PaginateDto) => Promise<AxiosListResponse<Models.Workspace>>
  create: (
    orgId: string,
    reqBody: CreateWorkspaceDto
  ) => Promise<AxiosItemResponse<Models.Workspace>>
  get: (wsId: string) => Promise<AxiosItemResponse<Models.Workspace>>
  update: (
    wsId: string,
    reqBody: UpdateWorkspaceDto
  ) => Promise<AxiosItemResponse<Models.Workspace>>
  delete: (wsId: string) => Promise<AxiosDeleteResponse>
}

export type WorkspaceMemberResources = {
  list: (wsId: string, params: PaginateDto) => Promise<AxiosListResponse<Models.WorkspaceMember>>
  add: (
    wsId: string,
    // user_id stays for workspace creation, which adds its creator directly.
    reqBody: AddWorkspaceMemberDto | { user_id: string; role: string }
  ) => Promise<
    AxiosItemResponse<
      Models.WorkspaceMember | (Models.OrganizationInvitation & { email_sent: boolean })
    >
  >
  update: (
    wsId: string,
    userId: string,
    reqBody: { role: string }
  ) => Promise<AxiosItemResponse<Models.WorkspaceMember>>
  remove: (wsId: string, userId: string) => Promise<AxiosDeleteResponse>
}
