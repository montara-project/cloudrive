import { afterEach, beforeEach, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { PoolUploadControls } from '../src/components/block/pools/pool-upload-controls'
import {
  canKeepAwake,
  keepAwake,
  savedMode,
  uploadModes,
} from '../src/components/block/pools/pool-upload-settings'

const real = ['document', 'navigator', 'localStorage'].map((name) => [
  name,
  Object.getOwnPropertyDescriptor(globalThis, name),
])
const set = (name, value) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
afterEach(() => {
  for (const [name, old] of real)
    if (old) Object.defineProperty(globalThis, name, old)
    else delete globalThis[name]
})

let page
let locks
let request
beforeEach(() => {
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  locks = []
  request = async () => {
    const lock = { released: false, release: async () => void (lock.released = true) }
    locks.push(lock)
    return lock
  }
  set('document', page)
  set('navigator', { wakeLock: { request: (type) => request(type) } })
})
const show = async (state) => {
  page.visibilityState = state
  page.dispatchEvent(new Event('visibilitychange'))
  await Bun.sleep(0)
}

test('the wake lock is taken once, again after the page was hidden, and released at the end', async () => {
  const stop = keepAwake()
  await show('visible')
  expect(locks.length).toBe(1)
  // The browser releases it itself when the page is hidden.
  locks[0].released = true
  await show('hidden')
  expect(locks.length).toBe(1)
  await show('visible')
  expect(locks.length).toBe(2)
  stop()
  expect(locks[1].released).toBe(true)
  await show('visible')
  expect(locks.length).toBe(2)
})

test('a lock granted after the uploads ended is released, and a refusal is harmless', async () => {
  const grant = Promise.withResolvers()
  const take = request
  request = () => grant.promise.then(take)
  keepAwake()()
  grant.resolve()
  await Bun.sleep(0)
  expect(locks.map((lock) => lock.released)).toEqual([true])

  request = () => Promise.reject(new Error('low battery'))
  const stop = keepAwake()
  await Bun.sleep(0)
  request = take
  await show('visible')
  expect(locks.length).toBe(2)
  stop()
})

test('without browser support the toggle is hidden and nothing throws', () => {
  expect(canKeepAwake()).toBe(true)
  set('navigator', {})
  expect(canKeepAwake()).toBe(false)
  keepAwake()()
  const html = (awake) =>
    renderToStaticMarkup(<PoolUploadControls settings={{ mode: 'fast', awake }} />)
  expect(html(undefined)).not.toContain('Keep screen awake')
  expect(html(false)).toContain('Keep screen awake')
  expect(html(false)).toMatch(/aria-label="Fast, 4 files at a time" aria-pressed="true"/)
})

test('the saved mode falls back to balanced', () => {
  for (const [saved, mode] of [
    ['save', 'save'],
    ['fast', 'fast'],
    ['toString', 'balanced'],
    [null, 'balanced'],
  ]) {
    set('localStorage', { getItem: () => saved })
    expect(savedMode()).toBe(mode)
  }
  set('localStorage', {
    getItem: () => {
      throw new Error('blocked')
    },
  })
  expect(savedMode()).toBe('balanced')
  expect(Object.values(uploadModes).map(({ files }) => files)).toEqual([1, 3, 4])
})

test('the limit changes while files upload, without interrupting or repeating one', async () => {
  const open = []
  const aborted = []
  let jobs = []
  const queue = new PoolQueue(
    () => ({
      create: ({ idempotency_key }, signal) => {
        const call = Promise.withResolvers()
        signal?.addEventListener('abort', () => aborted.push(idempotency_key))
        open.push({ key: idempotency_key, call })
        return call.promise
      },
    }),
    (next) => (jobs = next),
    () => {}
  )
  const files = Array.from({ length: 12 }, (_, i) => new File(['abcde'], `${i}.txt`))
  const active = () => jobs.filter((job) => job.state === 'active').length
  const finish = async (count) => {
    for (const { call } of open.splice(0, count))
      call.resolve({ id: 'u', state: 'completed', offset: 5, chunk_size: 1, reason: '' })
    await Bun.sleep(1)
  }
  const keys = new Set()
  const note = () => open.forEach(({ key }) => keys.add(key))
  const idle = queue.add(files, { wsId: 'a', poolId: 'p', place: 'Pool' })
  await Bun.sleep(1)
  expect(active()).toBe(3)
  void queue.setLimit(4)
  await Bun.sleep(1)
  expect(active()).toBe(4)
  note()
  void queue.setLimit(1)
  await Bun.sleep(1)
  expect(active()).toBe(4)
  await finish(3)
  expect(active()).toBe(1)
  await finish(1)
  expect(active()).toBe(1)
  note()
  void queue.setLimit(3)
  await Bun.sleep(1)
  expect(active()).toBe(3)
  while (open.length) {
    note()
    await finish(open.length)
  }
  await idle
  expect(jobs.every((job) => job.state === 'completed')).toBe(true)
  expect([keys.size, aborted.length]).toEqual([12, 0])
})
