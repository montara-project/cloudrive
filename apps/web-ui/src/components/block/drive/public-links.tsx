import { SimpleDialog } from '@cloudrive/shared/block'
import { AUTH_STORAGE_KEYS } from '@cloudrive/shared/constants'
import { LoadingRows, BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { env } from '@/config/env'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { ClientFetchApi } from '@/lib/api/client-fetch'
import { queries } from '@/lib/api/queries'

const api = new ClientFetchApi({ baseURL: env.API_URL, storageKey: AUTH_STORAGE_KEYS.AUTH_STORAGE })
  .default
const path = (ws: string) => `/v1/workspaces/${ws}/public-links`
const queryKey = (ws: string) => ['public-links', ws]
type Link = { id: string; file_name: string; created_at: string; expires_at: string }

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
      void client.invalidateQueries({ queryKey: queryKey(ws) })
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

export function PublicLinkList() {
  const { wsId, orgId } = useWorkspaceContext()
  const { data: session } = useSession()
  const members = useQuery(queries.organizations.members.list(orgId, { limit: 100 }))
  const role = members.data?.data.find((m) => m.user_id === session?.user.id)?.role
  const admin = role === 'admin' || role === 'owner'
  const client = useQueryClient()
  const links = useQuery({
    queryKey: queryKey(wsId),
    enabled: !!wsId && admin,
    refetchInterval: 60000,
    queryFn: async () => (await api.get<{ data: Link[] }>(path(wsId))).data.data,
  })
  const revoke = useMutation({
    mutationFn: ({ ws, id }: { ws: string; id: string }) => api.delete(path(ws) + '/' + id),
    onSuccess: (_, { ws }) => client.invalidateQueries({ queryKey: queryKey(ws) }),
    onError: () => toast.error('Could not revoke link.'),
  })
  if (!wsId || !admin) return null
  return (
    <section className="flex max-w-2xl flex-col gap-3 rounded-2xl border bg-card p-6 text-sm">
      <h2 className="font-semibold">Active public links</h2>
      <p className="text-muted-foreground">
        Create a link from a Google Drive file’s menu. Names below are from the time of sharing.
      </p>
      {links.isLoading ? (
        <LoadingRows count={2} label="Loading links…" />
      ) : links.isError ? (
        'Could not load links.'
      ) : !links.data?.length ? (
        'No active links in this workspace.'
      ) : (
        links.data.map((link) => (
          <div key={link.id} className="flex items-center justify-between gap-4 border-t pt-3">
            <div className="min-w-0">
              <p className="break-all font-medium">{link.file_name}</p>
              <p className="text-xs text-muted-foreground">
                Created {new Date(link.created_at).toLocaleString()} · Expires{' '}
                {new Date(link.expires_at).toLocaleString()}
              </p>
            </div>
            <Button
              variant="outline"
              disabled={revoke.isPending}
              onClick={() => {
                if (window.confirm('Revoke this public link?'))
                  revoke.mutate({ ws: wsId, id: link.id })
              }}
            >
              {revoke.isPending && revoke.variables.id === link.id ? (
                <BusyLabel>Revoking…</BusyLabel>
              ) : (
                'Revoke'
              )}
            </Button>
          </div>
        ))
      )}
    </section>
  )
}
