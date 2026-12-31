import { useAppForm } from '@cloudrive/shared/hooks'
import { cn, toastAxiosError } from '@cloudrive/shared/lib'
import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconArrowRight, IconFolder, IconFolders, IconPlus, IconTrash } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { CreateS3BucketSchema, s3BucketBody } from '@/lib/api/dtos/s3/schema'
import { parsePoolRef } from '@/lib/api/pool-ref'
import { queries } from '@/lib/api/queries'

import { ProviderLogo } from '../manager/manager-account'
import { TargetFolderField } from './bucket-folder-picker'
import { prefixProblem, rootScope, suggestBucketName, type BucketDestination } from './bucket-model'

export const primary =
  'h-[42px] rounded-full bg-[#0078d4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] max-md:h-11'
const control =
  'h-[46px] rounded-[10px] border-[#cddbed] pl-11 font-geist-mono text-sm shadow-none focus-visible:border-[#0078d4] focus-visible:ring-1 focus-visible:ring-[#0078d4] dark:border-border'
const label = 'mb-2 block text-sm font-extrabold'
const help = 'mt-2 text-[13.5px] leading-5 text-[#465f7c] dark:text-muted-foreground'
type Props = {
  wsId: string
  workspace: string
  destinations: BucketDestination[]
  rows: Models.S3Bucket[]
  operation: 'create' | Models.S3Bucket
  /** The mapped destination, or the account to enable. */
  account?: BucketDestination
  close: () => void
  created: (id: string) => void
}

