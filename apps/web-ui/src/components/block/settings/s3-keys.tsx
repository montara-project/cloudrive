import { SectionCardPanel, SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { LoadingRows, BusyLabel, Button, Input } from '@cloudrive/shared/ui'
import { IconCopy, IconEye, IconEyeOff, IconKey, IconPlus } from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { maskAccessKey, formatRelTime } from './s3-parts'

/**
 * Signing keys card: real SigV4 credentials for the workspace. Create shows
 * the secret once (API contract); revoke is immediate. Rotation in the Pen
 * design has no API yet (create+revoke is the path today), so Rotate is
 * shown as Create-new-after-revoke guidance, not a fake rotate endpoint.
 */
export default function S3KeysCard({ wsId }: { wsId: string }) {
  const credentials = useQuery(queries.s3.credentials.list(wsId, { limit: 100 }))
  const create = useMutation(queries.s3.credentials.create(wsId))
  const revoke = useMutation(queries.s3.credentials.revoke(wsId))

  const [creating, setCreating] = useState(false)
  const [label, setLabel] = useState('')
  const [created, setCreated] = useState<Models.S3Credential | null>(null)
  const [revoking, setRevoking] = useState<Models.S3Credential | null>(null)
  const [revealed, setRevealed] = useState(false)

  const rows = credentials.data?.data ?? []
  const active = rows.filter((r) => r.status !== 'revoked')

  const copy = async (text: string, name: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${name} copied`)
    } catch {
      toast.error('Could not copy — select the text manually')
    }
  }

  const handleCreate = async () => {
    try {
      const cred = await create.mutateAsync(label.trim() ? { label: label.trim() } : {})
      setCreating(false)
      setLabel('')
      setCreated(cred.data)
      setRevealed(false)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const handleRevoke = async () => {
    if (!revoking) return
    try {
      await revoke.mutateAsync(revoking.id)
      toast.success('Key revoked')
      setRevoking(null)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  const maskedSecret = (secret: string) =>
    revealed ? secret : secret.replace(/./g, '•').slice(0, 36) + '…'

  return (
    <SectionCardPanel
      icon={IconKey}
      title="S3 access keys"
      description="To rotate a key, create a new one, update your clients, then revoke the old key."
      toolbar={
        <Button
          className="h-auto min-h-9 whitespace-normal rounded-full px-4 text-sm font-bold"
          onClick={() => setCreating(true)}
        >
          <IconPlus className="size-4" aria-hidden="true" />
          Create key
        </Button>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        {credentials.isPending ? (
          <LoadingRows label="Loading settings…" count={3} />
        ) : credentials.isError ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Couldn&apos;t load credentials. {axiosErrorMessage(credentials.error)}
          </p>
        ) : active.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No signing keys yet. Create one so your S3 clients can sign requests.
          </p>
        ) : (
          <>
            <p className="flex items-center gap-4 font-geist-mono text-xs tracking-wide text-muted-foreground">
              <span className="flex-1" />
              <span className="w-[470px] max-w-full text-center">Mar 2025</span>
              <span>Today</span>
              <span className="w-[150px]" aria-hidden="true" />
            </p>
            {active.map((cred) => (
              <div key={cred.id} className="border-t border-border pt-3.5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      <IconKey
                        className="size-3.5 text-amber-950 dark:text-amber-200"
                        aria-hidden="true"
                      />
                      {cred.label || 'Unnamed key'}
                      <span className="font-geist-mono text-xs font-normal text-muted-foreground">
                        {maskAccessKey(cred.access_key_id)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Created {new Date(cred.created_at).toLocaleDateString()} · last used{' '}
                      {formatRelTime(cred.last_used_at)}
                    </p>
                  </div>
                  <span className="hidden w-[470px] max-w-full lg:block" aria-hidden="true" />
                  <span className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-full border-[#f0a90e] px-3 text-xs font-bold text-amber-950 dark:text-amber-200 hover:text-amber-950 dark:hover:text-amber-200"
                      disabled
                      title="Rotation arrives with a rotate endpoint — create a new key, switch clients, then revoke this one"
                    >
                      Rotate
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-full border-[#f5c2c2] px-3 text-xs font-bold text-destructive hover:text-destructive"
                      onClick={() => setRevoking(cred)}
                    >
                      Revoke
                    </Button>
                  </span>
                </div>

                {created && created.id === cred.id && created.secret_key && (
                  <div className="mt-3 flex flex-wrap items-center gap-5 rounded-xl border border-[#fde4a8] bg-[#fffbeb] p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                    <div className="w-full max-w-[300px]">
                      <p className="font-geist-mono text-xs font-bold tracking-wide text-amber-950 dark:text-amber-200">
                        JUST CREATED
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {cred.label || 'New key'} gets its secret now
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        Shown once. Cloudrive stores only a hash — copy it before you leave this
                        page.
                      </p>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <span className="font-geist-mono text-xs font-bold">
                        {maskAccessKey(cred.access_key_id)}
                      </span>
                      <Input
                        readOnly
                        value={maskedSecret(created.secret_key)}
                        aria-label="Secret key (shown once)"
                        className="h-9 min-w-0 flex-1 font-geist-mono text-base md:text-sm shadow-xs"
                        onFocus={(e) => e.target.select()}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 rounded-full px-3 text-xs font-bold"
                        onClick={() => setRevealed((v) => !v)}
                      >
                        {revealed ? (
                          <IconEyeOff className="size-3.5" aria-hidden="true" />
                        ) : (
                          <IconEye className="size-3.5" aria-hidden="true" />
                        )}
                        {revealed ? 'Hide' : 'Hold to reveal'}
                      </Button>
                      <Button
                        size="sm"
                        className="h-9 rounded-full bg-[#0f172b] px-3.5 text-xs font-bold text-white hover:bg-[#0f172b]/90 dark:bg-zinc-200 dark:text-zinc-950"
                        onClick={() => void copy(created.secret_key!, 'Secret key')}
                      >
                        <IconCopy className="size-3.5" aria-hidden="true" />
                        Copy secret
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        <p className="text-xs leading-relaxed text-muted-foreground">
          Rotating today means creating a new key, pointing your clients at it, then revoking the
          old one — the old secret keeps signing until you revoke it.
        </p>
      </div>

      <SimpleDialog
        title="Create signing key"
        description="Generates an access key pair for the S3-compatible gateway. The secret is shown once."
        open={creating}
        onOpenChange={setCreating}
      >
        <div className="flex flex-col gap-3">
          <label htmlFor="s3-key-label" className="flex flex-col gap-1.5 text-sm font-medium">
            Label (optional)
            <Input
              id="s3-key-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. backup-2025"
              autoFocus
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreate()} disabled={create.isPending}>
              {create.isPending ? <BusyLabel>Creating…</BusyLabel> : 'Create key'}
            </Button>
          </div>
        </div>
      </SimpleDialog>

      <SimpleAlertDialog
        open={!!revoking}
        onOpenChange={(open) => !open && setRevoking(null)}
        title="Revoke signing key"
        description={`Revoke "${revoking?.label || revoking?.access_key_id}"? Clients signing with it lose gateway access immediately.`}
        confirmText="Revoke key"
        variant="destructive"
        onConfirm={() => void handleRevoke()}
      />
    </SectionCardPanel>
  )
}
