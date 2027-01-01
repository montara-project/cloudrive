import type { CollectionItem } from '@/lib/api/models/collection'

import { readHref } from '../drive/google-read-link'

/** Google items open by ID. Others open their folder in All Files. */
export function itemHref(item: CollectionItem, org: string, ws: string) {
  if (item.provider_slug === 'google_drive' && item.file_id)
    return readHref(org, ws, item.account_id, item.file_id, false)
  const prefix = item.is_folder ? item.key + '/' : item.key.slice(0, item.key.lastIndexOf('/') + 1)
  return '/drive?' + new URLSearchParams({ org, ws, account: item.account_id, prefix })
}
