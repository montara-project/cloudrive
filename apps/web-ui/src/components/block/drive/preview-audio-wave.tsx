import { IconLoader2 } from '@tabler/icons-react'
import { useEffect, useRef } from 'react'

import type { Peak } from './preview-audio-peaks'

import { formatClock } from './preview-format'

// `seconds` is the decoded length; some files report a different duration.
export type Wave = { peaks: Peak[]; seconds: number }
export type WaveStatus = 'loading' | 'ready' | 'unavailable' | 'large'

const RULER_HEIGHT = 20
const DB_GUTTER = 44
const LABEL_SPACE = 56
const DB_MARKS = [0, -1, -2, -3, -4, -6, -9, -12, -18]
const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const gutterFor = (width: number) => (width >= 440 ? DB_GUTTER : 0)

function niceStep(raw: number) {
  for (const step of [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800])
    if (raw <= step) return step
  return Math.ceil(raw / 3600) * 3600
}

function rulerLabel(seconds: number, step: number) {
  const tenths = Math.round(seconds * 10)
  const clock = formatClock(Math.floor(tenths / 10))
  return step < 1 ? `${clock}.${tenths % 10}` : clock
}

// Mirrored peaks, time ruler and dB scale on canvas. A pointer shortcut
// only: the seek slider stays the keyboard and screen reader control.
export default function PreviewAudioWave({
  wave,
  duration,
  playing,
  time,
  status,
  getTime,
  onScrubStart,
  onScrubMove,
  onScrubEnd,
  onScrubCancel,
}: {
  wave: Wave | null
  duration: number
  playing: boolean
  time: number
  status: WaveStatus
  getTime: () => number
  onScrubStart: () => void
  onScrubMove: (seconds: number) => void
  onScrubEnd: (seconds: number) => void
  onScrubCancel: () => void
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const scrubbing = useRef(false)
  const drawRef = useRef<(() => void) | null>(null)
  const data = useRef({ wave, duration, getTime })
  useEffect(() => {
    data.current = { wave, duration, getTime }
  })

  useEffect(() => {
    const box = boxRef.current
    const canvas = canvasRef.current
    if (!box || !canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let width = 0
    let height = 0
    let ratio = 1

    const draw = () => {
      if (!width || !height) return
      const { wave: current, duration: length, getTime: now } = data.current
      const style = getComputedStyle(canvas)
      const color = (name: string, fallback: string) =>
        style.getPropertyValue(name).trim() || fallback
      const foreground = color('--foreground', '#888')
      const border = color('--border', '#888')
      const muted = color('--muted-foreground', '#888')
      const gutter = gutterFor(width)
      const waveWidth = width - gutter
      const waveHeight = height - RULER_HEIGHT
      const midY = waveHeight / 2
      ctx.clearRect(0, 0, width, height)
      ctx.lineWidth = 1
      const line = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        stroke: string,
        alpha: number
      ) => {
        ctx.globalAlpha = alpha
        ctx.strokeStyle = stroke
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(x1, y1)
        ctx.stroke()
      }
      // Light grid: faint minor columns, stronger divisions, soft rows.
      if (length > 0 && waveWidth > 0) {
        const step = niceStep((length * LABEL_SPACE) / waveWidth)
        for (let tick = 0; (tick * step) / 5 <= length; tick++) {
          const x = Math.round(((tick * step) / 5 / length) * waveWidth) + 0.5
          line(x, 0, x, waveHeight, border, tick % 5 === 0 ? 0.85 : 0.4)
        }
        ctx.font = '9px system-ui, sans-serif'
        ctx.fillStyle = muted
        ctx.globalAlpha = 1
        for (let tick = 0; tick * step <= length; tick++) {
          const text = rulerLabel(tick * step, step)
          const x = ((tick * step) / length) * waveWidth + 6
          if (x + ctx.measureText(text).width <= waveWidth) ctx.fillText(text, x, waveHeight + 14)
        }
      } else {
        for (let x = 0.5; x < waveWidth; x += waveWidth / 12) line(x, 0, x, waveHeight, border, 0.4)
      }
      // dB rows and labels, skipping any that would touch the one before.
      ctx.font = '9px system-ui, sans-serif'
      ctx.fillStyle = muted
      let last = Infinity
      for (const db of DB_MARKS) {
        const offset = 10 ** (db / 20) * midY
        if (last - offset < 11 || offset < 11) continue
        last = offset
        for (const y of [midY - offset, midY + offset]) {
          line(0, y, waveWidth, y, border, 0.4)
          ctx.globalAlpha = 1
          const text = db ? String(db) : '0dB'
          if (gutter)
            ctx.fillText(text, waveWidth + 5, Math.min(Math.max(y + 3, 9), waveHeight - 2))
        }
      }
      if (gutter) ctx.fillText('-∞', waveWidth + 5, midY + 3)
      // Centre line, then the mirrored wave over it.
      line(0, midY, waveWidth, midY, muted, 0.9)
      if (current && waveWidth > 0) {
        // Half strength, so the playhead stands out on top of the wave.
        ctx.globalAlpha = 0.5
        ctx.fillStyle = foreground
        const { peaks, seconds } = current
        const columns = Math.floor(waveWidth * ratio)
        const perColumn = ((length || seconds) / seconds) * (peaks.length / columns)
        for (let column = 0; column < columns; column++) {
          const from = Math.floor(column * perColumn)
          if (from >= peaks.length) break
          const to = Math.max(from + 1, Math.ceil((column + 1) * perColumn))
          let amp = 0
          for (let i = from; i < to && i < peaks.length; i++)
            amp = Math.max(amp, -peaks[i].min, peaks[i].max)
          const amplitude = Math.min(1, amp) * midY
          ctx.fillRect(column / ratio, midY - amplitude, 1 / ratio, amplitude * 2)
        }
      }
      // Time ruler edge above the labels.
      line(0, waveHeight + 0.5, waveWidth, waveHeight + 0.5, border, 0.9)
      if (length > 0) {
        ctx.globalAlpha = 1
        ctx.fillStyle = foreground
        ctx.fillRect(clamp01(now() / length) * (waveWidth - 2), 0, 2, waveHeight)
      }
    }
    drawRef.current = draw

    const observer = new ResizeObserver(([entry]) => {
      const { width: nextWidth, height: nextHeight } = entry.contentRect
      ratio = window.devicePixelRatio || 1
      width = nextWidth
      height = nextHeight
      canvas.width = Math.round(nextWidth * ratio)
      canvas.height = Math.round(nextHeight * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      draw()
    })
    observer.observe(box)
    // Accent and theme changes land as class/style on the root element.
    const rootObserver = new MutationObserver(draw)
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style'],
    })
    return () => {
      observer.disconnect()
      rootObserver.disconnect()
      if (drawRef.current === draw) drawRef.current = null
    }
  }, [])

  useEffect(() => drawRef.current?.(), [wave, duration, status, time])
  // Smooth playhead while playing; stepped updates under reduced motion.
  useEffect(() => {
    if (!playing) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (document.documentElement.classList.contains('reduce-motion')) return
    let frame = 0
    const loop = () => {
      drawRef.current?.()
      frame = requestAnimationFrame(loop)
    }
    frame = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const timeAt = (clientX: number) => {
    const canvas = canvasRef.current
    if (!canvas) return 0
    const rect = canvas.getBoundingClientRect()
    const waveWidth = Math.max(1, rect.width - gutterFor(rect.width))
    return clamp01((clientX - rect.left) / waveWidth) * data.current.duration
  }
  const endScrub = (clientX: number) => {
    if (!scrubbing.current) return
    scrubbing.current = false
    onScrubEnd(timeAt(clientX))
  }
  const cancelScrub = () => {
    if (!scrubbing.current) return
    scrubbing.current = false
    onScrubCancel()
  }

  return (
    <div ref={boxRef} className="bg-card relative min-h-20 min-w-0 flex-1 touch-none select-none">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full cursor-pointer"
        onPointerDown={(event) => {
          // Left button on the wave itself, not the dB scale beside it.
          const { width } = event.currentTarget.getBoundingClientRect()
          const onWave = event.nativeEvent.offsetX <= width - gutterFor(width)
          if (event.button || !onWave || !data.current.duration) return
          event.currentTarget.setPointerCapture(event.pointerId)
          scrubbing.current = true
          onScrubStart()
          onScrubMove(timeAt(event.clientX))
        }}
        onPointerMove={(event) => {
          if (scrubbing.current) onScrubMove(timeAt(event.clientX))
        }}
        onPointerUp={(event) => endScrub(event.clientX)}
        onLostPointerCapture={cancelScrub}
      />
      {status === 'loading' ? (
        <p className="text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center gap-2 pb-14 text-xs">
          <IconLoader2 aria-hidden className="size-4 motion-safe:animate-spin" />
          Loading waveform…
        </p>
      ) : status !== 'ready' ? (
        <p className="text-muted-foreground pointer-events-none absolute inset-0 flex items-center justify-center px-4 pb-14 text-center text-xs">
          {status === 'large'
            ? 'Waveform is not available for large files.'
            : 'Waveform unavailable.'}
        </p>
      ) : null}
    </div>
  )
}
