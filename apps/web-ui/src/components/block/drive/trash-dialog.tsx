import { formatBytes } from '@cloudrive/shared/lib'
import {
  Button,
  BusyLabel,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconExternalLink,
  IconFolder,
  IconRestore,
  IconTrash,
} from '@tabler/icons-react'

import googleDrive from '@/assets/googleDrive.svg'

import type { Request701 } from './files701'

import { countLabel, locationName, summary, TrashIcon } from './trash-display'

/** `several` names the account of each item, because the selection spans accounts. */
export type TrashAccount = { name: string; email?: string | null; several?: Map<string, string> }
export function TrashDialog({
  account,
  request,
  failures,
  progress,
  close,
  submit,
}: {
  account: TrashAccount
  request: Request701
  failures?: Map<number, string>
  progress: number
  close: () => void
  submit: () => void
}) {
  const { entries, action, empty } = request
  const deleting = action === 'delete'
  const busy = progress > 0 && !failures
  const count = countLabel(entries.length)
  const Icon = deleting ? IconTrash : IconRestore
  const Status = failures ? IconAlertTriangle : Icon
  const title = failures
    ? `${entries.length - failures.size} of ${count} ${deleting ? 'deleted' : 'restored'}`
    : empty
      ? 'Empty Trash?'
      : deleting
        ? 'Permanently delete ' + count + '?'
        : 'Restore ' + count + '?'
  const failed = entries.find((_, i) => failures?.has(i))
  const description = failed
    ? `Google Drive didn’t confirm ${failures?.size === 1 ? 'whether ' + failed.name + ' was ' + (deleting ? 'deleted' : 'restored') : 'all changes'}. Check ${failures?.size === 1 && !deleting ? locationName(failed) : 'Google Drive'} before trying again.`
    : deleting
      ? 'This permanently deletes the listed items and all owned contents of selected folders. You can’t undo this action.'
      : `Restore ${count} to ${account.several ? account.name : account.name + '’s Google Drive'}? Review the original locations below.`
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="scrollbar-seamless max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[600px] gap-0 overflow-y-auto rounded-[20px] p-0 font-nunito text-[#14243c] sm:rounded-[20px] dark:text-foreground [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
      >
        <div className="min-w-0 space-y-4 p-4 sm:px-7 sm:py-6">
          <DialogTitle className="flex items-center gap-3 pr-11 text-xl font-black sm:text-2xl">
            <span
              className={`grid size-11 shrink-0 place-items-center rounded-xl ${
                failures
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                  : deleting
                    ? 'bg-red-100 text-red-600 dark:bg-red-950 dark:text-red-400'
                    : 'bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400'
              }`}
            >
              <Status size={22} />
            </span>
            {title}
          </DialogTitle>
          <DialogDescription
            className={`wrap-anywhere text-[15px] ${deleting && !failures ? 'text-red-800 dark:text-red-300' : 'text-muted-foreground'}`}
          >
            {description}
          </DialogDescription>
          <div className="flex flex-wrap items-center gap-2 text-sm wrap-anywhere">
            <img src={googleDrive} alt="" width="19" />
            <strong>{account.name}</strong>
            <span className="text-muted-foreground">{account.email}</span>
            <span className="ml-auto">{summary(entries)}</span>
          </div>
          <ul className="scrollbar-seamless max-h-[42dvh] divide-y overflow-auto rounded-xl border text-sm">
            {entries.map((item, i) => {
              const reason = failures?.get(i)
              return (
                <li
                  key={item.id}
                  className="grid grid-cols-[30px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 p-3.5 sm:grid-cols-[30px_minmax(0,1fr)_auto] max-sm:[&>:last-child]:col-start-2 max-sm:[&>:last-child]:justify-self-start"
                >
                  <TrashIcon item={item} />
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <strong>
                      {item.name}
                      {item.shortcut ? ' (shortcut only)' : ''}
                    </strong>
                    <div className="text-[13px] text-muted-foreground">
                      {account.several && account.several.get(item.account_id) + ' · '}
                      <IconFolder size={15} className="inline" /> {locationName(item)} · ID{' '}
                      {item.id}
                    </div>
                    {reason && <p className="text-xs text-destructive">{reason}</p>}
                  </div>
                  {failures ? (
                    <span
                      className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-bold ${
                        reason
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                          : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                      }`}
                    >
                      {reason ? (
                        <>
                          <IconAlertTriangle size={14} />
                          Unconfirmed
                        </>
                      ) : (
                        <>
                          <IconCircleCheck size={14} />
                          {deleting ? 'Deleted' : 'Restored'}
                        </>
                      )}
                    </span>
                  ) : (
                    <span>{item.type === 'folder' ? 'Folder' : formatBytes(item.size)}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t bg-muted/40 p-4 sm:px-7 sm:py-5 [&_a]:h-11 [&_button]:h-11 [&_button]:rounded-full sm:[&_a]:h-10 sm:[&_button]:h-10">
          <Button
            className="border-border shadow-none"
            variant="outline"
            disabled={busy}
            onClick={close}
          >
            {failures ? 'Close' : 'Cancel'}
          </Button>
          {failures ? (
            <Button asChild className="rounded-full bg-[#0078d4] text-white hover:bg-[#0069BF]">
              <a
                href={
                  'https://drive.google.com/drive/my-drive?' +
                  new URLSearchParams({ authuser: account.email || '' })
                }
                target="_blank"
                rel="noreferrer"
              >
                <IconExternalLink />
                Open Google Drive
              </a>
            </Button>
          ) : (
            <Button
              disabled={busy}
              onClick={submit}
              className={
                deleting
                  ? 'bg-[#c52e3b] text-white hover:bg-red-800'
                  : 'bg-[#0078d4] text-white hover:bg-blue-700'
              }
            >
              {busy ? (
                <BusyLabel>
                  Processing {progress} / {entries.length}
                </BusyLabel>
              ) : (
                <>
                  <Icon />
                  {deleting ? 'Delete permanently' : 'Restore ' + count}
                </>
              )}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
