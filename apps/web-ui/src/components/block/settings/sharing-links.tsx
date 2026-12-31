import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconArrowUp,
  IconCircleCheck,
  IconFolderOpen,
  IconLink,
  IconLinkOff,
  IconWorld,
  IconX,
} from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { linkGuards, type PublicLink } from '@/lib/api/models/public-link'
import { revokeLink } from '@/lib/api/queries/public-links'

import { fileCategory } from '../dashboard/file-category'
import FileIcon from '../dashboard/file-icon'
import { timeLeft } from './sharing-parts'

const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
function timestamp(value: string) {
  const d = new Date(value)
  return (
    <time dateTime={value}>
      {date.format(d)} · {time.format(d)}
    </time>
  )
}

export function OpenDrive({ primary = false }: { primary?: boolean }) {
  return (
    <Link
      to="/drive"
      className={
        'inline-flex min-h-[42px] items-center gap-2 rounded-full border px-[18px] text-sm font-extrabold max-md:min-h-11 ' +
        (primary
          ? 'border-transparent bg-[#0075ce] text-white hover:bg-[#0067bb]'
          : 'text-[#0067bb] hover:bg-muted dark:text-sky-300')
      }
    >
      <IconFolderOpen size={18} aria-hidden /> Open Drive
    </Link>
  )
}

function FileName({ name }: { name: string }) {
  const kind = fileCategory(name)
  return (
    <div className="flex min-w-0 items-center gap-3 font-bold">
      <FileIcon
        fileName={name}
        className={
          'size-[30px] ' +
          (kind === 'image'
            ? 'bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300'
            : kind === 'video'
              ? 'bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300'
              : '')
        }
      />
      <span className="wrap-anywhere">{name}</span>
    </div>
  )
}

