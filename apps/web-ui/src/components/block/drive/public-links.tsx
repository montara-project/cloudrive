import { SimpleDialog } from '@cloudrive/shared/block'
import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { useAppForm } from '@cloudrive/shared/hooks'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useSelector } from '@tanstack/react-form'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { CopyLink, LinkLifetime, pillPrimary } from '@/components/block/common/link-parts'
import { env } from '@/config/env'
import { ClientFetchApi } from '@/lib/api/client-fetch'
import { PublicLinkSchema } from '@/lib/api/dtos/link-guards'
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
  const [url, setUrl] = useState('')
  const client = useQueryClient()
  const form = useAppForm({
    defaultValues: { days: 7, password: '', max_downloads: '' },
    validators: { onSubmit: PublicLinkSchema },
    onSubmit: async ({ value }) => {
      try {
        const res = await api.post<{ data: { token: string } }>(path(ws), {
          account_id: account,
          key: fileKey,
          file_id: fileId,
          days: value.days,
          password: value.password || undefined,
          max_downloads: value.max_downloads ? Number(value.max_downloads) : undefined,
        })
        setUrl(window.location.origin + '/share#' + res.data.data.token)
        void client.invalidateQueries({ queryKey: publicLinksKey(ws) })
      } catch {
        toast.error('Could not share this file. Refresh the folder and try again.')
      }
    },
  })
  const busy = useSelector(form.store, (state) => state.isSubmitting)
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
            <CopyLink label="Public link" url={url} />
          </>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              void form.handleSubmit()
            }}
          >
            <form.Field
              name="days"
              children={(field) => (
                <LinkLifetime
                  value={field.state.value}
                  change={field.handleChange}
                  disabled={busy}
                />
              )}
            />
            <form.AppField
              name="password"
              children={(field) => (
                <field.PasswordField
                  label="Password (optional)"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                />
              )}
            />
            <form.AppField
              name="max_downloads"
              children={(field) => (
                <field.TextField
                  label="Download limit (optional)"
                  inputMode="numeric"
                  placeholder="No limit"
                />
              )}
            />
            <div className="flex flex-wrap justify-end gap-2.5">
              <Button type="submit" className={pillPrimary} disabled={busy}>
                {busy ? <BusyLabel>Creating…</BusyLabel> : 'Create public link'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </SimpleDialog>
  )
}
