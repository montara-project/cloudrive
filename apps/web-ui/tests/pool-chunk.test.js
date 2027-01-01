import { expect, test } from 'bun:test'

import { ChunkSizer } from '../src/components/block/pools/pool-chunk'
import { PoolQueue } from '../src/components/block/pools/pool-queue'
import { transfer } from '../src/components/block/pools/pool-transfer'
import { uploadModes } from '../src/components/block/pools/pool-upload-settings'

const MIB = 1024 * 1024
const http = (status) =>
  Object.assign(new Error('http'), {
    isAxiosError: true,
    response: { status, headers: {}, data: {} },
  })
const file = (size) => new File([new Uint8Array(size)], 'a.bin')

/** A server that stores every chunk, unless `answer` throws first. */
function server(answer = () => {}, limits = { chunk_size: 4 * MIB, max_chunk_size: 8 * MIB }) {
  const sent = []
  let offset = 0
  let size = 0
  const view = () => ({
    id: 'u',
    size,
    offset,
    failovers: 0,
    reason: '',
    ...limits,
    state: offset === size ? 'completed' : 'uploading',
  })
  return {
    sent,
    create: async (body) => {
      size = body.size
      offset = 0
      return view()
    },
    status: async () => view(),
    chunk: async (_, at, body) => {
      expect(at).toBe(offset)
      if (at + body.size < size) expect(body.size % (256 * 1024)).toBe(0)
      sent.push(body.size / MIB)
      answer(body.size, sent.length)
      offset += body.size
      return view()
    },
  }
}
const send = (api, size, sizer) =>
  transfer(api, {
    file: file(size),
    key: 'k',
    signal: new AbortController().signal,
    onUpdate() {},
    wait: async () => {},
    sizer,
  })

test('the mode and the file size decide the largest chunk', () => {
  for (const [mode, small, large] of [
    ['save', 2, 2],
    ['balanced', 4, 8],
    ['fast', 8, 8],
  ]) {
    const sizer = new ChunkSizer(uploadModes[mode].chunk)
    expect(sizer.next(100 * MIB)).toBe(Math.min(4, large) * MIB)
    for (let i = 0; i < 3; i++) sizer.done(4 * MIB, 4 * MIB, 1000)
    expect([sizer.next(5 * MIB), sizer.next(32 * MIB)]).toEqual([small * MIB, large * MIB])
  }
})

test('only full and quick chunks in a row make the size grow', () => {
  const sizer = new ChunkSizer(8 * MIB)
  const grown = () => sizer.next(MIB) > 4 * MIB
  for (let i = 0; i < 9; i++) sizer.done(4 * MIB, MIB, 10)
  for (let i = 0; i < 9; i++) sizer.done(4 * MIB, 4 * MIB, i % 3 === 2 ? 6000 : 1000)
  expect(grown()).toBe(false)
  for (let i = 0; i < 3; i++) sizer.done(4 * MIB, 4 * MIB, 5000)
  expect(grown()).toBe(true)
})

test('failures and slow chunks step down to 1 MiB, once per lost connection', () => {
  const sizer = new ChunkSizer(8 * MIB)
  for (let i = 0; i < 3; i++) sizer.done(4 * MIB, 4 * MIB, 1)
  for (let i = 0; i < 4; i++) sizer.failed(8 * MIB)
  expect(sizer.next(1)).toBe(4 * MIB)
  sizer.done(4 * MIB, 4 * MIB, 31_000)
  expect(sizer.next(1)).toBe(2 * MIB)
  for (let i = 0; i < 4; i++) sizer.failed(sizer.next(1))
  expect(sizer.next(1)).toBe(MIB)
  for (let i = 0; i < 9; i++) sizer.done(sizer.next(1), sizer.next(1), 1)
  expect(sizer.next(1)).toBe(8 * MIB)
  const save = new ChunkSizer(2 * MIB)
  save.failed(save.next(1))
  expect(save.next(1)).toBe(MIB)
})

test('a dropped, timed out or refused chunk is sent again in smaller parts', async () => {
  for (const error of [new Error('network'), http(408), http(502), http(524), http(413)]) {
    const api = server((size) => {
      if (size > MIB) throw error
    })
    expect((await send(api, 3 * MIB + 5)).state).toBe('completed')
    expect(api.sent.slice(0, 5)).toEqual([3 + 5 / MIB, 2, 1, 1, 1])
  }
})

test('a refused size is never tried again, and the smallest one ends the upload', async () => {
  const sizer = new ChunkSizer(8 * MIB)
  const api = server((size) => {
    if (size > 2 * MIB) throw http(413)
  })
  await send(api, 20 * MIB, sizer)
  expect(api.sent).toEqual([4, ...Array(10).fill(2)])
  const never = server(() => {
    throw http(413)
  })
  await expect(send(never, 9 * MIB)).rejects.toThrow('http')
  expect(never.sent).toEqual([4, 2, 1])
})

test('busy and rate limited answers keep the size', async () => {
  for (const status of [429, 409]) {
    const api = server((_, count) => {
      if (count > 1) return
      const error = http(status)
      error.response.data.code = 'busy'
      throw error
    })
    await send(api, 8 * MIB)
    expect(api.sent).toEqual([4, 4, 4])
  }
})

test('a large file grows to 8 MiB, and an older server still gets its own size', async () => {
  const api = server()
  await send(api, 40 * MIB)
  expect(api.sent).toEqual([4, 4, 4, 8, 8, 8, 4])
  const old = server(undefined, { chunk_size: MIB })
  await send(old, 3 * MIB)
  expect(old.sent).toEqual([1, 1, 1])
})

test('a queue shares what it learned and follows the mode', async () => {
  let drop = true
  const apis = []
  const queue = new PoolQueue(
    () => {
      const api = server(() => {
        if (!drop) return
        drop = false
        throw new Error('network')
      })
      apis.push(api)
      return api
    },
    () => {},
    () => {},
    async () => {},
    1
  )
  const target = { wsId: 'w', poolId: 'p', place: 'Pool' }
  await queue.add([file(4 * MIB), file(4 * MIB)], target)
  expect(apis.map(({ sent }) => sent)).toEqual([
    [4, 2, 2],
    [2, 2],
  ])
  void queue.setLimit(1, uploadModes.fast.chunk)
  await queue.add([file(12 * MIB)], target)
  expect(Math.max(...apis[2].sent)).toBe(4)
})
