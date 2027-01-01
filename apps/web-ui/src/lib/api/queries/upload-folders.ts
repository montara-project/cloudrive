import { isAxiosError } from 'axios'

import { poolServices } from '../services/pools'
import { s3Services } from '../services/s3'

// A conflict can also mean a file or ambiguous names. Only reuse one exact folder.
async function existingFolder(
  error: unknown,
  page: (offset: number) => Promise<{ matches: string[]; count: number; total: number }>
) {
  if (!isAxiosError(error) || error.response?.status !== 409) throw error
  let found: string | undefined
  let offset = 0
  for (;;) {
    const { matches, count, total } = await page(offset)
    for (const id of matches) {
      if (!id || (found && found !== id)) throw error
      found = id
    }
    offset += count
    if (offset >= total) break
    if (!count) throw error
  }
  if (!found) throw error
  return found
}

export function driveFolders(wsId: string, account: string) {
  return async (parent: string, name: string, signal: AbortSignal) => {
    const key = parent + name
    try {
      await s3Services.drive.execute(wsId, { action: 'folder', account, key, signal })
    } catch (error) {
      await existingFolder(error, async (offset) => {
        const {
          data: { data, metadata },
        } = await s3Services.drive.list(
          wsId,
          { account, prefix: parent, offset, limit: 200 },
          signal
        )
        if (metadata.partial) throw error
        const matches = data.filter(
          (f) =>
            f.account_id === account &&
            f.name === name &&
            f.type === 'folder' &&
            !f.read_only &&
            !f.shortcut &&
            !f.unlinked
        )
        return {
          matches: matches.map((f) => f.id || key),
          count: data.length,
          total: Number(metadata.total ?? data.length),
        }
      })
    }
    return key + '/'
  }
}

export function poolFolders(wsId: string, poolId: string) {
  return async (folder_id: string, name: string, signal: AbortSignal) => {
    try {
      const { data } = await poolServices.createFolder(wsId, poolId, { folder_id, name }, signal)
      return data.id
    } catch (error) {
      return existingFolder(error, async (offset) => {
        const { data, metadata } = await poolServices.files(
          wsId,
          poolId,
          { folder_id, sort: 'name', offset, limit: 50 },
          signal
        )
        if (metadata.partial) throw error
        return {
          matches: data.filter((f) => f.is_folder && f.name === name).map((f) => f.id),
          count: data.length,
          total: metadata.total,
        }
      })
    }
  }
}
