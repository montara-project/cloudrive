import type { AxiosItemResponse } from '@cloudrive/shared/types'

import type { UpdateProfileDto } from '../../dtos/user/schema'
import type { Models } from '../../models'

export type UserResources = {
  updateMe: (reqBody: UpdateProfileDto) => Promise<AxiosItemResponse<Models.User>>
}
