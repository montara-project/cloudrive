import { useAppForm } from '@cloudrive/shared/hooks'
import { formatBytes, toastAxiosError } from '@cloudrive/shared/lib'
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Spinner,
} from '@cloudrive/shared/ui'
import {
  IconFolderCheck,
  IconFolderOpen,
  IconInfoCircle,
  IconLink,
  IconPlus,
  IconShieldCheck,
  IconX,
} from '@tabler/icons-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { Pool, PoolDisabled } from '@/lib/api/models/pools'
import type { StorageAccount } from '@/lib/api/models/storage-account'

import { CreatePoolSchema, type CreatePoolDto } from '@/lib/api/dtos/pools'
import { queries } from '@/lib/api/queries'
import { poolQueries, usePoolMutations } from '@/lib/api/queries/pools'

import { GoogleAccount, primaryButton } from '../drive/shared-controls'
import { Members, PoolSteps, FolderSummary, option } from './pool-create-fields'
import { AccountSelect, PoolFolderPicker } from './pool-folder-picker'
import { selectedCapacity } from './pool-model'
import { Notice, PoolIcon } from './pool-parts'

export { memberOption } from './pool-create-fields'

type Props = {
  wsId: string
  accounts: StorageAccount[]
  restricted: boolean
  failed: boolean
  initialCandidate?: PoolDisabled
  close: () => void
  created: (pool: Pool) => void
}

