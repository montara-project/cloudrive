import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'

/**
 * Cloudflare Turnstile widget — explicit render so the SPA can reset it
 * after every submit (a cf-turnstile-response token is single-use).
 */

const SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__turnstileOnload'

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string
          action?: string
          theme?: 'auto' | 'light' | 'dark'
          callback?: (token: string) => void
          'expired-callback'?: () => void
          'error-callback'?: () => void
        }
      ) => string
      reset: (widgetId: string) => void
      remove: (widgetId: string) => void
    }
    __turnstileOnload?: () => void
  }
}

let scriptState: 'idle' | 'loading' | 'ready' = 'idle'
const waiters = new Set<() => void>()

function loadScript(): void {
  if (scriptState !== 'idle') return
  scriptState = 'loading'
  window.__turnstileOnload = () => {
    scriptState = 'ready'
    waiters.forEach((w) => w())
    waiters.clear()
  }
  const script = document.createElement('script')
  script.src = SCRIPT_SRC
  script.async = true
  script.defer = true
  // Adblockers, Brave Shields, Pi-hole or a dropped connection never fire
  // onload — release waiters and reset to 'idle' so a remount can retry.
  script.onerror = () => {
    scriptState = 'idle'
    waiters.forEach((w) => w())
    waiters.clear()
  }
  document.head.appendChild(script)
}

function whenReady(cb: () => void): void {
  if (scriptState === 'ready' && window.turnstile) return cb()
  waiters.add(cb)
  loadScript()
}

export interface TurnstileHandle {
  /** The widget's current token, or "" — empty is also what an unconfigured site key yields. */
  token: () => string
  /** Mint a fresh token after a completed submit; the last one is spent. */
  reset: () => void
}

interface TurnstileProps {
  /** Public site key; empty renders nothing and never blocks a form. */
  siteKey?: string
  /** Stable action label verified server-side, e.g. "sign_in", "magic_link". */
  action: string
  /** Fresh token on verify; "" after expiry or an error. */
  onToken?: (token: string) => void
  /** Fires when api.js could not be loaded (blocked/offline) so the form stops waiting. */
  onError?: () => void
  className?: string
}

const Turnstile = forwardRef<TurnstileHandle, TurnstileProps>(function Turnstile(
  { siteKey, action, onToken, onError, className },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetId = useRef<string | null>(null)
  const tokenRef = useRef('')
  const onTokenRef = useRef(onToken)
  const onErrorRef = useRef(onError)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    onTokenRef.current = onToken
    onErrorRef.current = onError
  }, [onToken, onError])

  useImperativeHandle(ref, () => ({
    token: () => tokenRef.current,
    reset: () => {
      tokenRef.current = ''
      onTokenRef.current?.('')
      if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current)
    },
  }))

  useEffect(() => {
    if (!siteKey) return
    let mounted = true
    whenReady(() => {
      if (!mounted || widgetId.current) return
      if (!window.turnstile) {
        onErrorRef.current?.()
        return
      }
      if (!containerRef.current) return
      widgetId.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        callback: (token) => {
          tokenRef.current = token
          onTokenRef.current?.(token)
        },
        'expired-callback': () => {
          tokenRef.current = ''
          onTokenRef.current?.('')
        },
        'error-callback': () => {
          tokenRef.current = ''
          onTokenRef.current?.('')
        },
      })
      setReady(true)
    })
    return () => {
      mounted = false
      if (widgetId.current && window.turnstile) {
        window.turnstile.remove(widgetId.current)
        widgetId.current = null
      }
    }
  }, [siteKey, action])

  if (!siteKey) return null
  return <div ref={containerRef} className={className} data-ready={ready || undefined} />
})

export { Turnstile }
