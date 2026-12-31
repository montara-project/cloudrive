import { formatBytes } from '@cloudrive/shared/lib'

export function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })
}

/** Stops every request that shares it while the server asks for fewer of them. */
export class RateGate {
  /** Resolves when the current pause ends. Unset while requests may go out. */
  held?: Promise<void>
  until = 0
  private wait: typeof sleep
  private changed?: () => void

  constructor(wait = sleep, changed?: () => void) {
    this.wait = wait
    this.changed = changed
  }

  hold(ms: number) {
    const until = Date.now() + ms
    if (this.held && until <= this.until) return
    this.until = until
    const held = this.wait(ms).then(() => {
      if (this.held !== held) return // a longer pause took over
      this.held = undefined
      this.changed?.()
    })
    this.held = held
    this.changed?.()
  }

  async ready() {
    while (this.held) await this.held
  }
}

/** Runs at most `free` tasks at once, the rest in order. */
export function slots(free: number) {
  const waiting: (() => void)[] = []
  return async <T>(task: () => Promise<T>) => {
    if (free > 0) free--
    else await new Promise<void>((resolve) => waiting.push(resolve))
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else free++
    }
  }
}

const WINDOW_MS = 30_000
const WARMUP_MS = 3000

/** Bytes per second over the last 30 seconds, so single chunks do not make it jump. */
export class SpeedMeter {
  private since = 0
  private samples: { at: number; bytes: number }[] = []

  reset(now = Date.now()) {
    this.since = now
    this.samples = []
  }

  add(bytes: number, now = Date.now()) {
    this.samples = this.samples.filter(({ at }) => at > now - WINDOW_MS)
    this.samples.push({ at: now, bytes })
  }

  /** 0 while there is too little to measure. */
  rate(now = Date.now()) {
    const elapsed = Math.min(WINDOW_MS, now - this.since)
    if (elapsed < WARMUP_MS) return 0
    let bytes = 0
    for (const sample of this.samples) if (sample.at > now - WINDOW_MS) bytes += sample.bytes
    return (bytes * 1000) / elapsed
  }
}

function duration(seconds: number) {
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))}s`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ''}`
}

/** Speed and time left, such as "4.2 MB/s · ~12m left". `held` is the pause left in ms. */
export function paceLabel(rate: number, left: number, held = 0) {
  if (held > 0) return `Server is busy. Continues in ${duration(held / 1000)}`
  if (!left) return 'Finishing…'
  if (!rate) return 'Calculating…'
  return `${formatBytes(rate)}/s · ~${duration(left / rate)} left`
}
