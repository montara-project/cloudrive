import type { PaginateDto } from '../dtos/paginate'
import type { ApiListResponse } from '../types/api'

export const DEFAULT_PAGINATE: PaginateDto = {
  offset: 0,
  limit: 10,
}

export function getTotal<TModel>(data: ApiListResponse<TModel> | undefined) {
  return data?.metadata?.total ?? Number(DEFAULT_PAGINATE.limit)
}
