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
  LoadingRows,
} from '@cloudrive/shared/ui'
import { IconChevronRight, IconFolder, IconFolderOpen, IconFolderPlus } from '@tabler/icons-react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useRef, useState } from 'react'
import { toast } from 'sonner'

import { PoolItemNameSchema } from '@/lib/api/dtos/pools'
import { queries } from '@/lib/api/queries'

import { isDestinationFolder } from '../drive/destination-folder'
import {
  duplicateFolderNames,
  prefixProblem,
  rootScope,
  type BucketDestination,
} from './bucket-model'

const label = 'mb-2 block text-sm font-extrabold'
const help = 'mt-2 text-[13.5px] leading-5 text-[#465f7c] dark:text-muted-foreground'
const control =
  'h-[46px] rounded-[10px] border-[#cddbed] pl-11 font-geist-mono text-sm shadow-none focus-visible:border-[#0078d4] focus-visible:ring-1 focus-visible:ring-[#0078d4] dark:border-border'

type FieldProps = {
  wsId: string
  account: BucketDestination
  value: string
  editable: boolean
  disabled: boolean
  onChange: (prefix: string) => void
}

/** Target folder field: a typed or browsed prefix, with a way back to the account root. */
export function TargetFolderField({
  wsId,
  account,
  value,
  editable,
  disabled,
  onChange,
}: FieldProps) {
  const [browsing, setBrowsing] = useState(false)
  const browse = useRef<HTMLButtonElement>(null)
  const problem = prefixProblem(value, account.slug)
  const scoped = rootScope(value)
  return (
    <div>
      <label htmlFor="bucket-target-folder" className={label}>
        Target folder <span className="font-semibold text-muted-foreground">(optional)</span>
      </label>
      <div className="flex min-w-0 gap-2">
        <div className="relative min-w-0 flex-1">
          <IconFolder size={18} className="absolute top-3.5 left-3.5 text-muted-foreground" />
          <Input
            id="bucket-target-folder"
            aria-describedby="target-folder-help"
            aria-invalid={!!problem}
            spellCheck={false}
            disabled={disabled}
            readOnly={!editable}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={editable ? 'For example, Campaign assets/' : '(root)'}
            className={control}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          ref={browse}
          aria-haspopup="dialog"
          onClick={() => setBrowsing(true)}
          className="h-[46px] shrink-0 rounded-[10px] px-3.5 font-bold shadow-none max-[360px]:px-2.5"
        >
          <IconFolderOpen size={18} />
          Browse
        </Button>
        {!!scoped && (
          <Button
            type="button"
            variant="ghost"
            disabled={disabled}
            aria-label="Use the account root instead"
            onClick={() => onChange('')}
            className="h-[46px] shrink-0 px-2.5 font-bold max-[360px]:px-1.5"
          >
            Root
          </Button>
        )}
      </div>
      <p
        id="target-folder-help"
        aria-live="polite"
        className={cn(help, problem && 'text-destructive dark:text-red-300')}
      >
        {problem ??
          (editable
            ? 'End the prefix with /. Leave it blank to expose the entire account.'
            : 'Leave this at (root) to expose the entire account, or browse to one folder.')}
      </p>
      {browsing && (
        <BucketFolderPicker
          wsId={wsId}
          account={account}
          initial={problem || account.slug === 'google_drive' ? '' : scoped}
          restoreFocus={() => browse.current?.focus()}
          close={() => setBrowsing(false)}
          confirm={(prefix) => {
            onChange(prefix)
            setBrowsing(false)
          }}
        />
      )}
    </div>
  )
}

type PickerProps = {
  wsId: string
  account: BucketDestination
  initial: string
  restoreFocus: () => void
  close: () => void
  confirm: (prefix: string) => void
}

