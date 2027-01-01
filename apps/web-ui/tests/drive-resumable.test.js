import { expect, test } from 'bun:test'

import { UploadQueue } from '../src/components/block/drive/upload-queue'
import { driveUpload } from '../src/lib/api/services/drive-upload'

const session = { id: 'one', state: 'active', offset: 0, min_chunk: 1 }
const request = { file: new File(['abcdef'], 'a'), key: 'a', uploadId: crypto.randomUUID() }

test('resumes after a lost response from the confirmed offset', async () => {
  const sent = []
  const api = {
    post: async (_, body) => {
      expect(body.idempotency_key).toBe(request.uploadId)
      return { data: session }
    },
    get: async () => ({ data: { ...session, offset: 3 } }),
    put: async (url, part, { headers }) => {
      sent.push([url, headers['Upload-Offset'], await part.text()])
      if (sent.length === 1) throw { isAxiosError: true, code: 'ERR_NETWORK' }
      return { data: { ...session, offset: 6, state: 'done' } }
    },
  }
  expect(await driveUpload(api, '/uploads', request)).toBe(true)
  expect(sent).toEqual([
    ['/uploads/one/chunk', '0', 'abcdef'],
    ['/uploads/one/chunk', '3', 'def'],
  ])
})

test('cancellation stops the provider session separately from the interrupted PUT', async () => {
  const controller = new AbortController()
  const deleted = []
  const api = {
    post: async () => ({ data: session }),
    put: async () => {
      controller.abort()
      throw new Error('cancel')
    },
    delete: async (url) => deleted.push(url),
  }
  await expect(
    driveUpload(api, '/uploads', { ...request, signal: controller.signal })
  ).rejects.toThrow('cancel')
  expect(deleted).toEqual(['/uploads/one'])
})

test('Direct Drive accepts large files and uses full multipart chunks', async () => {
  let job
  const queue = new UploadQueue(
    ([next]) => {
      job = next
    },
    undefined,
    true
  )
  const file = {
    name: 'big',
    size: 65 << 20,
    slice: (start, end) => ({ size: Math.min(end, file.size) - start }),
  }
  const sizes = []
  const api = {
    post: async () => ({ data: { ...session, min_chunk: 5 << 20 } }),
    put: async (_, part, { headers }) => {
      sizes.push(part.size)
      const offset = Number(headers['Upload-Offset']) + part.size
      return {
        data: {
          ...session,
          min_chunk: 5 << 20,
          offset,
          state: offset === file.size ? 'done' : 'active',
        },
      }
    },
  }
  await queue.add([file], { id: 'a' }, '', (input) => driveUpload(api, '/uploads', input))
  expect(job.state).toBe('accepted')
  expect(sizes).toEqual([...Array(8).fill(8 << 20), 1 << 20])
})

test('only unsupported accounts fall back to the original route', async () => {
  const reject = (status) => ({
    post: async () => {
      throw { isAxiosError: true, response: { status } }
    },
  })
  expect(await driveUpload(reject(501), '/uploads', request)).toBe(false)
  await expect(driveUpload(reject(403), '/uploads', request)).rejects.toMatchObject({
    response: { status: 403 },
  })
})
