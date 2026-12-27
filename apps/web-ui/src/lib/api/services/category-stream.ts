import type { CategoryStatus } from './types/s3'

// The API emits one JSON data line per snapshot, with comments between changes.
export async function readCategoryStream(
  body: ReadableStream<Uint8Array>,
  heartbeat: () => void,
  update: (status: CategoryStatus) => void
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
        if (!frame.startsWith('data:')) throw new Error('Invalid status event')
        const status: CategoryStatus = JSON.parse(frame.slice(5))
        if (typeof status.indexing !== 'boolean' || !Array.isArray(status.indexing_accounts))
          throw new Error('Invalid status')
        update(status)
        if (!status.indexing) return 'complete'
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}
