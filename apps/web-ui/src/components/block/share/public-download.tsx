import { useAppForm } from '@cloudrive/shared/hooks'
import { BusyLabel, Button, LoadingRows } from '@cloudrive/shared/ui'
import { useEffect, useState } from 'react'

import { env } from '@/config/env'
import { shareAuth, validToken } from '@/lib/api/services/public-access'

import { PublicShell, publicButton } from './public-shell'

type View =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'used' }
  | { kind: 'password'; wrong: boolean }
  | { kind: 'file'; name: string; size: number }

function read(
  action: 'metadata' | 'download',
  token: string,
  password: string,
  signal?: AbortSignal
) {
  return fetch(env.API_URL.replace(/\/$/, '') + '/v1/public-links/' + action, {
    headers: { Authorization: shareAuth(token, password) },
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  })
}

/** The view for a refused request, or undefined for a temporary failure. */
function refusal(status: number): View | undefined {
  if (status === 401 || status === 403) return { kind: 'password', wrong: status === 403 }
  if (status === 410) return { kind: 'used' }
  if (status === 404) return { kind: 'missing' }
}

export function PublicDownload({ token }: { token: string }) {
  const valid = validToken(token)
  const [view, setView] = useState<View>({ kind: valid ? 'loading' : 'missing' })
  const [password, setPassword] = useState('')
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = async (secret: string, signal?: AbortSignal) => {
    let next: View = { kind: 'missing' }
    try {
      const res = await read('metadata', token, secret, signal)
      next = res.ok
        ? { kind: 'file', ...(await res.json()).data }
        : (refusal(res.status) ?? { kind: 'missing' })
    } catch {
      // Shown as unavailable.
    }
    if (!signal?.aborted) setView(next)
  }
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    void load('', controller.signal)
    return () => controller.abort()
    // The page is keyed by token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function save(name: string) {
    setSaving(true)
    setError(false)
    try {
      const res = await read('download', token, password)
      const refused = refusal(res.status)
      if (refused) return setView(refused)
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
    <PublicShell title="Shared file">
      {view.kind === 'loading' ? (
        <LoadingRows count={2} label="Loading shared file…" />
      ) : view.kind === 'missing' ? (
        'This link is unavailable or has expired.'
      ) : view.kind === 'used' ? (
        'This link has reached its download limit. Ask the sender for a new link.'
      ) : view.kind === 'password' ? (
        <PasswordForm
          wrong={view.wrong}
          submit={async (secret) => {
            setPassword(secret)
            await load(secret)
          }}
        />
      ) : (
        <>
          <p className="break-all font-medium">{view.name}</p>
          {view.size >= 0 && (
            <p className="text-sm text-muted-foreground">{view.size.toLocaleString()} bytes</p>
          )}
          <Button className={publicButton} disabled={saving} onClick={() => save(view.name)}>
            {saving ? <BusyLabel>Downloading…</BusyLabel> : 'Download'}
          </Button>
          {error && <p role="alert">Download failed. Check the link and browser storage.</p>}
        </>
      )}
    </PublicShell>
  )
}

function PasswordForm({
  wrong,
  submit,
}: {
  wrong: boolean
  submit: (password: string) => Promise<void>
}) {
  const form = useAppForm({
    defaultValues: { password: '' },
    onSubmit: ({ value }) => (value.password ? submit(value.password) : undefined),
  })
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <p>This file is protected. Enter the password you received with the link.</p>
      <form.AppField
        name="password"
        children={(field) => <field.PasswordField label="Password" maxLength={128} autoFocus />}
      />
      {wrong && (
        <p role="alert" className="text-destructive">
          Wrong password. Try again.
        </p>
      )}
      <form.Subscribe
        selector={(state) => state.isSubmitting}
        children={(busy) => (
          <Button type="submit" className={publicButton} disabled={busy}>
            {busy ? <BusyLabel>Checking…</BusyLabel> : 'Continue'}
          </Button>
        )}
      />
    </form>
  )
}