/** Folder browser over the account's own listing, whose paths are the gateway's keys. */
function BucketFolderPicker({ wsId, account, initial, restoreFocus, close, confirm }: PickerProps) {
  const [prefix, setPrefix] = useState(initial)
  const pathRef = useRef<HTMLElement>(null)
  const listing = useInfiniteQuery({
    ...queries.drive.list(wsId, prefix, account.id),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const createFolder = useMutation(queries.drive.execute(wsId, () => {}))
  const entries = listing.data?.pages.flatMap((page) => page.data) ?? []
  const google = account.slug === 'google_drive'
  const folders = entries.filter(
    (entry) => isDestinationFolder(entry, account.id) && !prefixProblem(entry.name, account.slug)
  )
  const duplicates = duplicateFolderNames((google ? entries : folders).map((entry) => entry.name))
  // Equal folder names are adjacent in Drive's sort order, even across page boundaries.
  const last = entries.at(-1)
  const unchecked =
    google && listing.hasNextPage && last?.type === 'folder' && !duplicates.has(last.name)
      ? last.name
      : undefined
  const slashy = entries.some((entry) => entry.type === 'folder' && /[\\/]/.test(entry.name))
  const failed = listing.isError || listing.data?.pages.some((page) => page.metadata.partial)
  const showLoading = listing.isPending || (listing.isFetching && !listing.isFetchingNextPage)
  const status = isAxiosError(listing.error) ? listing.error.response?.status : undefined
  const segments = prefix.split('/').filter(Boolean)
  function navigate(next: string) {
    setPrefix(next)
    pathRef.current?.focus()
  }
  const [naming, setNaming] = useState(false)
  const form = useAppForm({
    defaultValues: { name: '' },
    validators: { onSubmit: PoolItemNameSchema },
    onSubmit: async ({ value }) => {
      const name = value.name.trim()
      const problem = prefixProblem(name, account.slug)
      if (problem) return void toast.error(problem)
      try {
        await createFolder.mutateAsync({
          account: account.id,
          action: 'folder',
          key: prefix + name,
        })
        toast.success('Folder created')
        stopNaming()
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })
  function stopNaming() {
    setNaming(false)
    form.reset()
    pathRef.current?.focus()
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          restoreFocus()
        }}
        className="scrollbar-seamless max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[540px] overflow-y-auto rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl dark:border-border dark:text-foreground"
      >
        <div className="space-y-[18px] p-5 sm:p-7">
          <div>
            <DialogTitle className="mb-3 pr-8 text-2xl font-black tracking-tight">
              Choose target folder
            </DialogTitle>
            <DialogDescription className="text-[15px] leading-[23px] text-[#465f7c] dark:text-muted-foreground">
              {account.label} — This bucket includes the selected folder and its contents.
            </DialogDescription>
          </div>
          <div className="overflow-hidden rounded-xl border">
            <nav
              ref={pathRef}
              tabIndex={-1}
              aria-label="Target folder path"
              className="flex flex-wrap items-center gap-0.5 border-b bg-muted/50 px-2 py-1 text-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <button
                type="button"
                className="flex h-8 shrink-0 items-center gap-2 rounded-md px-2 font-medium hover:bg-accent"
                aria-current={!prefix ? 'location' : undefined}
                onClick={() => navigate('')}
              >
                <IconFolderOpen className="size-4 text-primary" /> Root
              </button>
              {segments.map((segment, index) => (
                <span key={index} className="flex min-w-0 items-center">
                  <IconChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  <button
                    type="button"
                    className="max-w-40 truncate rounded px-1.5 py-1 font-medium hover:bg-accent sm:max-w-56"
                    title={segment}
                    aria-current={index === segments.length - 1 ? 'location' : undefined}
                    onClick={() => navigate(segments.slice(0, index + 1).join('/') + '/')}
                  >
                    {segment}
                  </button>
                </span>
              ))}
            </nav>
            <div
              className="scrollbar-seamless max-h-64 min-h-24 overflow-y-auto p-1"
              aria-busy={listing.isFetching}
            >
              {showLoading ? (
                <LoadingRows label="Loading folders…" count={3} className="px-2" />
              ) : failed ? (
                <div role="alert" className="flex flex-wrap items-center justify-center gap-2 p-3">
                  <span>
                    {status === 409 && google
                      ? 'This Google Drive path is ambiguous. Choose a folder with a unique name.'
                      : status === 403 || status === 404
                        ? 'Check access in Storage and reconnect the account if needed.'
                        : 'Can’t open this location. Check the storage connection and try again.'}
                  </span>
                  {!!prefix && (
                    <Button type="button" size="sm" variant="outline" onClick={() => navigate('')}>
                      Back to Root
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void (listing.isFetchNextPageError
                        ? listing.fetchNextPage()
                        : listing.refetch())
                    }
                  >
                    Retry
                  </Button>
                </div>
              ) : (
                <>
                  {folders.length ? (
                    folders.map((folder, index) => {
                      const duplicate = duplicates.has(folder.name)
                      return (
                        <Button
                          key={folder.id || `${folder.name}-${index}`}
                          type="button"
                          variant="ghost"
                          disabled={duplicate || folder.name === unchecked}
                          aria-describedby={
                            duplicate
                              ? 'duplicate-folder-note'
                              : folder.name === unchecked
                                ? 'unchecked-folder-note'
                                : undefined
                          }
                          title={folder.name}
                          onClick={() => navigate(prefix + folder.name + '/')}
                          className="h-auto min-h-11 w-full justify-start px-2 text-left whitespace-normal"
                        >
                          <IconFolder className="size-4 shrink-0 text-primary" />
                          <span className="min-w-0 flex-1 wrap-anywhere">{folder.name}</span>
                          {!duplicate && (
                            <IconChevronRight className="ms-auto size-4 shrink-0 text-muted-foreground" />
                          )}
                        </Button>
                      )
                    })
                  ) : (
                    <p
                      role="status"
                      className="px-2 py-4 text-center text-sm text-muted-foreground"
                    >
                      {listing.hasNextPage
                        ? 'No folders loaded yet. Load more items.'
                        : 'No subfolders here. You can use this folder.'}
                    </p>
                  )}
                  {listing.hasNextPage && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="w-full text-primary"
                      disabled={listing.isFetching}
                      onClick={() => void listing.fetchNextPage()}
                    >
                      Load more
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
          {unchecked && (
            <p id="unchecked-folder-note" className="text-sm wrap-anywhere">
              Load more to check whether “{unchecked}” has a unique name.
            </p>
          )}
          {!!duplicates.size && (
            <p id="duplicate-folder-note" className="text-sm text-destructive dark:text-red-300">
              Items here share a name. Choose a uniquely named folder so S3 can identify it.
            </p>
          )}
          {slashy && (
            <p className="text-sm text-muted-foreground">
              A folder name here contains “/” or “\”, which an S3 path cannot represent. It is not
              listed.
            </p>
          )}
          {naming && (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault()
                // React bubbles events through portals, so the bucket form would submit too.
                e.stopPropagation()
                void form.handleSubmit()
              }}
            >
              <form.AppField
                name="name"
                children={(field) => (
                  <field.TextField
                    label="Folder name"
                    placeholder="Untitled folder"
                    asterisk
                    maxLength={255}
                    autoComplete="off"
                    autoFocus
                    disabled={createFolder.isPending}
                  />
                )}
              />
              <div className="flex justify-end gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  disabled={createFolder.isPending}
                  onClick={stopNaming}
                  className="h-[42px] rounded-full px-4 font-bold shadow-none max-md:h-11"
                >
                  Discard
                </Button>
                <Button
                  type="submit"
                  disabled={createFolder.isPending || showLoading || !!failed}
                  className="h-[42px] rounded-full px-4 font-bold shadow-none max-md:h-11"
                >
                  {createFolder.isPending ? <BusyLabel>Creating…</BusyLabel> : 'Create folder'}
                </Button>
              </div>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            {!naming && ['google_drive', 'local', 'smb'].includes(account.slug ?? '') && (
              <Button
                type="button"
                variant="outline"
                disabled={showLoading || !!failed}
                onClick={() => setNaming(true)}
                className="h-[42px] rounded-full px-4 font-bold shadow-none max-md:h-11"
              >
                <IconFolderPlus size={18} />
                New folder
              </Button>
            )}
            <span className="min-w-0 flex-1" />
            <Button
              type="button"
              variant="outline"
              onClick={close}
              className="h-[42px] rounded-full px-4 font-bold shadow-none max-md:h-11"
            >
              Cancel
            </Button>
            {!!prefix && (
              <Button
                type="button"
                variant="outline"
                onClick={() => confirm('')}
                className="h-[42px] rounded-full px-4 font-bold shadow-none max-md:h-11"
              >
                Use root
              </Button>
            )}
            <Button
              type="button"
              disabled={listing.isFetching || !!failed || !listing.isSuccess}
              onClick={() => confirm(prefix)}
              className="h-[42px] rounded-full bg-[#0078d4] px-5 font-extrabold text-white shadow-none hover:bg-[#0068ba] max-md:h-11"
            >
              {prefix ? 'Use this folder' : 'Use root'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
