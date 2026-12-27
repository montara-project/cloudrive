import { createFileRoute, useLocation } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { env } from '@/config/env'

export const Route = createFileRoute('/share')({ component: SharePage })

function SharePage() {
  const token = useLocation({ select: (location) => location.hash })
  return <Download key={token} token={token} />
}

function Download({ token }: { token: string }) {
  const valid = /^[a-f0-9]{64}$/.test(token)
  const [file, setFile] = useState<{ name: string; size: number } | null | undefined>(
    valid ? undefined : null
  )
  const endpoint = env.API_URL.replace(/\/$/, '') + '/v1/public-links/' + token
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    fetch(endpoint, {
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
      .then(async (res) => setFile(res.ok ? (await res.json()).data : null))
      .catch(() => {
        if (!controller.signal.aborted) setFile(null)
      })
    return () => controller.abort()
  }, [endpoint, valid])
  return (
    <main className="grid min-h-screen place-items-center bg-background p-6">
      <section className="flex w-full max-w-md flex-col gap-4 rounded-2xl border bg-card p-8 shadow-sm">
        <h1 className="text-xl font-semibold">Shared file</h1>
        {file === undefined ? (
          'Loading…'
        ) : file === null ? (
          'This link is unavailable or has expired.'
        ) : (
          <>
            <p className="break-all font-medium">{file.name}</p>
            {file.size >= 0 && (
              <p className="text-sm text-muted-foreground">{file.size.toLocaleString()} bytes</p>
            )}
            <a
              className="rounded-lg bg-primary px-4 py-2 text-center text-primary-foreground"
              href={endpoint + '/download'}
              referrerPolicy="no-referrer"
              rel="noreferrer"
            >
              Download
            </a>
          </>
        )}
      </section>
    </main>
  )
}
