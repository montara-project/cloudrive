import { slots } from '../pools/pool-rate'

// Keep native File objects intact through the destination dialogs.
const droppedPaths = new WeakMap<File, string>()

function segment(name: string) {
  if (!name.trim() || name === '.' || name === '..' || /[\\/\p{Cc}]/u.test(name))
    throw new Error('Invalid upload path')
  return name
}

export function uploadPath(file: File) {
  const path = droppedPaths.get(file) ?? (file.webkitRelativePath || file.name)
  if (/^[a-z]:\//i.test(path)) throw new Error('Absolute upload path')
  const parts = path.split('/').map(segment)
  if (parts.pop() !== file.name) throw new Error('Filename mismatch')
  return parts.join('/')
}

async function walk(entry: FileSystemEntry, prefix: string, files: File[]) {
  const path = prefix + segment(entry.name)
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject)
    )
    droppedPaths.set(file, path)
    files.push(file)
    return
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    )
    if (!batch.length) break
    for (const child of batch) await walk(child, path + '/', files)
  }
}

export async function droppedFiles(data: DataTransfer) {
  // The browser releases the drag data store as soon as the event returns.
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile())
  if (!entries.some((entry) => entry && 'isDirectory' in entry && entry.isDirectory))
    return Array.from(data.files)
  const files: File[] = []
  for (const entry of entries) {
    if (!entry) throw new Error('Unreadable drop')
    if ('isDirectory' in entry) await walk(entry, '', files)
    else files.push(entry)
  }
  return files
}

export type CreateFolder = (parent: string, name: string, signal: AbortSignal) => Promise<string>

export function folderResolver(root: string, create: CreateFolder, signal: AbortSignal) {
  const inFlight = new Map<string, Promise<string>>()
  const limit = slots(3)
  return (path: string) => {
    let parent = Promise.resolve(root)
    let key = ''
    if (path)
      for (const name of path.split('/')) {
        key += name + '/'
        let next = inFlight.get(key)
        if (!next) {
          next = parent.then((id) =>
            limit(async () => {
              signal.throwIfAborted()
              const child = await create(id, name, signal)
              signal.throwIfAborted()
              if (!child) throw new Error('Missing folder ID')
              return child
            })
          )
          inFlight.set(key, next)
        }
        parent = next
      }
    return parent
  }
}
