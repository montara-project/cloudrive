import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, mock, test } from 'bun:test'

let response, request
mock.module('../src/config/env', () => ({ env: { API_URL: 'https://example.invalid' } }))
mock.module('../src/lib/api/client-fetch', () => ({
  ClientFetchApi: class {
    default = {
      get: (_url, config) => {
        request = config
        return response
      },
    }
  },
}))
const { previewFile, bindPreviewURL } = await import('../src/lib/api/services/drive-preview')
const { previewQuery } = await import('../src/lib/api/queries/drive-preview')

test('closing the viewer cancels the authenticated request', () => {
  response = new Promise(() => {})
  const observer = new QueryObserver(new QueryClient(), previewQuery('ws', 'a', 'doc', 'id', 32))
  const unsubscribe = observer.subscribe(() => {})
  expect(request.params.preview).toBe(true)
  unsubscribe()
  expect(request.signal.aborted).toBe(true)
})

test('rejects active types and over-limit exports before creating URLs', async () => {
  for (const [type, size] of [
    ['text/html', 1],
    ['image/svg+xml', 1],
    ['application/pdf', 32 * 1024 * 1024 + 1],
  ]) {
    response = { data: { type, size } }
    await expect(
      previewFile('ws', 'a', 'doc', new AbortController().signal, 'id', 32, false)
    ).rejects.toThrow()
  }
})

test('releases the temporary PDF URL on close', async () => {
  let src
  const close = bindPreviewURL(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), (url) => {
    src = url
  })
  expect(await (await fetch(src)).text()).toBe('%PDF-1.4')
  close()
  await expect(fetch(src)).rejects.toThrow()
})

test('hard reload can request control from an already active media worker', async () => {
  const listeners = {}
  let claims = 0
  const previous = globalThis.self
  try {
    globalThis.self = {
      addEventListener: (type, cb) => (listeners[type] = cb),
      clients: {
        claim: async () => {
          claims++
        },
      },
    }
    await import('../public/drive-media.js')
    listeners.message({
      source: { type: 'window' },
      data: 'claim-drive-media',
      waitUntil: () => {},
    })
    expect(claims).toBe(1)
  } finally {
    globalThis.self = previous
  }
})

test('notebook preview preserves the scoped read path and stable item ID', async () => {
  response = { data: new Blob(['{}'], { type: 'text/plain' }) }
  await previewFile(
    'ws',
    'a',
    'notes 1.ipynb',
    new AbortController().signal,
    'item',
    2,
    false,
    'root/shortcut'
  )
  expect(request.params).toEqual({
    key: 'notes 1.ipynb',
    id: 'item',
    read_path: 'root/shortcut',
    preview: true,
    thumbnail: false,
  })
})
