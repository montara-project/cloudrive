import { SimpleDialog } from '@cloudrive/shared/block'
import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { env } from '@/config/env'
import { ClientFetchApi } from '@/lib/api/client-fetch'
import { publicLinksKey } from '@/lib/api/queries/public-links'

const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
const path = (ws: string) => `/v1/workspaces/${ws}/public-links`

export function ShareDialog({
  ws,
  account,
  fileKey,
  fileId,
  close,
}: {
  ws: string
  account: string
  fileKey: string
  fileId: string
  close: () => void
}) {
  const [days, setDays] = useState(7)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  async function create() {
    setBusy(true)
    try {
      const res = await api.post<{ data: { token: string } }>(path(ws), {
        account_id: account,
        key: fileKey,
        file_id: fileId,
        days,
      })
      setUrl(window.location.origin + '/share#' + res.data.data.token)
      void client.invalidateQueries({ queryKey: publicLinksKey(ws) })
    } catch {
      toast.error('Could not share this file. Refresh the folder and try again.')
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Select and copy the link manually.')
    }
  }
  return (
    <SimpleDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
      title="Share link"
      description="Anyone with this link can see the file name and download the latest version without signing in."
    >
      <div className="flex flex-col gap-4">
        <p className="break-all font-medium">{fileKey}</p>
        {url ? (
          <>
            <p>Copy this link now. You can revoke it in Settings → Sharing &amp; Links.</p>
            <Input
              aria-label="Public link"
              readOnly
              value={url}
              onFocus={(event) => event.target.select()}
            />
            <Button onClick={copy}>Copy link</Button>
          </>
        ) : (
          <>
            <fieldset disabled={busy} className="flex gap-4">
              <legend className="mb-2">Expires after</legend>
              {[1, 7, 30].map((n) => (
                <label key={n} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="share-days"
                    checked={days === n}
                    onChange={() => setDays(n)}
                  />
                  {n} {n === 1 ? 'day' : 'days'}
                </label>
              ))}
            </fieldset>
            <Button disabled={busy} onClick={create}>
              {busy ? <BusyLabel>Creating…</BusyLabel> : 'Create public link'}
            </Button>
          </>
        )}
      </div>
    </SimpleDialog>
  )
}
