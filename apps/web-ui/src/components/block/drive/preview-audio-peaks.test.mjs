import { describe, expect, test } from 'bun:test'

import {
  collectLimited,
  computePeaks,
  MAX_WAVE_BYTES,
  MAX_WAVE_SECONDS,
  waveAllowed,
  WaveTooLargeError,
} from './preview-audio-peaks'

describe('computePeaks', () => {
  test('reduces each column to its min and max', () => {
    expect(computePeaks([[-1, 0.5, -0.25, 1]], 2)).toEqual([
      { min: -1, max: 0.5 },
      { min: -0.25, max: 1 },
    ])
  })

  test('spans all channels and silence stays at zero', () => {
    expect(
      computePeaks(
        [
          [0, 0],
          [0.75, -0.75],
        ],
        1
      )
    ).toEqual([{ min: -0.75, max: 0.75 }])
    expect(computePeaks([[0, 0, 0]], 3)).toEqual([
      { min: 0, max: 0 },
      { min: 0, max: 0 },
      { min: 0, max: 0 },
    ])
  })

  test('handles empty input and more columns than samples', () => {
    expect(computePeaks([], 4)).toEqual([])
    expect(computePeaks([[0.5]], 0)).toEqual([])
    expect(computePeaks([[0.5]], 3)).toHaveLength(3)
  })
})

describe('waveAllowed', () => {
  test('allows files at the limits and rejects files past them', () => {
    expect(waveAllowed(MAX_WAVE_BYTES, MAX_WAVE_SECONDS)).toBe(true)
    expect(waveAllowed(MAX_WAVE_BYTES + 1, 60)).toBe(false)
    expect(waveAllowed(1024, MAX_WAVE_SECONDS + 1)).toBe(false)
  })

  test('unknown size or duration never blocks', () => {
    expect(waveAllowed(undefined, undefined)).toBe(true)
    expect(waveAllowed(null, 0)).toBe(true)
    expect(waveAllowed(0, -1)).toBe(true)
  })
})

describe('collectLimited', () => {
  const streamOf = (...chunks) =>
    new ReadableStream({
      start(controller) {
        for (const size of chunks) controller.enqueue(new Uint8Array(size))
        controller.close()
      },
    })

  test('collects bytes under the limit', async () => {
    const bytes = await collectLimited(streamOf(2, 3), new AbortController().signal, 5)
    expect(bytes.byteLength).toBe(5)
  })

  test('stops and throws once the response passes the limit', async () => {
    let cancelled = false
    const endless = new ReadableStream({
      pull: (controller) => controller.enqueue(new Uint8Array(4)),
      cancel: () => void (cancelled = true),
    })
    const promise = collectLimited(endless, new AbortController().signal, 5)
    await expect(promise).rejects.toBeInstanceOf(WaveTooLargeError)
    expect(cancelled).toBe(true)
  })
})