export function PublicLinkList({
  ws,
  name,
  links,
  now,
}: {
  ws: string
  name: string
  now: number
  links: PublicLink[]
}) {
  const [desc, setDesc] = useState(false)
  const [selected, setSelected] = useState<PublicLink>()
  const [revoked, setRevoked] = useState('')
  const revoke = useMutation(revokeLink(ws))

  const target = links.find((l) => l.id === selected?.id)
  const Arrow = desc ? IconArrowDown : IconArrowUp
  const close = () => {
    if (!revoke.isPending) {
      setSelected(undefined)
      revoke.reset()
    }
  }
  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2.5">
          Active public links{' '}
          {!!links.length && (
            <span className="rounded-md bg-[#edf3fa] px-2 text-[13px] leading-6 text-muted-foreground dark:bg-muted">
              {links.length}
            </span>
          )}
        </h2>
        <p className="flex items-center gap-2.5 text-muted-foreground">
          <IconWorld size={17} className="shrink-0" aria-hidden />
          Anyone with a link can see the file name and download the latest version without signing
          in.
        </p>
      </div>
      {revoked && (
        <div
          role="status"
          className="flex min-h-[46px] items-center gap-2.5 rounded-[10px] bg-emerald-50 pl-4 font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
        >
          <IconCircleCheck size={19} className="shrink-0" /> Public link revoked for {revoked}.
          <button className="ml-auto p-3.5" aria-label="Dismiss" onClick={() => setRevoked('')}>
            <IconX size={16} />
          </button>
        </div>
      )}
      {!links.length ? (
        <div className="flex flex-col items-center rounded-[14px] border px-5 py-8 text-center">
          <span className="grid size-[50px] place-items-center rounded-full bg-[#e9f4ff] text-[#0075ce] dark:bg-muted dark:text-sky-300">
            <IconLink size={26} />
          </span>
          <h3 className="mt-3 text-xl font-extrabold">No active links in {name}</h3>
          <p className="mt-2 mb-5 text-[15px] text-muted-foreground">
            Open a Google Drive file’s menu and choose Share link to set an expiration date,
            password or download limit.
          </p>
          <OpenDrive primary />
        </div>
      ) : (
        <div className="overflow-hidden rounded-[14px] border">
          <table className="block w-full text-left @min-[60rem]:table @min-[60rem]:table-fixed [&_th]:font-extrabold [&_td]:py-2">
            <thead className="block bg-[#f7f9fc] text-muted-foreground @min-[60rem]:table-header-group dark:bg-muted">
              <tr className="flex h-[42px] items-center justify-between px-4 @min-[60rem]:table-row">
                <th className="@min-[60rem]:w-[31%] @min-[60rem]:pl-5">File name when shared</th>
                <th className="w-[20%] hidden @min-[60rem]:table-cell">Created</th>
                <th
                  className="@min-[60rem]:w-[19.5%]"
                  aria-sort={desc ? 'descending' : 'ascending'}
                >
                  <button
                    className="flex h-10 items-center gap-1 text-[#006dc5] dark:text-sky-300"
                    onClick={() => setDesc(!desc)}
                  >
                    Expires <Arrow size={15} />
                  </button>
                </th>
                <th className="hidden w-[18%] @min-[60rem]:table-cell">Time left</th>
                <th className="hidden pr-5 text-right @min-[60rem]:table-cell">Action</th>
              </tr>
            </thead>
            <tbody className="block @min-[60rem]:table-row-group">
              {(desc ? [...links].reverse() : links).map((l) => {
                const left = timeLeft(l.created_at, l.expires_at, now)
                return (
                  <tr
                    key={l.id}
                    className="grid grid-cols-[1fr_auto] items-center border-t px-4 py-1 @min-[60rem]:table-row @min-[60rem]:h-[60px]"
                  >
                    <td className="col-span-2 text-[15px] @min-[60rem]:pr-4 @min-[60rem]:pl-5">
                      <FileName name={l.file_name} />
                      {linkGuards(l) && (
                        <p className="pl-[42px] text-[13px] text-muted-foreground">
                          {linkGuards(l)}
                        </p>
                      )}
                    </td>
                    <td className="col-span-2 text-muted-foreground">
                      <span className="@min-[60rem]:hidden">Created · </span>
                      {timestamp(l.created_at)}
                    </td>
                    <td className="col-span-2">
                      <span className="@min-[60rem]:hidden">Expires · </span>
                      {timestamp(l.expires_at)}
                    </td>
                    <td>
                      <div
                        className={
                          'flex items-center gap-3 font-bold ' +
                          (left.urgent
                            ? 'text-amber-800 dark:text-amber-300'
                            : 'text-muted-foreground')
                        }
                      >
                        <div className="h-1.5 w-[84px] shrink rounded-full bg-[#e5edf6] dark:bg-muted">
                          <div
                            className={
                              'h-full rounded-full ' +
                              (left.urgent ? 'bg-amber-600' : 'bg-[#3498ed]')
                            }
                            style={{ width: left.percent + '%' }}
                          />
                        </div>
                        {left.label}
                      </div>
                    </td>
                    <td className="text-right @min-[60rem]:pr-5">
                      <button
                        aria-label={'Revoke ' + l.file_name}
                        className="inline-flex min-h-10 items-center gap-1.5 font-extrabold text-[#c52d40] hover:underline max-md:min-h-11 dark:text-rose-400"
                        onClick={() => setSelected(l)}
                      >
                        <IconLinkOff size={17} />
                        Revoke
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {target && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) close()
          }}
        >
          <DialogContent
            showCloseButton={!revoke.isPending}
            className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[588px] gap-0 overflow-y-auto rounded-[20px] border-[#dfe8f2] p-0 font-nunito text-[15px] font-semibold text-[#14243d] shadow-xl sm:rounded-[20px] dark:border-border dark:text-foreground"
          >
            <div className="p-5 sm:p-7">
              <DialogTitle className="pr-6 text-2xl font-black tracking-tight">
                Revoke public link?
              </DialogTitle>
              <DialogDescription className="mt-3 text-[15px] leading-[23px] text-[#465f7c] dark:text-muted-foreground">
                Anyone using this link will lose access immediately. People who already have access
                through Google Drive can still open the file.
              </DialogDescription>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-[#f6f9fc] p-4 dark:bg-muted">
                <FileName name={target.file_name} />
                <span className="text-sm font-bold text-amber-800 dark:text-amber-300">
                  Expires in {timeLeft(target.created_at, target.expires_at, now).label}
                </span>
              </div>
              {revoke.isError && (
                <p role="alert" className="mt-3 text-destructive">
                  Could not revoke link. Try again.
                </p>
              )}
            </div>
            <footer className="flex flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] p-5 sm:px-7 dark:bg-muted [&_button]:h-[42px] [&_button]:rounded-full [&_button]:px-[18px] [&_button]:font-extrabold [&_button]:shadow-none">
              <Button variant="outline" disabled={revoke.isPending} onClick={close}>
                Cancel
              </Button>
              <Button
                disabled={revoke.isPending}
                className="bg-[#bd3144] text-white hover:bg-[#a42234]"
                onClick={() =>
                  revoke.mutate(target, {
                    onSuccess: () => {
                      setSelected(undefined)
                      setRevoked(target.file_name)
                    },
                  })
                }
              >
                {revoke.isPending ? (
                  <BusyLabel>Revoking…</BusyLabel>
                ) : (
                  <>
                    <IconLinkOff />
                    Revoke link
                  </>
                )}
              </Button>
            </footer>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
