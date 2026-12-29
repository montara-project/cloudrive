import type { PaginateDto } from '@cloudrive/shared/dtos'
import type { AxiosItemResponse, AxiosListResponse } from '@cloudrive/shared/types'

import type { ProviderPreset } from '../../dtos/provider-presets'
import type { Models } from '../../models'

export type ProviderResources = {
  presets: (wsId: string) => Promise<AxiosItemResponse<ProviderPreset[]>>
  addPresets: (
    wsId: string,
    values: ProviderPreset[]
  ) => Promise<AxiosItemResponse<ProviderPreset[]>>
  list: (params?: PaginateDto) => Promise<AxiosListResponse<Models.Provider>>
}
