import { CloudriveLogo } from '@cloudrive/shared/block'
import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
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
  const endpoint = env.API_URL.replace(/\/$/, '') + '/v1/public-links/'
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    fetch(endpoint + 'metadata', {
      headers: { Authorization: 'Share ' + token },
      signal: controller.signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    })
      .then(async (res) => (res.ok ? (await res.json()).data : null))
      .then((data) => {
        if (!controller.signal.aborted) setFile(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFile(null)
      })
    return () => controller.abort()
  }, [endpoint, valid, token])
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  async function save(name: string) {
    setSaving(true)
    setError(false)
    try {
      const res = await fetch(endpoint + 'download', {
        headers: { Authorization: 'Share ' + token },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      })
      if (!res.ok || !res.body) throw Error()
      const dir = await navigator.storage.getDirectory()
      const id = crypto.randomUUID()
      const handle = await dir.getFileHandle(id, { create: true })
      try {
        await res.body.pipeTo(await handle.createWritable())
        const link = document.createElement('a')
        link.download = name
        link.href = URL.createObjectURL(await handle.getFile())
        link.click()
        setTimeout(() => {
          URL.revokeObjectURL(link.href)
          void dir.removeEntry(id)
        }, 60000)
      } catch (e) {
        await dir.removeEntry(id)
        throw e
      }
    } catch {
      setError(true)
    } finally {
      setSaving(false)
    }
  }
  return (
    <main className="bg-finegrid grid min-h-screen place-items-center bg-[#f2f6fa] p-3 font-nunito sm:p-6 dark:bg-background">
      <section className="flex min-w-0 w-full max-w-md wrap-anywhere flex-col gap-4 rounded-[20px] bg-white p-5 ring-1 ring-border ring-inset sm:p-8 dark:bg-card">
        <div className="flex flex-col items-center gap-[10px] text-center">
          <CloudriveLogo size="lg" className="max-w-full flex-wrap justify-center" />
          <p className="text-[15px] leading-[22px] font-semibold text-muted-foreground">
            All your clouds. One drive.
          </p>
        </div>
        <h1 className="text-2xl font-black tracking-tight sm:text-[28px]">Shared file</h1>
        {file === undefined ? (
          <LoadingRows count={2} label="Loading shared file…" />
        ) : file === null ? (
          'This link is unavailable or has expired.'
        ) : (
          <>
            <p className="break-all font-medium">{file.name}</p>
            {file.size >= 0 && (
              <p className="text-sm text-muted-foreground">{file.size.toLocaleString()} bytes</p>
            )}
            <Button
              className="h-11 w-full rounded-full bg-[#0078D4] px-5 font-extrabold whitespace-normal text-white shadow-none hover:bg-[#0068ba] sm:h-[42px]"
              disabled={saving}
              onClick={() => save(file.name)}
            >
              {saving ? <BusyLabel>Downloading…</BusyLabel> : 'Download'}
            </Button>
            {error && <p role="alert">Download failed. Check the link and browser storage.</p>}
          </>
        )}
      </section>
    </main>
  )
}
