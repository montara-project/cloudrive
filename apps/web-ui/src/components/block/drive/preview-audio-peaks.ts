// Waveform limits and peak maths. Playback never waits on this: anything
// over the limits, or any failure, just leaves the wave area empty.
export const MAX_WAVE_BYTES = 50 * 1024 * 1024
export const MAX_WAVE_SECONDS = 10 * 60
export const WAVE_SAMPLE_RATE = 22050
export const PEAK_COLUMNS = 4096

export class WaveTooLargeError extends Error {
  constructor() {
    super('Waveform is not available for large files.')
  }
}

// Unknown (null/undefined/non-positive) sizes and durations never block.
export function waveAllowed(size?: number | null, duration?: number | null) {
  if (size != null && size > 0 && size > MAX_WAVE_BYTES) return false
  if (duration != null && duration > 0 && duration > MAX_WAVE_SECONDS) return false
  return true
}

export type Peak = { min: number; max: number }

// Min/max per column across every channel, one pass over the samples.
export function computePeaks(channels: ArrayLike<ArrayLike<number>>, columns: number): Peak[] {
  const length = channels[0]?.length ?? 0
  const count = Math.max(0, Math.floor(columns))
  if (!length || !count) return []
  const peaks: Peak[] = []
  for (let column = 0; column < count; column++) {
    const start = Math.floor((column * length) / count)
    const end = Math.min(length, Math.max(start + 1, Math.floor(((column + 1) * length) / count)))
    let min = Infinity
    let max = -Infinity
    for (let channel = 0; channel < channels.length; channel++) {
      const data = channels[channel]
      for (let i = start; i < end && i < data.length; i++) {
        const value = data[i]
        if (value < min) min = value
        if (value > max) max = value
      }
    }
    peaks.push({ min: min === Infinity ? 0 : min, max: max === -Infinity ? 0 : max })
  }
  return peaks
}

// Reads a stream to bytes, cancelling as soon as the limit is passed.
export async function collectLimited(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  limit = MAX_WAVE_BYTES
): Promise<ArrayBuffer> {
  const reader = stream.getReader()
  const stop = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', stop, { once: true })
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      total += value.byteLength
      if (total > limit) {
        stop()
        throw new WaveTooLargeError()
      }
      chunks.push(value)
    }
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes.buffer
}
