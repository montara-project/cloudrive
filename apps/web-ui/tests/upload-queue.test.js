import { expect, test } from 'bun:test'

import { UploadQueue } from '../src/components/block/drive/upload-queue'

const target = { id: 'a', name: 'Drive' }
test('serial raw files, partial failure, provider confirmation and limit', async () => {
  let jobs
  const queue = new UploadQueue((next) => {
    jobs = next
  })
  const files = [
    new File([], 'empty'),
    { name: 'limit', size: 64 << 20 },
    { name: 'over', size: (64 << 20) + 1 },
    new File(['x'], 'last'),
  ]
  const sent = []
  await queue.add(files, target, 'folder/', async (request) => {
    sent.push(request.key)
    expect(request.file).toBe(files.find((file) => request.key.endsWith(file.name)))
    request.onProgress(request.file.size)
    expect(jobs.find((job) => job.key === request.key).state).toBe('sending')
    if (request.file.name === 'limit') throw new Error('Denied')
  })
  expect(sent).toEqual(['folder/empty', 'folder/limit', 'folder/last'])
  expect(jobs.map((job) => job.state)).toEqual(['accepted', 'failed', 'oversize', 'accepted'])
  expect(jobs[1].reason).toBe('Upload failed.')
  queue.clear()
  expect(jobs).toEqual([])
})

test('cancel active, queued and remaining jobs on page exit', async () => {
  let jobs
  const queue = new UploadQueue((next) => {
    jobs = next
  })
  let started = 0
  const done = queue.add(
    ['a', 'b', 'c'].map((name) => new File(['x'], name)),
    target,
    '',
    ({ signal }) => {
      started++
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason))
      )
    }
  )
  await Promise.resolve()
  queue.cancel(jobs[1].controller)
  queue.cancel(jobs[0].controller)
  queue.cancel()
  await done
  expect(started).toBe(1)
  expect(jobs.every((job) => job.controller.signal.aborted)).toBe(true)
})

test('409 requires explicit keep both and shows server-selected name', async () => {
  let jobs
  const queue = new UploadQueue((next) => {
    jobs = next
  })
  const send = async (req) => {
    if (!req.keepBoth) throw { isAxiosError: true, response: { status: 409 } }
    expect(req.key).toBe('folder/a.txt')
    req.onSaved('folder/a (2).txt')
  }
  await queue.add([new File(['x'], 'a.txt')], target, 'folder/', send)
  expect(jobs[0].state).toBe('conflict')
  await queue.keepBoth(jobs[0].controller, send)
  expect(jobs[0].key).toBe('folder/a (2).txt')
  expect(jobs[0].state).toBe('accepted')
})
test('refresh once per batch after the last upload even if it fails', async () => {
  const q = new UploadQueue(() => {})
  let count = 0
  await q.add(
    ['a', 'b', 'c'].map((n) => new File([], n)),
    target,
    '',
    async (r) => {
      if (r.key === 'c') throw Error()
      q.afterBatch(target.id, () => {
        count++
      })
    }
  )
  await Promise.resolve()
  expect(count).toBe(1)
})

test('same name in two accounts retains its destination on conflict, retry and skip', async () => {
  let jobs
  const queue = new UploadQueue((next) => {
    jobs = next
  })
  const files = [new File(['x'], 'same.txt')]
  const sent = []
  const send = async ({ account, key, keepBoth, replace }) => {
    sent.push([account, key, keepBoth, replace])
    if (sent.length < 3)
      throw {
        isAxiosError: true,
        response: { status: 409, data: { canReplace: account === 'a' ? true : 'true' } },
      }
    if (sent.length === 3) throw Error('offline')
  }
  const first = { ...target }
  const a = queue.add(files, first, 'docs/', send)
  first.id = 'b'
  await queue.add(files, first, 'other/', send)
  await a
  expect(jobs.map((j) => j.canReplace)).toEqual([true, false])
  await queue.resume(jobs[1].controller, send, 'replace')
  queue.skip(jobs[1].controller)
  await queue.resume(jobs[0].controller, send, 'replace')
  await queue.resume(jobs[0].controller, send)
  expect(sent).toEqual([
    ['a', 'docs/same.txt', false, false],
    ['b', 'other/same.txt', false, false],
    ['a', 'docs/same.txt', false, true],
    ['a', 'docs/same.txt', false, false],
  ])
  expect(jobs.map((j) => j.state)).toEqual(['accepted', 'skipped'])
})

test('upload shows public messages and never echoes untrusted error details', async () => {
  const provider = 'Storage provider could not complete the operation'
  const b2 = 'Backblaze B2 did not confirm the upload. Refresh the folder before retrying.'
  const cases = [
    [502, { message: b2 }, b2 + ' (HTTP 502)'],
    [502, { message: b2 + ' token=secret' }, 'Upload failed (HTTP 502).'],
    [502, { message: provider }, provider + ' (HTTP 502)'],
    [502, '<html>secret</html>', 'Upload failed (HTTP 502).'],
    [502, { message: '<html>secret</html>' }, 'Upload failed (HTTP 502).'],
    [502, { message: provider + ' token=secret' }, 'Upload failed (HTTP 502).'],
    [503, { message: { token: 'secret' } }, 'Upload failed (HTTP 503).'],
    [403, { message: 'forbidden' }, 'Upload denied (HTTP 403).'],
    [413, undefined, 'Upload too large (HTTP 413).'],
  ]
  for (const [status, data, expected] of cases) {
    let job
    const queue = new UploadQueue(([next]) => {
      job = next
    })
    await queue.add([new File(['x'], 'photo.jpg')], target, '', async () => {
      throw { isAxiosError: true, response: { status, data }, message: 'secret' }
    })
    expect(job.reason).toBe(expected)
    expect(job.state).toBe(status === 413 ? 'oversize' : 'failed')
  }
})

test('unreadable response and timeout leave completion uncertain until manual retry', async () => {
  let job
  const queue = new UploadQueue(([next]) => {
    job = next
  })
  const codes = ['ERR_NETWORK', 'ECONNABORTED']
  const send = async () => {
    const code = codes.shift()
    if (code) throw { isAxiosError: true, code, message: 'secret' }
  }
  await queue.add([new File(['x'], 'photo.jpg')], target, 'folder/', send)
  expect(job.reason).toBe('No response available. Check the destination before retrying.')
  await queue.resume(job.controller, send)
  expect(job.reason).toBe('Upload timed out. Check the destination before retrying.')
  await queue.resume(job.controller, send)
  expect(job.reason).toBeUndefined()
  expect(job.state).toBe('accepted')
})
