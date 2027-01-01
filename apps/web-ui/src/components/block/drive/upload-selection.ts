import { useEffect, useRef } from 'react'
import { toast } from 'sonner'

import { type CreateFolder, folderResolver, uploadPath } from './folder-upload'

// Preparation belongs to the queue owner, even after its picker closes.
export function useUploadLifetime() {
  const owner = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    owner.current = controller
    return () => controller.abort()
  }, [])
  return () => owner.current?.signal
}

export async function uploadSelection(
  files: File[],
  root: string,
  enqueue: (files: File[], destination: string, path: string) => void,
  create?: CreateFolder,
  refresh?: () => void,
  lifetime?: AbortSignal
) {
  if (lifetime?.aborted) return
  const groups = new Map<string, File[]>()
  let invalid = 0
  for (const file of files) {
    try {
      const path = uploadPath(file)
      const group = groups.get(path) ?? []
      group.push(file)
      groups.set(path, group)
    } catch {
      invalid++
    }
  }
  if (invalid) toast.error(`Skipped ${invalid} files with invalid paths.`)
  if (!create || ![...groups.keys()].some(Boolean)) {
    for (const [path, batch] of groups) enqueue(batch, path ? root + path + '/' : root, path)
    return
  }
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const signal = lifetime ? AbortSignal.any([controller.signal, lifetime]) : controller.signal
  globalThis.addEventListener?.('pagehide', cancel)
  let done = 0
  const id = toast.loading('Preparing folders…', {
    action: { label: 'Cancel', onClick: cancel },
    dismissible: false,
  })
  const resolve = folderResolver(root, create, signal)
  const failures: string[] = []
  const ready = await Promise.all(
    [...groups].map(async ([path, batch]) => {
      try {
        return { batch, path, destination: await resolve(path) }
      } catch {
        failures.push(path)
      } finally {
        done++
        if (!signal.aborted && done < groups.size)
          toast.loading(`Preparing folders… ${done}/${groups.size}`, { id, dismissible: false })
      }
    })
  )
  globalThis.removeEventListener?.('pagehide', cancel)
  toast.dismiss(id)
  refresh?.()
  if (signal.aborted) return
  if (failures.length)
    toast.error(
      `Could not prepare “${failures[0]}”${failures.length > 1 ? ' and ' + (failures.length - 1) + ' other folders' : ''}. Files there were skipped.`
    )
  for (const group of ready) if (group) enqueue(group.batch, group.destination, group.path)
}
