import { expect, test } from 'bun:test'

import { readCategoryStream } from '../src/lib/api/services/category-stream'

function read(text, update = () => {}) {
  const bytes = new TextEncoder().encode(text)
  return readCategoryStream(
    new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }),
    () => {},
    update
  )
}

test('progress survives UTF-8 and CRLF splits and skips keepalives', async () => {
  const snapshots = []
  expect(
    await read(
      ': alive\n\ndata: {"indexing":true,"indexing_accounts":[{"account_name":"é"}]}\r\n\r\ndata: {"indexing":false,"indexing_accounts":[]}\n\n',
      (s) => snapshots.push(s)
    )
  ).toBe('complete')
  expect(snapshots[0].indexing_accounts[0].account_name).toBe('é')
  expect(snapshots.length).toBe(2)
})
test('revocation, truncated EOF and invalid frames never imply completion', async () => {
  expect(await read('event: revoked\ndata: {}\n\n')).toBe('revoked')
  expect(await read('data: {"indexing":false}')).toBeUndefined()
  await expect(read('data: {}\n\n')).rejects.toThrow()
})
