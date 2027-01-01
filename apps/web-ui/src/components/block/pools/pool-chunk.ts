const MIB = 1024 * 1024
const MIN = MIB
export const DEFAULT_CHUNK = 4 * MIB
export const MAX_CHUNK = 8 * MIB
const LARGE_FILE = 32 * MIB
// Common proxies drop a request after 60 seconds, so stay far below that.
const SLOW_MS = 30_000
const QUICK_MS = 10_000
const QUICK_CHUNKS = 3

/**
 * Picks the chunk size for every file that shares a connection. Sizes are powers
 * of two from 1 to 8 MiB, so they always fit Google's 256 KiB steps.
 */
export class ChunkSizer {
  /** The most the chosen mode allows. Large files may use more, except in Save mode. */
  most: number
  private size = DEFAULT_CHUNK
  private cap = MAX_CHUNK
  private quick = 0

  constructor(most = DEFAULT_CHUNK) {
    this.most = most
  }

  next(fileSize: number) {
    const large = fileSize >= LARGE_FILE && this.most >= DEFAULT_CHUNK
    return Math.min(this.size, this.cap, large ? MAX_CHUNK : this.most)
  }

  /** Grows after several full chunks in a row that would be quick at twice the size. */
  done(size: number, sent: number, ms: number) {
    if (ms > SLOW_MS) return this.failed(size)
    if (sent < size) return
    this.quick = (ms * this.size * 2) / size <= QUICK_MS ? this.quick + 1 : 0
    if (this.quick < QUICK_CHUNKS) return
    this.quick = 0
    this.size = Math.min(MAX_CHUNK, this.size * 2)
  }

  /** Halves once, even when several files lose the same connection. */
  failed(size: number) {
    this.quick = 0
    this.size = Math.max(MIN, Math.min(this.size, size / 2))
  }

  /** After a 413 that size is never tried again. False when it cannot get smaller. */
  refused(size: number) {
    if (size <= MIN) return false
    this.cap = Math.min(this.cap, size / 2)
    return true
  }
}
