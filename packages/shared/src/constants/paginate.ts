import type { PaginateDto } from '../dtos/paginate'
import type { ApiListResponse } from '../types/api'

/** Default list page: first page, ten rows. */
export const DEFAULT_PAGINATE: Required<Pick<PaginateDto, 'offset' | 'limit'>> = {
  offset: 0,
  limit: 10,
}

export function getTotal<TModel>(data: ApiListResponse<TModel> | undefined) {
  return data?.metadata?.total ?? Number(DEFAULT_PAGINATE.limit)
}
