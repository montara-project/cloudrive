import { SectionCardPanel, SimpleAlertDialog, SimpleDialog } from '@cloudrive/shared/block'
import { axiosErrorMessage, toastAxiosError } from '@cloudrive/shared/lib'
import { Button, Input } from '@cloudrive/shared/ui'
import {
  IconCopy,
  IconEye,
  IconEyeOff,
  IconKey,
  IconPlus,
  IconShieldCheck,
} from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { GATEWAY_REGION, maskAccessKey, formatRelTime } from './s3-parts'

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
  const signer = active[0]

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
      title="Who signs the request"
      description="Access keys. Each one rotates a year after its last rotation."
      toolbar={
        <Button
          className="h-9 rounded-full px-4 text-[13px] font-bold"
          onClick={() => setCreating(true)}
        >
          <IconPlus className="size-4" aria-hidden="true" />
          Create key
        </Button>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        {signer && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-border bg-muted/40 px-3 py-2.5 font-geist-mono text-xs text-muted-foreground">
            <span>Authorization: AWS4-HMAC-SHA256 Credential=</span>
            <span className="rounded bg-[#fdecec] px-1 py-px font-bold text-[#c02626]">
              {maskAccessKey(signer.access_key_id)}
            </span>
            <span>/{new Date().toISOString().slice(0, 10).replace(/-/g, '')}/</span>
            <span className="rounded bg-[#e3f0fb] px-1 py-px font-bold text-[#0060ab]">
              {GATEWAY_REGION}
            </span>
            <span>/s3/aws4_request</span>
            <span className="ml-auto inline-flex items-center gap-1 font-sans text-[11px] font-semibold text-[#b45309]">
              <IconShieldCheck className="size-3" aria-hidden="true" />
              signed by {signer.label || 'a key'}
            </span>
          </p>
        )}

        {credentials.isPending ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading keys…</p>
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
            <p className="flex items-center gap-4 font-geist-mono text-[10px] tracking-wide text-muted-foreground">
              <span className="flex-1" />
              <span className="w-[470px] max-w-full text-center">Mar 2025</span>
              <span>Today</span>
              <span className="w-[150px]" aria-hidden="true" />
            </p>
            {active.map((cred) => (
              <div key={cred.id} className="border-t border-border pt-3.5">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold">
                      <IconKey className="size-3.5 text-[#b45309]" aria-hidden="true" />
                      {cred.label || 'Unnamed key'}
                      <span className="font-geist-mono text-[11px] font-normal text-muted-foreground">
                        {maskAccessKey(cred.access_key_id)}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                      Created {new Date(cred.created_at).toLocaleDateString()} · last used{' '}
                      {formatRelTime(cred.last_used_at)}
                    </p>
                  </div>
                  <span className="hidden w-[470px] max-w-full lg:block" aria-hidden="true" />
                  <span className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-full border-[#f0a90e] px-3 text-[12px] font-bold text-[#b45309] hover:text-[#b45309] opacity-60"
                      disabled
                      title="Rotation arrives with a rotate endpoint — create a new key, switch clients, then revoke this one"
                    >
                      Rotate
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-full border-[#f5c2c2] px-3 text-[12px] font-bold text-[#c02626] hover:text-[#c02626]"
                      onClick={() => setRevoking(cred)}
                    >
                      Revoke
                    </Button>
                  </span>
                </div>

                {created && created.id === cred.id && created.secret_key && (
                  <div className="mt-3 flex flex-wrap items-center gap-5 rounded-xl border border-[#fde4a8] bg-[#fffbeb] p-4 dark:border-amber-900/60 dark:bg-amber-950/30">
                    <div className="w-full max-w-[300px]">
                      <p className="font-geist-mono text-[10px] font-bold tracking-[0.8px] text-[#b45309]">
                        JUST CREATED
                      </p>
                      <p className="mt-1 text-[13px] font-bold">
                        {cred.label || 'New key'} gets its secret now
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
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
                        className="h-9 min-w-0 flex-1 font-geist-mono text-xs shadow-xs"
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

        <p className="text-[11.5px] leading-relaxed text-muted-foreground">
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
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreate()} disabled={create.isPending}>
              {create.isPending ? 'Creating…' : 'Create key'}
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
