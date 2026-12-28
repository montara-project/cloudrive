import type { SyncMonitor } from '@/lib/api/services/types/s3'

export function snapshot(value: SyncMonitor) {
  if (
    typeof value.can_manage !== 'boolean' ||
    typeof value.indexing !== 'boolean' ||
    !Array.isArray(value.accounts) ||
    !Array.isArray(value.indexing_accounts)
  )
    throw new Error('Invalid sync snapshot')
  return value
}

// The monitor keeps sending changes even after the last account finishes.
export async function readMonitor(
  body: ReadableStream<Uint8Array>,
  heartbeat: () => void,
  update: (data: SyncMonitor) => void
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return
      heartbeat()
      buffer += decoder.decode(value, { stream: true })
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop()!
      for (const frame of frames) {
        if (frame.startsWith(':')) continue
        if (frame.startsWith('event: revoked')) return 'revoked'
        if (!frame.startsWith('data:')) throw new Error('Invalid sync event')
        update(snapshot(JSON.parse(frame.slice(5))))
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
