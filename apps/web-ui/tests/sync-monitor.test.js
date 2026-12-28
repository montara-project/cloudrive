import { expect, test } from 'bun:test'

import { readMonitor, snapshot } from '../src/components/layout/sync-stream'

const idle = { indexing: false, indexing_accounts: [], accounts: [], can_manage: true }
function stream(text) {
  return new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
}
const frame = (data) => 'data: ' + JSON.stringify(data) + '\r\n\r\n'

test('idle stays subscribed through role downgrade, UTF-8 splits and revocation', async () => {
  const values = []
  const paused = { ...idle, can_manage: false, accounts: [{ account_name: 'Å', status: 'paused' }] }
  const events =
    frame(idle) + ': heartbeat\n\n' + frame(paused) + 'event: revoked\ndata: {}\n\n' + frame(idle)
  expect(
    await readMonitor(
      stream(events),
      () => {},
      (data) => values.push(data)
    )
  ).toBe('revoked')
  expect(values).toEqual([idle, paused])
})
test('truncation cannot publish an incomplete snapshot or grant controls', async () => {
  const values = []
  expect(
    await readMonitor(
      stream(frame(idle).slice(0, -2)),
      () => {},
      (data) => values.push(data)
    )
  ).toBeUndefined()
  expect(values).toEqual([])
  expect(() => snapshot({ ...idle, can_manage: 'false' })).toThrow()
  expect(() => snapshot({ ...idle, accounts: null })).toThrow()
})
