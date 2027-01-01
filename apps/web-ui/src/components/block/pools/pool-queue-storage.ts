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
  /** Missing until the whole file was read once. */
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

/**
 * Finds the file for each upload by its content. A file with other or unknown
 * content is taken only when no second upload or file has its name and size.
 */
export async function matchFiles(rows: PendingUpload[], files: File[]) {
  const alike = (row: PendingUpload, file: File) =>
    row.fileName === file.name && row.fileSize === file.size
  const prints = new Map<File, string>()
  for (const file of files)
    if (rows.some((row) => row.fingerprint && alike(row, file)))
      prints.set(file, await fingerprint(file).catch(() => ''))
  const used = new Set<File>()
  const found: { row: PendingUpload; file: File }[] = []
  for (const row of rows) {
    const options = files.filter((file) => alike(row, file))
    const same = options.find((file) => row.fingerprint && prints.get(file) === row.fingerprint)
    // The queue sends such a file from the start, as a new upload.
    const only =
      options.length === 1 && rows.filter((other) => alike(other, options[0])).length === 1
    const file = same ?? (only ? options[0] : undefined)
    if (!file) continue
    used.add(file)
    found.push({ row, file })
  }
  return { found, unmatched: files.filter((file) => !used.has(file)).length }
}
