import { isPending, type PoolJob, type PoolTarget } from './pool-queue'
import { fingerprint } from './pool-transfer'

/** What is needed to continue an upload after a reload. Never the file itself. */
export type PendingUpload = PoolTarget & {
  id: string
  userId: string
  /** Name of the lock held by the page that runs this upload. */
  page: string
  idempotency_key: string
  sessionId?: string
  fileName: string
  fileSize: number
  fileLastModified: number
  /** Missing until the upload has started, and in rows of older versions. */
  fingerprint?: string
  offset: number
  state: PoolJob['state']
  savedAt: number
}

export type PendingRows = {
  all: () => Promise<PendingUpload[]>
  write: (put: PendingUpload[], remove: string[]) => Promise<void>
}

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const STORE = 'pending'

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function browserRows(): PendingRows {
  let opened: Promise<IDBDatabase> | undefined
  const open = () => {
    opened ??= (() => {
      const request = indexedDB.open('cloudrive-pool-uploads', 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
      return settled(request)
    })()
    return opened
  }
  return {
    all: async () => settled((await open()).transaction(STORE).objectStore(STORE).getAll()),
    write: async (put, remove) => {
      const tx = (await open()).transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      for (const row of put) store.put(row)
      for (const id of remove) store.delete(id)
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
      })
    },
  }
}

let page = ''
/** Held until the page is gone, so other tabs can tell a running upload from a lost one. */
function pageLock() {
  if (!page) {
    page = `cloudrive-pool-uploads:${crypto.randomUUID()}`
    void navigator.locks?.request(page, () => new Promise(() => {}))
  }
  return page
}
const livePages = async () =>
  new Set([page, ...((await navigator.locks?.query())?.held ?? []).map((lock) => lock.name)])

/**
 * Remembers one user's unfinished uploads. Storage is a convenience: when the
 * browser refuses it, uploads still run and only recovery is missing.
 */
export class PendingUploads {
  private written = new Map<string, string>()
  private tail = Promise.resolve()
  private userId: string
  private rows: PendingRows
  private lock: () => string
  private live: () => Promise<Set<string | undefined>>

  constructor(userId: string, rows = browserRows(), lock = pageLock, live = livePages) {
    this.userId = userId
    this.rows = rows
    this.lock = lock
    this.live = live
  }

  private write(put: PendingUpload[], remove: string[]) {
    if (!put.length && !remove.length) return
    this.tail = this.tail.then(() => this.rows.write(put, remove)).catch(() => {})
  }

  /** Uploads whose page is gone. The user already gave up those in `canceling`. */
  async load(): Promise<{ rows: PendingUpload[]; canceling: PendingUpload[] }> {
    if (!this.userId) return { rows: [], canceling: [] }
    try {
      const [rows, live] = await Promise.all([this.rows.all(), this.live()])
      const lost = rows.filter((row) => !live.has(row.page))
      const old = lost.filter((row) => row.savedAt < Date.now() - MAX_AGE_MS)
      this.remove(old)
      const mine = lost.filter((row) => row.userId === this.userId && !old.includes(row))
      return {
        rows: mine.filter((row) => row.state !== 'canceling'),
        canceling: mine.filter((row) => row.state === 'canceling'),
      }
    } catch {
      return { rows: [], canceling: [] }
    }
  }

  remove(rows: PendingUpload[]) {
    this.write(
      [],
      rows.map((row) => row.id)
    )
  }

  /** Stores what changed since the last call and drops uploads that ended. */
  sync(jobs: PoolJob[]) {
    if (!this.userId) return
    const put: PendingUpload[] = []
    const gone = new Set(this.written.keys())
    for (const job of jobs) {
      if (!isPending(job) && job.state !== 'interrupted') continue
      gone.delete(job.id)
      const { key, upload, state, modified, fingerprint } = job
      const mark = [key, state, modified, fingerprint, upload?.id, upload?.offset].join()
      if (this.written.get(job.id) === mark) continue
      this.written.set(job.id, mark)
      put.push({
        id: job.id,
        userId: this.userId,
        page: this.lock(),
        wsId: job.wsId,
        poolId: job.poolId,
        folder: job.folder,
        place: job.place,
        idempotency_key: key,
        sessionId: upload?.id,
        fileName: job.file.name,
        fileSize: job.file.size,
        fileLastModified: modified,
        fingerprint,
        offset: upload?.offset ?? 0,
        state,
        savedAt: Date.now(),
      })
    }
    for (const id of gone) this.written.delete(id)
    this.write(put, [...gone])
  }
}

const alike = (row: PendingUpload, file: File) =>
  row.fileName === file.name && row.fileSize === file.size
const exact = (row: PendingUpload, file: File) =>
  alike(row, file) && row.fileLastModified === file.lastModified

/**
 * Finds the file for each upload. Phones can give a photo a new modified time
 * each time it is chosen, so name and size also match when only one file and
 * one modified time fit. The queue then sends that file from the start.
 */
export async function matchFiles(rows: PendingUpload[], files: File[]) {
  const spare = files.filter((file) => !rows.some((row) => exact(row, file)))
  const used = new Set<File>()
  // Tells files apart that agree in name, size and modified time.
  const prints = new Map<File, string>()
  for (const file of files)
    if (!spare.includes(file)) prints.set(file, await fingerprint(file).catch(() => ''))
  const known = new Set(rows.map((row) => row.fingerprint))
  const pick = (row: PendingUpload) => {
    const same = files.filter((file) => exact(row, file))
    const own = same.find((file) => row.fingerprint && prints.get(file) === row.fingerprint)
    // The file of another upload must not take this one's place.
    const free = same.filter((file) => !known.has(prints.get(file)))
    return (
      own ??
      free.find((file) => !used.has(file)) ??
      free[0] ??
      (row.fingerprint ? undefined : same[0])
    )
  }
  const found: { row: PendingUpload; file: File }[] = []
  // Two different files can share a name and size, so guess only when nothing else fits.
  const guess = (row: PendingUpload) => {
    const options = spare.filter((file) => alike(row, file))
    const rivals = rows.filter(
      (other) =>
        other.fileName === row.fileName &&
        other.fileSize === row.fileSize &&
        other.fileLastModified !== row.fileLastModified &&
        !files.some((file) => exact(other, file))
    )
    return options.length === 1 && !rivals.length ? options[0] : undefined
  }
  for (const row of rows) {
    const file = pick(row) ?? guess(row)
    if (!file) continue
    used.add(file)
    found.push({ row, file })
  }
  return { found, unmatched: files.filter((file) => !used.has(file)).length }
}
