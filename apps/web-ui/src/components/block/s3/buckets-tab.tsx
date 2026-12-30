import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import {
  IconArrowRight,
  IconCopy,
  IconFolders,
  IconInfoCircle,
  IconKey,
  IconPlug,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import setup from '@/assets/storage-setup.webp'
import { providerTitle } from '@/components/layout/account-name'
import { rowPoolRef } from '@/lib/api/pool-ref'
import { queries } from '@/lib/api/queries'

import TableLimitNote from '../common/table-limit-note'
import { ProviderLogo } from '../manager/manager-account'
import { ExampleRequest } from '../settings/s3-anatomy'
import { ConnectionDialog } from '../storage/connection-dialog'
import { usePoolDestinations } from '../virtual-pools/use-pool-destinations'
import AccountAccess from './account-access'
import { BucketDialog, primary } from './bucket-dialog'
import { rootScope, type Accounts, type BucketDestination } from './bucket-model'

type Props = {
  wsId: string
  workspace: string
  rows: Models.S3Bucket[]
  total: number
  accounts: Accounts
  canManage: boolean
  credentials: () => void
}
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const iconButton = 'size-9 text-muted-foreground hover:text-primary max-md:size-11'

export default function BucketsTab({
  wsId,
  workspace,
  rows,
  total,
  accounts,
  canManage,
  credentials,
}: Props) {
  const [selected, setSelected] = useState<string>()
  const [operation, setOperation] = useState<'create' | Models.S3Bucket>()
  const [enabling, setEnabling] = useState<BucketDestination>()
  const bucket = rows.find((b) => b.id === selected) ?? rows[0]
  const { pools, loading } = usePoolDestinations(wsId, canManage || rows.some(rowPoolRef))
  const poolOptions = pools.map(({ id, name, slug, provider }) => ({
    id,
    label: name,
    slug,
    providerName: provider,
  }))
  const destinationFor = (item: Models.S3Bucket): BucketDestination | undefined => {
    const id = rowPoolRef(item)
    if (!id) return accounts.links.find((a) => a.id === item.storage_account_id)
    const slug = item.virtual_pool_id ? 'virtual_pool' : 'shared_pool'
    return (
      poolOptions.find((pool) => pool.id === id) ?? {
        id,
        slug,
        label: providerTitle(slug)!,
        providerName: undefined,
      }
    )
  }
  const active = [...accounts.links.filter((a) => a.status === 'active'), ...poolOptions]
  const action =
    canManage &&
    !accounts.failed &&
    (active.length || loading ? (
      <Button
        className={primary}
        disabled={loading && !active.length}
        onClick={() => setOperation('create')}
      >
        <IconPlus />
        New bucket
      </Button>
    ) : (
      <ConnectionDialog wsId={wsId}>
        <Button className={primary}>
          <IconPlug />
          Connect storage account
        </Button>
      </ConnectionDialog>
    ))
  return (
    <div className="space-y-6">
      {accounts.failed && <p role="alert">Storage accounts unavailable. Reload to try again.</p>}
      {!accounts.failed && accounts.links.length > 0 && (
        <AccountAccess
          accounts={accounts.links}
          rows={rows}
          canManage={canManage}
          disable={setOperation}
          enable={(account) => {
            setEnabling(account)
            setOperation('create')
          }}
        />
      )}
      {!bucket ? (
        <section className="relative flex min-h-[228px] items-center overflow-hidden rounded-[16px] bg-[#eff6ff] p-6 @3xl:px-8 dark:bg-primary/10">
          <img
            alt=""
            src={setup}
            className="absolute right-0 hidden h-full max-w-[46%] object-cover object-right @4xl:block dark:opacity-75 dark:mask-l-from-60%"
          />
          <div className="relative max-w-[490px] @4xl:w-[48%]">
            <h2 className="text-[26px] leading-9 font-black tracking-tight">
              {accounts.links.length ? 'Share one folder or a pool' : 'Set up your first S3 bucket'}
            </h2>
            <p className="mt-2 mb-5 text-base leading-6 text-muted-foreground">
              {!canManage
                ? 'Ask an organization owner or admin to set up a bucket.'
                : active.length || loading
                  ? 'Create a bucket for a single folder or a storage pool, instead of a whole account.'
                  : `Connect a storage account to ${workspace}, then choose a folder to make available through S3.`}{' '}
              Your files stay where they are.
            </p>
            {action}
          </div>
        </section>
      ) : (
        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-extrabold">
              Bucket mappings
              <span className="rounded-lg bg-[#edf3fa] px-2 py-0.5 text-sm text-muted-foreground dark:bg-muted">
                {total}
              </span>
            </h2>
            {action}
          </div>
          <div className="overflow-hidden rounded-[14px] border">
            <table className="block w-full text-left @min-[880px]:table">
              <thead className="bg-[#f6f9fc] text-sm text-muted-foreground @max-[880px]:sr-only dark:bg-muted [&_th]:py-3">
                <tr>
                  <th className="w-[26%] pl-5">Bucket name</th>
                  <th className="w-[23%]">Destination</th>
                  <th className="w-[22%]">Root prefix</th>
                  <th>Created</th>
                  <th className="pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="block divide-y @min-[880px]:table-row-group">
                {rows.map((item) => {
                  const account = destinationFor(item)
                  const current = bucket.id === item.id
                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-y-2 px-4 py-3 hover:bg-muted/50 @min-[880px]:table-row',
                        current && 'bg-[#eff6ff] dark:bg-sky-950/50'
                      )}
                    >
                      <td className="pr-3 @min-[880px]:h-16 @min-[880px]:pl-5">
                        <button
                          type="button"
                          aria-pressed={current}
                          onClick={() => setSelected(item.id)}
                          className="flex min-h-11 cursor-pointer items-center gap-2 text-left font-geist-mono font-semibold hover:underline aria-pressed:text-primary"
                        >
                          <IconFolders size={18} className="shrink-0" />
                          {item.name}
                        </button>
                      </td>
                      <td className="col-span-full pr-2">
                        <div className="flex items-center gap-2.5">
                          <ProviderLogo slug={account?.slug ?? ''} />
                          <div className="min-w-0">
                            <p className="font-bold">
                              {account?.label || 'Destination unavailable'}
                            </p>
                            <p className="text-[13px] text-muted-foreground">
                              {account?.providerName}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="col-span-full pr-3 text-sm">
                        <span className="text-muted-foreground @min-[880px]:hidden">
                          Root prefix ·{' '}
                        </span>
                        <code className="font-geist-mono whitespace-pre-wrap">
                          {rootScope(item.root_prefix) || '(root)'}
                        </code>
                      </td>
                      <td className="col-span-full text-sm text-muted-foreground">
                        <span className="@min-[880px]:hidden">Created · </span>
                        {date.format(new Date(item.created_at))}
                      </td>
                      <td className="col-start-2 row-start-1 @min-[880px]:pr-4">
                        <div className="flex justify-end">
                          <Button
                            className={iconButton}
                            variant="ghost"
                            size="icon"
                            title="Copy bucket name"
                            aria-label={'Copy bucket name ' + item.name}
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(item.name)
                                toast.success('Bucket name copied')
                              } catch {
                                toast.error('Could not copy bucket name')
                              }
                            }}
                          >
                            <IconCopy />
                          </Button>
                          {canManage && (
                            <Button
                              className={iconButton + ' hover:text-destructive'}
                              variant="ghost"
                              size="icon"
                              title="Delete bucket"
                              aria-label={'Delete bucket ' + item.name}
                              onClick={() => setOperation(item)}
                            >
                              <IconTrash />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <TableLimitNote shown={rows.length} total={total} />
          </div>
        </section>
      )}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold">
            {bucket ? 'Bucket preview' : 'Example: how a bucket maps to a folder'}
          </h2>
          {bucket && (
            <Select value={bucket.id} onValueChange={setSelected}>
              <SelectTrigger
                aria-label="Preview bucket"
                className="h-[38px] w-fit max-w-full gap-2 rounded-[10px] border-border font-geist-mono text-sm shadow-none max-md:h-11"
              >
                <IconFolders className="text-primary" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {rows.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <BucketPreview bucket={bucket} account={bucket && destinationFor(bucket)} />
      </section>
      {bucket ? (
        <p className="-mt-2 flex gap-2 text-sm text-muted-foreground">
          <IconInfoCircle size={18} className="shrink-0" />
          Deleting a bucket removes its S3 mapping. Files stay in their original location.
        </p>
      ) : (
        <footer className="flex flex-wrap items-center gap-4 rounded-[14px] border p-5">
          <span className="grid size-11 place-items-center rounded-xl bg-sky-500/10 text-primary">
            <IconKey />
          </span>
          <div className="mr-auto">
            <h3 className="text-base font-extrabold">Connect your S3 client</h3>
            <p className="mt-1 text-muted-foreground">
              Use the gateway endpoint, signing region and an access key from this workspace.
            </p>
          </div>
          <Button
            variant="outline"
            className="h-[42px] rounded-full border-border px-4 font-bold text-primary shadow-none"
            onClick={credentials}
          >
            <IconKey />
            View credentials
          </Button>
        </footer>
      )}
      {operation && canManage && (
        <BucketDialog
          wsId={wsId}
          workspace={workspace}
          destinations={active}
          rows={rows}
          operation={operation}
          account={operation === 'create' ? enabling : destinationFor(operation)}
          close={() => {
            setOperation(undefined)
            setEnabling(undefined)
          }}
          created={setSelected}
        />
      )}
    </div>
  )
}

function BucketPreview({
  bucket,
  account,
}: {
  bucket?: Models.S3Bucket
  account?: BucketDestination
}) {
  const config = useQuery(queries.s3.buckets.config())
  const name = bucket?.name ?? 'production-assets'
  const prefix = bucket ? rootScope(bucket.root_prefix) : 'Campaign assets/'
  return (
    <div className="overflow-hidden rounded-[14px] border">
      <div className="grid items-center gap-4 p-5 @lg:p-6 @min-[760px]:grid-cols-[1fr_auto_1fr] @min-[760px]:gap-8">
        <div>
          <h3 className="flex items-center gap-2 font-extrabold text-muted-foreground">
            <IconFolders size={19} className="text-primary" />
            S3 client
          </h3>
          <p className="my-2 font-geist-mono text-lg">
            <span className="text-primary">s3://{name}/</span>brief.pdf
          </p>
          <p className="text-sm text-muted-foreground">Bucket name: {name}</p>
        </div>
        <span className="grid size-[42px] place-items-center rounded-full bg-sky-500/10 text-primary @max-[760px]:rotate-90">
          <IconArrowRight />
        </span>
        <div>
          <h3 className="flex items-center gap-2 font-extrabold text-muted-foreground">
            <ProviderLogo slug={bucket ? (account?.slug ?? '') : 'google_drive'} />
            {bucket ? account?.label || 'Destination unavailable' : 'Team documents'}
            {!bucket ? ' · Google Drive' : account?.providerName && ' · ' + account.providerName}
          </h3>
          <p className="my-2 font-geist-mono text-lg whitespace-pre-wrap">
            <span className="text-primary">{prefix}</span>brief.pdf
          </p>
          <p className="text-sm text-muted-foreground whitespace-pre-wrap">
            Root prefix: {prefix || '(root)'}
          </p>
        </div>
      </div>
      {config.data?.endpoint ? (
        <ExampleRequest endpoint={config.data.endpoint} bucket={name} object="brief.pdf" />
      ) : (
        <p className="border-t p-5 text-muted-foreground">
          {config.isPending
            ? 'Loading endpoint…'
            : 'S3 endpoint unavailable. Check Credentials for connection details.'}
        </p>
      )}
      {!bucket && (
        <p className="flex gap-2 border-t px-6 py-4 text-sm text-muted-foreground">
          <IconInfoCircle size={18} className="shrink-0" />
          Leave the root prefix blank only if you want the bucket to expose the entire account or
          pool.
        </p>
      )}
    </div>
  )
}
