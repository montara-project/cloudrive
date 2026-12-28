import type { StorageAccountResources } from '../services/types/storage-account'

export async function loadAccounts(wsId: string, list: StorageAccountResources['list']) {
  const { data: first } = await list(wsId, { offset: 0, limit: 100 })
  const data = [...first.data]
  while (data.length < (first.metadata?.total ?? 0)) {
    const { data: page } = await list(wsId, { offset: data.length, limit: 100 })
    if (!page.data.length) break
    data.push(...page.data)
  }
  return { data, metadata: first.metadata }
}