export function BucketDialog({
  wsId,
  workspace,
  destinations,
  rows,
  operation,
  account,
  close,
  created,
}: Props) {
  const create = useMutation(queries.s3.buckets.create(wsId))
  const remove = useMutation(queries.s3.buckets.delete(wsId))
  const pending = create.isPending || remove.isPending
  const [conflict, setConflict] = useState<string>()
  const names = rows.map((row) => row.name)
  const deleting = operation !== 'create'
  const enabling = !deleting && account
  const form = useAppForm({
    defaultValues: {
      name: enabling ? suggestBucketName(enabling.label, names) : '',
      destination: enabling ? enabling.id : '',
      root_prefix: '',
    },
    onSubmit: async ({ value }) => {
      if (pending) return
      try {
        if (deleting) {
          await remove.mutateAsync(operation.id)
          toast.success('Bucket mapping deleted')
        } else {
          const target = destinations.find((a) => a.id === value.destination)
          if (
            !CreateS3BucketSchema.safeParse(value).success ||
            prefixProblem(value.root_prefix, target?.slug) ||
            value.name === conflict ||
            !target
          )
            return
          const scoped = rootScope(value.root_prefix)
          const res = await create.mutateAsync(s3BucketBody({ ...value, root_prefix: scoped }))
          created(res.data.id)
          toast.success(
            enabling
              ? `S3 enabled for ${enabling.label}${scoped ? ' /' + scoped : ''}`
              : 'Bucket created'
          )
        }
        close()
      } catch (error) {
        if (!deleting && isAxiosError(error) && error.response?.status === 409)
          setConflict(value.name)
        else toastAxiosError(error)
      }
    },
  })
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) close()
      }}
    >
      <DialogContent
        showCloseButton={!pending}
        className={cn(
          'max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl sm:rounded-[20px] dark:border-border dark:text-foreground',
          deleting ? 'max-w-[588px]' : 'max-w-[610px]'
        )}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void form.handleSubmit()
          }}
        >
          <form.Subscribe selector={(s) => s.values}>
            {(value) => {
              const selected = destinations.find((a) => a.id === value.destination)
              const validName = CreateS3BucketSchema.shape.name.safeParse(value.name).success
              const taken = conflict === value.name
              const prefix = rootScope(value.root_prefix)
              const prefixIssue = prefixProblem(value.root_prefix, selected?.slug)
              const invalid = taken || (!!value.name && !validName)
              return (
                <>
                  <div className="space-y-[18px] p-5 sm:p-7">
                    <div>
                      <DialogTitle className="mb-3 pr-8 text-2xl font-black tracking-tight">
                        {deleting
                          ? 'Delete S3 bucket?'
                          : enabling
                            ? `Enable S3 for ${enabling.label}`
                            : 'Create S3 bucket'}
                      </DialogTitle>
                      <DialogDescription className="text-[15px] leading-[23px] text-[#465f7c] dark:text-muted-foreground">
                        {deleting
                          ? `S3 clients will immediately lose access through this bucket. The files in ${account?.label || 'the mapped destination'} will stay in ${account?.providerName || 'their original storage location'}.`
                          : enabling
                            ? 'S3 clients reach the files in this account through a bucket. Choose its name and, if you like, a target folder.'
                            : `Choose which files S3 clients can access in ${workspace}.`}
                      </DialogDescription>
                    </div>
                    {deleting ? (
                      <div className="flex min-h-16 flex-wrap items-center gap-3 rounded-[10px] bg-[#f6f9fc] p-4 font-geist-mono text-sm dark:bg-muted">
                        <IconFolders size={18} />
                        <span className="mr-auto">{operation.name}</span>
                        <span className="whitespace-pre-wrap text-muted-foreground">
                          {rootScope(operation.root_prefix) || '(root)'}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label htmlFor="bucket-name" className={label}>
                            Bucket name <span className="text-red-600">*</span>
                          </label>
                          <div className="relative">
                            <IconFolders
                              size={18}
                              className={cn(
                                'absolute top-3.5 left-3.5 text-muted-foreground',
                                invalid && 'text-destructive'
                              )}
                            />
                            <Input
                              id="bucket-name"
                              required
                              disabled={pending}
                              autoCapitalize="none"
                              spellCheck={false}
                              aria-invalid={invalid}
                              aria-describedby="name-help"
                              value={value.name}
                              onChange={(e) => form.setFieldValue('name', e.target.value)}
                              placeholder="production-assets"
                              className={control}
                            />
                          </div>
                          <p
                            id="name-help"
                            aria-live="polite"
                            className={cn(help, invalid && 'text-destructive dark:text-red-300')}
                          >
                            {taken
                              ? `The bucket name “${value.name}” is already in use. Try a more specific name, such as “${suggestBucketName(value.name, [...names, value.name])}”.`
                              : 'Use 3–63 lowercase letters, numbers, dots or hyphens. Start and end with a letter or number. The name must be unique across the gateway.'}
                          </p>
                        </div>
                        {enabling ? (
                          <TargetFolderField
                            wsId={wsId}
                            account={enabling}
                            value={value.root_prefix}
                            editable={false}
                            disabled={pending}
                            onChange={(prefix) => form.setFieldValue('root_prefix', prefix)}
                          />
                        ) : (
                          <>
                            <div>
                              <label htmlFor="bucket-account" className={label}>
                                Destination <span className="text-red-600">*</span>
                              </label>
                              <Select
                                value={value.destination}
                                disabled={pending}
                                onValueChange={(id) => {
                                  form.setFieldValue('destination', id)
                                  form.setFieldValue('root_prefix', '')
                                }}
                              >
                                <SelectTrigger
                                  id="bucket-account"
                                  aria-required
                                  className="w-full min-w-0 rounded-[10px] border-[#cddbed] font-bold shadow-none h-[50px] [&>span]:min-w-0 dark:border-border"
                                >
                                  <SelectValue placeholder="Select an account or pool" />
                                </SelectTrigger>
                                <SelectContent>
                                  {destinations.map((a) => (
                                    <SelectItem key={a.id} value={a.id}>
                                      <span className="flex min-w-0 items-center gap-2.5">
                                        <ProviderLogo slug={a.slug ?? ''} />
                                        <span className="truncate">
                                          {a.label}
                                          {parsePoolRef(a.id) && ' · ' + a.providerName}
                                          {a.account_email && a.account_email !== a.label
                                            ? ' · ' + a.account_email
                                            : ''}
                                        </span>
                                      </span>
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                            {selected && !parsePoolRef(selected.id) ? (
                              <TargetFolderField
                                key={selected.id}
                                wsId={wsId}
                                account={selected}
                                value={value.root_prefix}
                                editable
                                disabled={pending}
                                onChange={(prefix) => form.setFieldValue('root_prefix', prefix)}
                              />
                            ) : (
                              <div>
                                <label htmlFor="bucket-prefix" className={label}>
                                  Root prefix{' '}
                                  <span className="font-semibold text-muted-foreground">
                                    (optional)
                                  </span>
                                </label>
                                <div className="relative">
                                  <IconFolder
                                    size={18}
                                    className="absolute top-3.5 left-3.5 text-muted-foreground"
                                  />
                                  <Input
                                    id="bucket-prefix"
                                    aria-describedby="prefix-help"
                                    aria-invalid={!!prefixIssue}
                                    spellCheck={false}
                                    disabled={pending}
                                    value={value.root_prefix}
                                    onChange={(e) =>
                                      form.setFieldValue('root_prefix', e.target.value)
                                    }
                                    placeholder="For example, Campaign assets/"
                                    className={control}
                                  />
                                </div>
                                <p
                                  id="prefix-help"
                                  aria-live="polite"
                                  className={cn(help, prefixIssue && 'text-destructive')}
                                >
                                  {prefixIssue ??
                                    'End the prefix with /. Leave it blank to expose the entire account or pool.'}
                                </p>
                              </div>
                            )}
                          </>
                        )}
                        {selected && (
                          <div
                            role="status"
                            className={cn(
                              'space-y-2 rounded-[10px] p-4 text-sm',
                              prefix
                                ? 'bg-[#eff6ff] dark:bg-sky-950'
                                : 'bg-[#fff7e8] text-[#854300] dark:bg-amber-950 dark:text-amber-200'
                            )}
                          >
                            <p className="font-extrabold whitespace-pre-wrap">
                              {prefix
                                ? `This bucket allows access to files under ${prefix} only.`
                                : `This bucket would expose all files in ${selected.label}.`}
                            </p>
                            <p>
                              Every access key of this workspace can read, overwrite and delete
                              them.
                              {selected.slug === 'google_drive' &&
                                ' Files deleted through S3 skip the Google Drive trash.'}
                            </p>
                            <p className="flex flex-wrap items-center gap-2 whitespace-pre-wrap">
                              <code className={cn('font-geist-mono', prefix && 'text-primary')}>
                                s3://{value.name || 'bucket-name'}/
                              </code>
                              <IconArrowRight size={16} />
                              {selected.label} / {prefix || '(root)'}
                            </p>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                  <footer className="flex flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] p-5 sm:px-7 dark:bg-muted">
                    <Button
                      type="button"
                      disabled={pending}
                      variant="outline"
                      className="h-[42px] rounded-full px-4 font-bold shadow-none"
                      onClick={close}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      className={cn(primary, deleting && 'bg-[#bf3043] hover:bg-[#a21a2f]')}
                      disabled={
                        pending ||
                        (!deleting && (!selected || !validName || taken || !!prefixIssue))
                      }
                    >
                      {pending ? (
                        <BusyLabel>{deleting ? 'Deleting…' : 'Creating…'}</BusyLabel>
                      ) : deleting ? (
                        <>
                          <IconTrash />
                          Delete bucket
                        </>
                      ) : (
                        <>
                          <IconPlus />
                          {enabling ? 'Enable S3' : 'Create bucket'}
                        </>
                      )}
                    </Button>
                  </footer>
                </>
              )
            }}
          </form.Subscribe>
        </form>
      </DialogContent>
    </Dialog>
  )
}
