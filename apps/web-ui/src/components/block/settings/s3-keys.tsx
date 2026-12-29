import { useAppForm } from '@cloudrive/shared/hooks'
import { axiosErrorMessage, cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  LoadingRows,
} from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconBan,
  IconCheck,
  IconEye,
  IconEyeOff,
  IconInfoCircle,
  IconKey,
  IconPlus,
} from '@tabler/icons-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { CopyButton } from './s3-anatomy'
import { maskAccessKey, formatRelTime } from './s3-parts'

const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] max-md:h-11'
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
type Scope = { wsId: string; workspace: string }
type Operation = 'create' | Models.S3Credential

export default function S3KeysCard({ wsId, workspace, canManage }: Scope & { canManage: boolean }) {
  const credentials = useQuery(queries.s3.credentials.all(wsId))
  const [operation, setOperation] = useState<Operation>()
  const active = credentials.data?.data.filter((r) => r.status !== 'revoked') ?? []
  const create = canManage && (
    <Button className={primary} onClick={() => setOperation('create')}>
      <IconPlus />
      Create key
    </Button>
  )
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-xl font-extrabold">
          S3 access keys
          {active.length > 0 && (
            <span className="rounded-lg bg-[#edf3fa] px-2 py-0.5 text-sm text-muted-foreground dark:bg-muted">
              {active.length}
            </span>
          )}
        </h2>
        {active.length > 0 && create}
      </div>
      {credentials.isPending ? (
        <LoadingRows label="Loading access keys…" count={3} />
      ) : credentials.isError ? (
        <p role="alert">
          Could not load access keys. {axiosErrorMessage(credentials.error)}{' '}
          <button type="button" className="underline" onClick={() => void credentials.refetch()}>
            Try again
          </button>
        </p>
      ) : !active.length ? (
        <div className="flex min-h-[266px] flex-col items-center justify-center rounded-[14px] border p-6 text-center">
          <span className="mb-3 grid size-[52px] place-items-center rounded-full bg-[#e9f4ff] text-[#0078d4] dark:bg-sky-950 dark:text-sky-300">
            <IconKey size={26} />
          </span>
          <h3 className="text-xl font-extrabold">No access keys yet</h3>
          <p className="mt-2 mb-5 text-muted-foreground">
            {canManage
              ? 'Create a key to sign requests from your S3 client. You’ll see the secret only once.'
              : 'Ask an organization owner or admin to create an access key.'}
          </p>
          {create}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-[14px] border">
            <table className="block w-full text-left @min-[780px]:table [&_td]:py-1 @min-[780px]:[&_td]:py-3 [&_th]:py-3">
              <thead className="bg-[#f6f9fc] text-sm text-muted-foreground @max-[780px]:sr-only dark:bg-muted">
                <tr>
                  <th className="w-[29%] pl-5">Key name</th>
                  <th className="w-[23%]">Access key ID</th>
                  <th>Created</th>
                  <th>Last used</th>
                  {canManage && <th className="pr-5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="block divide-y @min-[780px]:table-row-group">
                {active.map((key) => (
                  <tr
                    key={key.id}
                    className="grid grid-cols-[1fr_auto] items-center px-4 py-3 @min-[780px]:table-row"
                  >
                    <td className="font-extrabold @min-[780px]:max-w-[260px] @min-[780px]:pr-4 @min-[780px]:pl-5">
                      <KeyName item={key} />
                    </td>
                    <td className="col-start-1 font-geist-mono text-sm">
                      {maskAccessKey(key.access_key_id)}
                    </td>
                    <td className="col-span-2 text-muted-foreground">
                      <span className="@min-[780px]:hidden">Created · </span>
                      {date.format(new Date(key.created_at))}
                    </td>
                    <td className="col-span-2 text-muted-foreground">
                      <span className="@min-[780px]:hidden">Last used · </span>
                      {key.last_used_at ? formatRelTime(key.last_used_at) : 'Never'}
                    </td>
                    {canManage && (
                      <td className="col-start-2 row-span-2 row-start-1 text-right @min-[780px]:pr-3">
                        <Button
                          variant="ghost"
                          aria-label={`Revoke ${key.label || maskAccessKey(key.access_key_id)}`}
                          className="h-11 px-2 font-extrabold text-[#bf253b] hover:bg-rose-50 hover:text-[#a21a2f] dark:text-rose-300 dark:hover:bg-rose-950"
                          onClick={() => setOperation(key)}
                        >
                          <IconBan />
                          Revoke
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 flex gap-2 text-sm text-muted-foreground">
            <IconInfoCircle size={18} className="mt-0.5 shrink-0" />
            To rotate a key, create a new one and update your clients before revoking the old key.
            Revocation takes effect immediately.
          </p>
        </>
      )}
      {operation && canManage && (
        <KeyDialog
          workspace={workspace}
          wsId={wsId}
          operation={operation}
          close={() => setOperation(undefined)}
        />
      )}
    </section>
  )
}

function KeyName({ item }: { item: Models.S3Credential }) {
  return (
    <span className="flex items-center gap-2.5">
      <IconKey size={20} className="shrink-0 text-muted-foreground" />
      {item.label || 'Unnamed key'}
    </span>
  )
}

function KeyDialog({
  wsId,
  workspace,
  operation,
  close,
}: Scope & { operation: Operation; close: () => void }) {
  // Keep the one-time response only while this dialog observes the mutation.
  const create = useMutation({ ...queries.s3.credentials.create(wsId), gcTime: 0 })
  const revoke = useMutation(queries.s3.credentials.revoke(wsId))
  const created = create.data?.data
  const pending = create.isPending || revoke.isPending
  const form = useAppForm({
    defaultValues: { label: '' },
    onSubmit: async ({ value }) => {
      if (pending || created) return
      try {
        if (operation === 'create') {
          const label = value.label.trim()
          await create.mutateAsync(label ? { label } : {})
        } else {
          await revoke.mutateAsync(operation.id)
          toast.success('Key revoked')
          close()
        }
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  const revoking = operation !== 'create'
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close()
      }}
    >
      <DialogContent
        showCloseButton={!pending}
        onInteractOutside={(e) => {
          if (created || pending) e.preventDefault()
        }}
        className={cn(
          'max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl sm:rounded-[20px] dark:border-border dark:text-foreground',
          created ? 'max-w-[620px]' : 'max-w-[588px]'
        )}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <div className="space-y-5 p-5 sm:p-7">
            <div className="space-y-3">
              <DialogTitle className="pr-8 text-2xl font-black tracking-tight">
                {created
                  ? 'Save your S3 credentials'
                  : revoking
                    ? 'Revoke access key?'
                    : 'Create access key'}
              </DialogTitle>
              <DialogDescription className="text-[15px] text-[#465f7c] dark:text-muted-foreground">
                {created
                  ? `Access key created${created.label ? ' for ' + created.label : ''} in ${workspace}.`
                  : revoking
                    ? `Clients using this key will immediately lose access to ${workspace}. This can’t be undone.`
                    : `Choose a name that identifies the app using this key in ${workspace}.`}
              </DialogDescription>
            </div>
            {created ? (
              <Credentials item={created} />
            ) : revoking ? (
              <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 rounded-[10px] bg-[#f6f9fc] p-4 dark:bg-muted">
                <strong>
                  <KeyName item={operation} />
                </strong>
                <code className="font-geist-mono text-sm">
                  {maskAccessKey(operation.access_key_id)}
                </code>
              </div>
            ) : (
              <>
                <form.Field name="label">
                  {(field) => (
                    <div>
                      <label className="mb-2 block text-sm font-extrabold" htmlFor={field.name}>
                        Key name (optional)
                      </label>
                      <Input
                        id={field.name}
                        value={field.state.value}
                        onChange={(e) => field.handleChange(e.target.value)}
                        onBlur={field.handleBlur}
                        disabled={pending}
                        placeholder="Archive sync"
                        className="h-11 rounded-[10px] border-[#d5e1ef] shadow-none focus-visible:border-[#0078d4] focus-visible:ring-1 focus-visible:ring-[#0078d4] dark:border-border"
                      />
                    </div>
                  )}
                </form.Field>
                <p className="flex gap-3 rounded-[10px] bg-[#eff6ff] p-4 text-[#254d75] dark:bg-sky-950 dark:text-sky-200">
                  <IconInfoCircle size={18} className="mt-0.5 shrink-0" />
                  You’ll see the secret access key only once. Save it in a password manager before
                  you close the next window.
                </p>
              </>
            )}
          </div>
          <footer className="flex flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] p-5 sm:px-7 dark:bg-muted">
            {created ? (
              <Button type="button" className={primary} onClick={close}>
                <IconCheck />
                Done
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="h-[42px] rounded-full px-4 font-bold shadow-none"
                  disabled={pending}
                  onClick={close}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={pending}
                  className={cn(primary, revoking && 'bg-[#bf3043] hover:bg-[#a21a2f]')}
                >
                  {pending ? (
                    <BusyLabel>{revoking ? 'Revoking…' : 'Creating…'}</BusyLabel>
                  ) : revoking ? (
                    <>
                      <IconBan />
                      Revoke key
                    </>
                  ) : (
                    <>
                      <IconPlus />
                      Create key
                    </>
                  )}
                </Button>
              </>
            )}
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Credentials({ item }: { item: Models.S3Credential }) {
  const [shown, setShown] = useState(false)
  return (
    <>
      <p
        role="status"
        className="flex gap-3 rounded-[10px] bg-[#fff7e8] p-4 font-bold text-[#854300] dark:bg-amber-950 dark:text-amber-200"
      >
        <IconAlertTriangle size={18} className="mt-0.5 shrink-0" />
        {item.secret_key
          ? 'Save the secret access key now. Once you close this window, you can’t view it again.'
          : 'Secret unavailable. Revoke this key and create another.'}
      </p>
      {(['ID', 'secret'] as const).map((label) => {
        const secret = label === 'secret'
        const value = secret ? item.secret_key : item.access_key_id
        if (!value) return null
        const name = secret ? 'Secret access key' : 'Access key ID'
        return (
          <div key={label}>
            <label htmlFor={'s3-' + label} className="mb-2 block text-sm font-extrabold">
              {name}
            </label>
            <div className="flex flex-wrap items-center justify-end gap-1 rounded-[10px] border p-2 pl-3 focus-within:ring-1 focus-within:ring-ring">
              <input
                readOnly
                id={'s3-' + label}
                value={secret && !shown ? '•'.repeat(32) : value}
                onFocus={(e) => e.target.select()}
                className="min-w-0 flex-1 basis-40 max-sm:basis-full max-sm:py-1 font-geist-mono text-sm outline-none"
              />
              {secret && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={shown ? 'Hide secret' : 'Show secret'}
                  onClick={() => setShown(!shown)}
                >
                  {shown ? <IconEyeOff /> : <IconEye />}
                </Button>
              )}
              <CopyButton text={value} label={label} />
            </div>
          </div>
        )
      })}
    </>
  )
}
