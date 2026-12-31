import { expect, test } from 'bun:test'

import { indexingSummary } from '../src/components/layout/indexing-summary'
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

test('indexing progress uses workspace totals and the latest valid account update', () => {
  const updated_at = '2026-12-30T01:00:00Z'
  const accounts = [
    { status: 'indexing', updated_at },
    { status: 'queued' },
    { status: 'warning', updated_at: 'invalid' },
    { status: 'paused' },
    { status: 'failed', updated_at: '2026-12-29T12:00:00Z' },
    { status: 'indexed' },
  ]
  expect(indexingSummary({ accounts, indexed_accounts: 1, total_accounts: 6 })).toEqual({
    active: 2,
    paused: 1,
    failed: 1,
    warnings: 1,
    latest: Date.parse(updated_at),
    percent: 17,
  })
  expect(indexingSummary({ ...idle, total_accounts: 0 }).percent).toBeNull()
  expect(indexingSummary().latest).toBe(0)
})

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
