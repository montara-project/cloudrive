import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, mock, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let response, request, requestURL
mock.module('../src/config/env', () => ({ env: { API_URL: 'https://example.invalid' } }))
mock.module('../src/lib/api/client-fetch', () => ({
  ClientFetchApi: class {
    default = {
      get: (url, config) => {
        requestURL = url
        request = config
        return response
      },
      getUri: ({ url }) => 'https://example.invalid' + url,
    }
  },
}))
const { previewFile, bindPreviewURL, mediaURL } =
  await import('../src/lib/api/services/drive-preview')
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

test('signed media URLs keep the scope and point at the API origin', async () => {
  response = { data: { data: { url: '/v1/media?key=a%20b&media_token=t', expires_in: 900 } } }
  const { signal } = new AbortController()
  expect(await mediaURL('ws', 'a', 'a b.mp4', 'item', signal, 'root/shortcut')).toEqual({
    url: 'https://example.invalid/v1/media?key=a%20b&media_token=t',
    expires_in: 900,
  })
  expect(request.params).toEqual({ key: 'a b.mp4', id: 'item', read_path: 'root/shortcut' })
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

test('Virtual Drives files preview through the pool routes', async () => {
  const { virtualPreviewServices } = await import('../src/lib/api/services/virtual-preview')
  const { signal } = new AbortController()
  response = { data: new Blob(['hi'], { type: 'text/plain;charset=utf-8' }) }
  expect(
    (await virtualPreviewServices.previewFile('ws', 'p', 'docs/a b.txt', 2, signal)).size
  ).toBe(2)
  expect(requestURL).toBe('/v1/workspaces/ws/virtual-pools/p/download')
  expect(request.params).toEqual({ key: 'docs/a b.txt', preview: true })
  await virtualPreviewServices.mediaStream('ws', 'p', 'a.mp3', signal)
  expect(request.params).toEqual({ key: 'a.mp3', preview: true, stream: true })
  response = { data: { data: { url: '/v1/media?media_token=t', expires_in: 900 } } }
  const signed = await virtualPreviewServices.mediaURL('ws', 'p', 'a.mp4', signal)
  expect(requestURL).toBe('/v1/workspaces/ws/virtual-pools/p/media-url')
  expect(signed.url).toBe('https://example.invalid/v1/media?media_token=t')
})

test('a Virtual Drives file row opens the preview and a folder row opens the folder', async () => {
  const { Row } = await import('../src/components/block/virtual-pools/files')
  const row = (type) =>
    renderToStaticMarkup(
      createElement(Row, {
        entry: { type, key: 'a.mp4', name: 'a.mp4', size: 1, content_type: '' },
      })
    )
  expect(row('file')).toContain('aria-label="Preview a.mp4"')
  expect(row('folder')).toContain('aria-label="Open folder a.mp4"')
})
