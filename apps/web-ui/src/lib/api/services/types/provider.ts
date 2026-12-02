import type { PaginateDto } from '@cloudrive/shared/dtos'
import type { AxiosListResponse } from '@cloudrive/shared/types'

import type { Models } from '../../models'

export type ProviderResources = {
  list: (params?: PaginateDto) => Promise<AxiosListResponse<Models.Provider>>
}