export function PoolCreate({
  wsId,
  accounts,
  restricted,
  failed,
  initialCandidate,
  close,
  created,
}: Props) {
  const client = useQueryClient()
  const { create } = usePoolMutations(wsId)
  const [accountId, setAccount] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0]
  const authorize = useMutation(queries.storageAccounts.authorizeOAuth())
  const providers = useQuery(queries.providers.list({ offset: 0, limit: 100 }))
  const google = providers.data?.data.find((p) => p.slug === 'google_drive' && p.is_active)
  const canConnect = !!google?.oauth?.configured && !google.connect_restricted
  const autoChecked = useRef(false)
  const form = useAppForm({
    defaultValues: {
      folder: initialCandidate?.folder_id ?? '',
      name: initialCandidate?.name ?? '',
      owner_account_id: '',
      member_account_ids: [],
    } as CreatePoolDto,
    validators: { onSubmit: CreatePoolSchema },
    onSubmit: async ({ value }) => {
      try {
        created(await create.mutateAsync(value))
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  const check = useMutation({
    mutationFn: (folder: string) => client.fetchQuery(poolQueries.discover(wsId, folder)),
    onSuccess: (found) => {
      const owners = found.accounts.filter((a) => a.eligible_owner)
      form.setFieldValue('name', found.folder_name)
      form.setFieldValue('owner_account_id', owners.length === 1 ? owners[0].account_id : '')
      form.setFieldValue('member_account_ids', [])
    },
  })
  const mutateCheck = check.mutate
  useEffect(() => {
    if (!account || !initialCandidate || autoChecked.current) return
    autoChecked.current = true
    mutateCheck(initialCandidate.folder_id)
  }, [account, initialCandidate, mutateCheck])
  const found = check.data
  const owners = found?.accounts.filter((a) => a.eligible_owner) ?? []
  const configure = !!owners.length
  const back = () => {
    check.reset()
    setBrowsing(false)
    form.reset({ name: '', folder: '', owner_account_id: '', member_account_ids: [] })
  }
  const busy = create.isPending || authorize.isPending
  const connect = (
    <Button
      type="button"
      variant={account ? 'outline' : 'primary'}
      className={account ? secondary : primaryButton}
      disabled={busy || !canConnect}
      onClick={() =>
        authorize.mutate({ providerSlug: 'google_drive', wsId }, { onError: toastAxiosError })
      }
    >
      {authorize.isPending ? <Spinner /> : <IconPlus />}
      {account ? 'Connect account' : 'Connect Google Drive'}
    </Button>
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={
          'max-h-[95dvh] w-[calc(100%-1.5rem)] overflow-hidden rounded-[20px] sm:rounded-[20px] p-0 text-sm font-nunito text-[#14243c] [--muted-foreground:#465f7c] [--primary:#0078d4] dark:text-foreground dark:[--muted-foreground:#d1dbea] dark:[--primary:#9addff] ' +
          (account ? 'max-w-[684px]' : 'max-w-[588px]')
        }
      >
        <header className="flex items-center gap-3 px-4 py-4 sm:px-7 sm:py-6">
          <PoolIcon />
          <DialogTitle className="mr-auto text-xl sm:text-2xl max-[365px]:text-base font-black tracking-tight">
            {initialCandidate ? 'Review storage pool' : 'New storage pool'}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Choose a shared Google Drive folder and the accounts to use for uploads.
          </DialogDescription>
          <DialogClose asChild>
            <Button type="button" size="icon" variant="ghost" disabled={busy} aria-label="Close">
              <IconX className="size-5 text-muted-foreground" />
            </Button>
          </DialogClose>
        </header>
        <form.Subscribe
          selector={(s) => s.values}
          children={(value) => {
            const capacity = selectedCapacity(
              found?.accounts ?? [],
              value.owner_account_id,
              value.member_account_ids
            )
            const ready = configure && !!value.name.trim() && !!value.owner_account_id
            return (
              <form
                className="flex min-h-0 flex-col"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (document.activeElement?.matches('input[type="search"]')) return
                  if (busy || check.isPending || !account || failed) return
                  if (!found && value.folder.trim()) check.mutate(value.folder.trim())
                  else if (ready) void form.handleSubmit()
                }}
              >
                <div
                  key={found?.folder_id}
                  className="scrollbar-seamless min-h-0 overflow-y-auto px-4 pb-5 sm:px-7 sm:pb-6 space-y-[18px]"
                >
                  {failed ? (
                    <p role="alert">
                      Could not load Google accounts. Reload the page to try again.
                    </p>
                  ) : !account ? (
                    <div className="flex gap-3.5 items-center rounded-xl border border-primary/15 bg-primary/[0.06] p-4">
                      <span className="grid size-11 place-items-center shrink-0 rounded-xl bg-white dark:bg-muted [&_img]:size-6">
                        <GoogleAccount />
                      </span>
                      <div>
                        <h3 className="text-[17px] font-extrabold">Connect Google Drive first</h3>
                        <p className="mt-1 text-muted-foreground">
                          {restricted
                            ? 'Pools need an account with access to the entire Drive. Your accounts are limited to specific folders.'
                            : 'Start with the account that owns the folder you want to use for this pool.'}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <PoolSteps configure={configure} />
                      {!found ? (
                        <>
                          <p className="text-muted-foreground leading-[21px]">
                            Choose a folder owned by a connected account. Give other accounts Editor
                            access in Google Drive before adding them.
                          </p>

                          <label htmlFor="pool-link" className="block font-extrabold">
                            Google Drive folder link or ID
                            <span className="relative mt-2 block">
                              <IconLink className="absolute left-3.5 top-3.5 size-[18px] text-muted-foreground" />
                              <Input
                                id="pool-link"
                                autoComplete="off"
                                className="h-[46px] rounded-[10px] border-border pl-10 shadow-none font-medium"
                                placeholder="https://drive.google.com/drive/folders/…"
                                disabled={check.isPending}
                                value={browsing ? '' : value.folder}
                                onChange={(e) => {
                                  setBrowsing(false)
                                  form.setFieldValue('folder', e.target.value)
                                  check.reset()
                                }}
                              />
                            </span>
                          </label>
                          {check.isError && (
                            <Notice
                              error={check.error}
                              retry={() => check.mutate(value.folder.trim())}
                            />
                          )}
                          <div className="flex items-center gap-3 text-[13px] text-muted-foreground font-semibold">
                            <span className="grow border-t" />
                            or browse shared folders
                            <span className="grow border-t" />
                          </div>
                          <PoolFolderPicker
                            wsId={wsId}
                            account={account}
                            accounts={accounts}
                            disabled={check.isPending}
                            setAccount={(id) => {
                              setAccount(id)
                              if (browsing) back()
                            }}
                            value={browsing ? value.folder : ''}
                            pick={(id) => {
                              check.reset()
                              setBrowsing(true)
                              form.setFieldValue('folder', id)
                            }}
                          />
                        </>
                      ) : (
                        <>
                          <FolderSummary
                            found={found}
                            configure={configure}
                            busy={busy}
                            back={back}
                          />
                          {configure && (
                            <>
                              <label htmlFor="pool-name" className="block font-extrabold">
                                Pool name
                                <Input
                                  id="pool-name"
                                  required
                                  maxLength={255}
                                  disabled={busy}
                                  className="mt-1.5 rounded-[10px] border-border h-11 font-semibold shadow-none"
                                  value={value.name}
                                  onChange={(e) => form.setFieldValue('name', e.target.value)}
                                />
                              </label>
                              <div className="space-y-1.5">
                                <p className="font-extrabold">Owner account</p>
                                <AccountSelect
                                  label="Owner account"
                                  options={owners.map(option)}
                                  value={value.owner_account_id}
                                  change={(id) => form.setFieldValue('owner_account_id', id)}
                                  disabled={busy}
                                />
                              </div>
                              <Members
                                accounts={found.accounts}
                                selected={value.member_account_ids}
                                change={(ids) => form.setFieldValue('member_account_ids', ids)}
                                disabled={busy}
                              />
                              <p className="flex items-start gap-2 text-muted-foreground">
                                <IconInfoCircle className="mt-0.5 size-4 shrink-0" />
                                Each file must fit in one account.
                                {capacity.largest !== null &&
                                  ' The largest ' +
                                    (capacity.total === null ? 'known ' : '') +
                                    'available space is ' +
                                    formatBytes(capacity.largest) +
                                    '.'}
                              </p>
                            </>
                          )}
                        </>
                      )}
                    </>
                  )}
                  {!configure && (
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <IconShieldCheck className="size-4 shrink-0" />
                      Cloudrive never changes sharing or existing files.
                    </p>
                  )}
                  {!failed && (!account || (found && !configure)) && !canConnect && (
                    <p role="alert">
                      Google Drive connections are unavailable. Contact your administrator.
                    </p>
                  )}
                </div>
                <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t bg-card px-4 py-3.5 sm:px-7 sm:py-[18px] max-sm:[&>button]:grow">
                  {configure && (
                    <div aria-live="polite" className="mr-auto max-sm:w-full">
                      <strong className="text-base font-extrabold">
                        {capacity.total === null
                          ? 'Free space unknown'
                          : formatBytes(capacity.total) + ' free'}
                      </strong>
                      <p className="text-[13px] text-muted-foreground">
                        {capacity.count} {capacity.count === 1 ? 'account' : 'accounts'}{' '}
                        {value.owner_account_id ? 'including the owner' : 'selected'}
                      </p>
                    </div>
                  )}
                  {found && !configure ? (
                    connect
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      className={secondary}
                      disabled={busy}
                      onClick={configure ? back : close}
                    >
                      {configure ? 'Back' : 'Cancel'}
                    </Button>
                  )}
                  {!failed &&
                    (!account ? (
                      connect
                    ) : found && !configure ? (
                      <Button
                        type="button"
                        className={primaryButton}
                        disabled={busy}
                        onClick={back}
                      >
                        <IconFolderOpen />
                        Choose another folder
                      </Button>
                    ) : (
                      <Button
                        type="submit"
                        className={primaryButton + ' h-[42px]'}
                        disabled={
                          busy || check.isPending || (configure ? !ready : !value.folder.trim())
                        }
                      >
                        {busy || check.isPending ? (
                          <Spinner />
                        ) : configure ? (
                          <IconPlus />
                        ) : (
                          <IconFolderCheck />
                        )}
                        {configure ? 'Create pool' : 'Check folder'}
                      </Button>
                    ))}
                </footer>
              </form>
            )
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

const secondary = 'h-[42px] rounded-full px-5 border-border font-bold shadow-none max-md:h-11'
