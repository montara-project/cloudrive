import { SimpleDialog } from '@cloudrive/shared/block'
import { useAppForm } from '@cloudrive/shared/hooks'
import { Button, BusyLabel, Input } from '@cloudrive/shared/ui'
import { useInfiniteQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { changeQuery701, childrenQuery701 } from '@/lib/api/queries/files701'

import { titles, type Directory, type State, type Request701 } from './files701'
import { TrashDialog, type TrashAccount } from './trash-dialog'

const pillOutline = 'h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]'
const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'
const pillDestructive =
  'h-11 rounded-full bg-[#c52e3b] px-5 font-extrabold text-white shadow-none hover:bg-[#a32431] sm:h-[42px]'

export default function Confirmation({
  trashAccount,
  files,
  request,
  clearSelection,
}: {
  trashAccount?: TrashAccount
  files: State
  request: Request701
  clearSelection?: () => void
}) {
  const { action, entries, target } = request
  const { ws } = files
  const first = entries[0]
  const [folder, setFolder] = useState<Directory>(target ?? { id: '', prefix: '' })
  const [progress, setProgress] = useState(0)
  const [failures, setFailures] = useState<Map<number, string>>()
  const running = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const destination = ['move', 'copy', 'shortcut'].includes(action)
  const pick = destination && !target
  const listing = useInfiniteQuery({
    ...childrenQuery701(ws, first.account_id, folder.id, folder.prefix),
    enabled: pick,
  })
  const client = useQueryClient()
  const mutation = useMutation(changeQuery701(ws))
  const busy = progress > 0 && !failures
  const title = request.empty ? 'Empty Trash' : titles[action]
  const form = useAppForm({
    defaultValues: { name: first.name },
    onSubmit: async ({ value }) => {
      if (running.current) return
      running.current = true
      const errors = new Map<number, string>()
      for (const [index, item] of entries.entries()) {
        if (!mounted.current) break
        setProgress(index + 1)
        try {
          await mutation.mutateAsync({
            account: item.account_id,
            body: {
              action,
              id: item.id,
              key: (item.prefix ?? '') + item.name,
              parent_id: item.parent_id,
              name: action === 'rename' ? value.name : undefined,
              folder_id: destination ? folder.id : undefined,
              destination: destination ? folder.prefix.replace(/\/$/, '') : undefined,
              confirm: ['move', 'delete', 'trash'].includes(action) ? item.id : undefined,
            },
          })
        } catch (error) {
          const reason =
            isAxiosError(error) && typeof error.response?.data?.message === 'string'
              ? error.response.data.message
              : 'Result unknown. Check Drive before trying again.'
          errors.set(index, reason || 'Result unknown')
        }
      }
      for (const key of [
        ['drive', ws],
        ['s3/recent-files', ws],
        ...[...new Set(entries.map((e) => e.account_id))].map((id) => [
          'storage/accounts/quota',
          id,
        ]),
      ])
        void client.invalidateQueries({ queryKey: key })
      if (!mounted.current) return
      if (target) files.clear()
      clearSelection?.()
      if (errors.size) setFailures(errors)
      else {
        toast.success(title + ' completed (' + entries.length + ')')
        files.close()
      }
    },
  })
  if (trashAccount)
    return (
      <TrashDialog
        request={request}
        account={trashAccount}
        progress={progress}
        failures={failures}
        close={files.close}
        submit={() => void form.handleSubmit()}
      />
    )
  return (
    <SimpleDialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) files.close()
      }}
      title={title}
      description={
        action === 'delete'
          ? 'This permanently deletes the listed items and owned folder contents. This cannot be undone.'
          : action === 'trash'
            ? 'Move these items and folder contents to Trash?'
            : action === 'move'
              ? 'Moving items can change inherited access. Review the destination.'
              : 'Review the selected items.'
      }
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
      >
        <p className="break-all font-medium">
          {first.account_name} · {entries.length} selected
        </p>
        <ul className="scrollbar-seamless max-h-32 overflow-y-auto break-all rounded-[11px] border border-border p-2">
          {entries.map((item) => (
            <li key={item.id}>
              {item.prefix}
              {item.name}
              {item.shortcut ? ' (shortcut only)' : ''}{' '}
              <span className="text-xs text-muted-foreground">· {item.id}</span>
            </li>
          ))}
        </ul>
        {failures ? (
          <div role="alert">
            <p>
              {entries.length - failures.size} completed, {failures.size} failed or unconfirmed.
            </p>
            {entries.map(
              (item, i) =>
                failures.has(i) && (
                  <p className="break-all" key={item.account_id + item.id}>
                    {item.name} · {item.id} — {failures.get(i)}
                  </p>
                )
            )}
          </div>
        ) : (
          <>
            {action === 'rename' && (
              <form.Field name="name">
                {(field) => (
                  <Input
                    className="h-11 border-border"
                    aria-label="New name"
                    disabled={busy}
                    required
                    pattern="[^/]+"
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                  />
                )}
              </form.Field>
            )}
            {destination && (
              <p className="break-all">
                Destination · /{folder.prefix} {folder.id && '· ' + folder.id}
              </p>
            )}
            {pick && (
              <div className="scrollbar-seamless max-h-44 overflow-auto rounded-[11px] border border-border p-1">
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 w-full justify-start rounded-full px-4 font-bold text-primary"
                  disabled={busy || !folder.id}
                  onClick={() => setFolder({ id: '', prefix: '' })}
                >
                  Account root
                </Button>
                {listing.isLoading && <BusyLabel>Loading folders…</BusyLabel>}
                {listing.data?.pages.some((page) => page.metadata.partial) && (
                  <p role="alert">Some folders could not be verified.</p>
                )}
                {listing.isError && <p role="alert">Cannot verify destination.</p>}
                {listing.data?.pages
                  .flatMap((page) => page.data)
                  .filter((e) => e.type === 'folder' && !e.shortcut)
                  .map((e) => (
                    <Button
                      type="button"
                      className="flex h-auto min-h-11 w-full justify-start rounded-full px-4 py-2 wrap-anywhere"
                      variant="ghost"
                      key={e.id}
                      disabled={busy || entries.some((item) => item.id === e.id)}
                      onClick={() => setFolder({ id: e.id, prefix: folder.prefix + e.name + '/' })}
                    >
                      <span className="truncate">{e.name}</span>
                      <span className="text-xs text-muted-foreground truncate">{e.id}</span>
                    </Button>
                  ))}
                {listing.hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    className={pillOutline}
                    disabled={listing.isFetching || busy}
                    onClick={() => void listing.fetchNextPage()}
                  >
                    {listing.isFetching ? <BusyLabel>Loading…</BusyLabel> : 'More'}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            className={pillOutline}
            disabled={busy}
            onClick={files.close}
          >
            {failures ? 'Close' : 'Cancel'}
          </Button>
          {!failures && (
            <Button
              type="submit"
              variant={action === 'delete' || action === 'trash' ? 'destructive' : 'primary'}
              className={action === 'delete' || action === 'trash' ? pillDestructive : pillPrimary}
              disabled={busy || (pick && !listing.isSuccess)}
            >
              {busy ? (
                <BusyLabel>
                  Processing {progress} / {entries.length}
                </BusyLabel>
              ) : (
                title
              )}
            </Button>
          )}
        </div>
      </form>
    </SimpleDialog>
  )
}
