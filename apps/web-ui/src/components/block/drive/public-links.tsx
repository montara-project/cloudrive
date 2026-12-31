import { SimpleDialog } from '@cloudrive/shared/block'
import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { env } from '@/config/env'
import { ClientFetchApi } from '@/lib/api/client-fetch'
import { publicLinksKey } from '@/lib/api/queries/public-links'

const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'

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
              className="h-11 border-border"
              aria-label="Public link"
              readOnly
              value={url}
              onFocus={(event) => event.target.select()}
            />
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button type="button" className={pillPrimary} onClick={copy}>
                Copy link
              </Button>
            </div>
          </>
        ) : (
          <>
            <fieldset disabled={busy}>
              <legend className="mb-2 font-bold">Expires after</legend>
              <div className="flex flex-wrap gap-2">
                {[1, 7, 30].map((n) => (
                  <label key={n} className="cursor-pointer">
                    <input
                      type="radio"
                      name="share-days"
                      className="peer sr-only"
                      checked={days === n}
                      onChange={() => setDays(n)}
                    />
                    <span className="flex min-h-11 items-center rounded-full border border-border px-5 font-bold shadow-none peer-checked:border-[#0078D4] peer-checked:bg-[#0078D4] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background dark:peer-checked:border-[#0078D4]">
                      {n} {n === 1 ? 'day' : 'days'}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button type="button" className={pillPrimary} disabled={busy} onClick={create}>
                {busy ? <BusyLabel>Creating…</BusyLabel> : 'Create public link'}
              </Button>
            </div>
          </>
        )}
      </div>
    </SimpleDialog>
  )
}
