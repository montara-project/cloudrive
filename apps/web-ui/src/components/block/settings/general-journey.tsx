import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cloudrive/shared/ui'
import {
  IconArrowDown,
  IconCopy,
  IconFileText,
  IconTrash,
  IconUpload,
  IconWifiOff,
} from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

import { PartBadge, SectionKey, ToggleRow } from './general-parts'

export function JourneyCard({
  draft,
  onChange,
  workspaces,
  workspace,
}: {
  draft: Models.GeneralPrefs
  onChange: (prefs: Models.GeneralPrefs) => void
  workspaces: Models.Workspace[]
  workspace?: Models.Workspace
}) {
  const destLabel = draft.upload_destination
    ? (workspaces.find(
        (w) => w.slug === draft.upload_destination || w.id === draft.upload_destination
      )?.name ?? draft.upload_destination)
    : `${workspace?.name ?? 'Current workspace'} / Inbox`
  const destValue = draft.upload_destination || workspace?.slug || workspace?.id || ''
  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
      <div className="flex flex-col gap-0.5">
        <p className="flex items-center gap-2">
          <PartBadge>PART 2</PartBadge>
          <span className="font-nunito text-[17px] font-bold">What happens to an upload</span>
        </p>
        <p className="text-[12.5px] text-muted-foreground">
          Follow Q4-board-deck.pdf from your desktop to the trash. Each stop is one setting, shown
          as it is now.
        </p>
      </div>

      <div className="relative mx-auto w-full max-w-[1192px]">
        <div className="relative h-14" aria-hidden="true">
          <span className="absolute top-1/2 right-0 left-0 h-[3px] -translate-y-1/2 rounded-full bg-primary" />
          {[
            { icon: IconUpload, left: '9.9%' },
            { icon: IconCopy, left: '35.4%' },
            { icon: IconWifiOff, left: '60.9%' },
            { icon: IconTrash, left: '86.4%' },
          ].map((stop, i) => (
            <span
              key={i}
              className="absolute top-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[2.5px] border-primary bg-white shadow-[0_3px_8px_rgba(0,120,212,0.2)] dark:bg-card"
              style={{ left: stop.left }}
            >
              <stop.icon className="size-[18px] text-primary" aria-hidden="true" />
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <StopColumn
          scene={
            <div className="flex flex-col gap-2">
              <FileChip name="Q4-board-deck.pdf" />
              <span className="flex items-center gap-1.5 pl-2 text-[12px] font-semibold text-primary">
                <IconArrowDown className="size-3.5" aria-hidden="true" />
                <span className="rounded-md bg-[#e3f0fb] px-2 py-1 text-[11.5px] text-[#0060ab]">
                  {destLabel}
                </span>
              </span>
            </div>
          }
          keyLabel="STOP 1"
          title={`Lands in ${destLabel}`}
          now="Default upload destination. New uploads land here unless you pick a folder."
          control={
            <Select
              value={destValue}
              onValueChange={(value) => onChange({ ...draft, upload_destination: value })}
            >
              <SelectTrigger
                aria-label="Default upload destination"
                className="h-[38px] w-full rounded-[9px] border-[#cbd5e1] bg-white text-[13px] font-semibold shadow-xs dark:bg-card"
              >
                <SelectValue placeholder="Inbox" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={workspace?.slug ?? workspace?.id ?? 'inbox'}>
                  {workspace?.name ?? 'Current workspace'} / Inbox
                </SelectItem>
                {workspaces
                  .filter((w) => w.slug !== workspace?.slug)
                  .map((w) => (
                    <SelectItem key={w.id} value={w.slug ?? w.id}>
                      {w.name} / Inbox
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          }
          offNote={
            <>
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-muted-foreground">
                ALSO →
              </span>{' '}
              No off state. You can still drop a file onto any folder.
            </>
          }
        />

        <StopColumn
          scene={
            <div className="flex flex-col gap-1.5">
              <FileChip name="Q4-board-deck.pdf" muted note="already here · 3 Dec" />
              <FileChip
                name={draft.auto_rename ? 'Q4-board-deck (1).pdf' : 'Q4-board-deck.pdf'}
                highlighted={draft.auto_rename}
              />
            </div>
          }
          keyLabel="STOP 2"
          title={
            draft.auto_rename ? 'Gets “(1)” instead of replacing' : 'Overwrites the 3 Dec version'
          }
          now={
            draft.auto_rename
              ? 'Inbox already has a Q4-board-deck.pdf from 3 Dec, so the new one is renamed.'
              : 'Inbox already has a Q4-board-deck.pdf from 3 Dec, so the new one replaces it.'
          }
          control={
            <ToggleRow
              label="Auto-rename duplicates"
              checked={draft.auto_rename}
              onCheckedChange={(value) => onChange({ ...draft, auto_rename: value })}
            />
          }
          offNote={
            <>
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-muted-foreground">
                OFF →
              </span>{' '}
              The new upload overwrites the 3 Dec version.
            </>
          }
        />

        <StopColumn
          scene={
            <div>
              <div className="relative h-[70px]" aria-hidden="true">
                <span className="absolute top-[30px] right-0 left-0 h-2 rounded-full bg-border" />
                <span className="absolute top-[30px] left-0 h-2 w-[62%] rounded-full bg-primary" />
                {draft.resume_uploads && (
                  <span className="absolute top-[30px] left-[65%] h-2 w-[17%] rounded-full bg-[#5aa7e6]" />
                )}
                {!draft.resume_uploads && (
                  <span className="absolute top-[6px] left-[58%] flex size-[26px] items-center justify-center rounded-md bg-[#fdecec]">
                    <IconWifiOff className="size-3 text-[#c02626]" aria-hidden="true" />
                  </span>
                )}
                <span className="absolute bottom-0 left-0 font-geist-mono text-[10.5px] text-muted-foreground">
                  0 MB
                </span>
                <span className="absolute bottom-0 left-1/2 -translate-x-1/2 font-geist-mono text-[10.5px] font-bold whitespace-nowrap">
                  {draft.resume_uploads ? '5.2 MB · 62%' : 'restarted · 0%'}
                </span>
                <span className="absolute right-0 bottom-0 font-geist-mono text-[10.5px] text-muted-foreground">
                  8.4 MB
                </span>
              </div>
            </div>
          }
          keyLabel="STOP 3"
          title={draft.resume_uploads ? 'Picks up at 62%' : 'Starts again from 0 MB'}
          now={
            draft.resume_uploads
              ? 'Wi-Fi dropped at 5.2 of 8.4 MB. When it came back, the upload carried on from there.'
              : 'Wi-Fi dropped at 5.2 of 8.4 MB. Without resume, the upload starts over.'
          }
          control={
            <ToggleRow
              label="Resume interrupted uploads"
              checked={draft.resume_uploads}
              onCheckedChange={(value) => onChange({ ...draft, resume_uploads: value })}
            />
          }
          offNote={
            <>
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-muted-foreground">
                OFF →
              </span>{' '}
              The upload starts again from 0 MB.
            </>
          }
        />

        <StopColumn
          scene={
            <div className="rounded-[10px] border border-border bg-white p-3 shadow-[0_4px_12px_rgba(15,23,43,0.12)] dark:bg-card">
              <p className="text-xs leading-snug font-bold">
                Move “Q4-board-deck (1).pdf” to Trash?
              </p>
              <p className="mt-2 flex justify-end gap-1.5">
                <span className="rounded-md border border-border px-2 py-1 text-[10.5px] font-semibold">
                  Cancel
                </span>
                <span className="rounded-md bg-[#c02626] px-2 py-1 text-[10.5px] font-bold text-white">
                  Move to Trash
                </span>
              </p>
              {!draft.confirm_delete && (
                <p className="mt-2 text-[10.5px] text-muted-foreground">
                  No dialog — deletes immediately.
                </p>
              )}
            </div>
          }
          keyLabel="STOP 4"
          title={draft.confirm_delete ? 'Asks before the trash' : 'Goes straight to Trash'}
          now={
            draft.confirm_delete
              ? 'Trash is one click from any file, so Cloudrive asks first.'
              : 'Files go straight to Trash, where you can restore them.'
          }
          control={
            <ToggleRow
              label="Confirm before deleting"
              checked={draft.confirm_delete}
              onCheckedChange={(value) => onChange({ ...draft, confirm_delete: value })}
            />
          }
          offNote={
            <>
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-muted-foreground">
                OFF →
              </span>{' '}
              Files go straight to Trash, where you can restore them.
            </>
          }
        />
      </div>
    </section>
  )
}

function FileChip({
  name,
  muted,
  note,
  highlighted,
}: {
  name: string
  muted?: boolean
  note?: string
  highlighted?: boolean
}) {
  return (
    <div>
      <span
        className={`inline-flex h-[30px] items-center gap-[7px] rounded-lg border px-2.5 text-xs font-semibold ${
          highlighted
            ? 'border-primary/60 bg-[#e3f0fb] text-[#0060ab]'
            : 'border-border bg-white text-foreground dark:bg-card'
        } ${muted ? 'opacity-60' : ''}`}
      >
        <IconFileText className="size-[13px] text-[#c02626]" aria-hidden="true" />
        <span className="truncate">{name}</span>
      </span>
      {note && <span className="mt-1 block pl-1 text-[10.5px] text-muted-foreground">{note}</span>}
    </div>
  )
}

function StopColumn({
  scene,
  keyLabel,
  title,
  now,
  control,
  offNote,
}: {
  scene: React.ReactNode
  keyLabel: string
  title: string
  now: string
  control: React.ReactNode
  offNote: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex h-[132px] flex-col justify-center gap-2 rounded-xl border border-border/70 bg-[#f8fafc] p-3.5 dark:bg-muted/30">
        {scene}
      </div>
      <div className="flex flex-col gap-[3px]">
        <SectionKey className="text-primary">{keyLabel}</SectionKey>
        <p className="font-nunito text-sm leading-snug font-bold">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{now}</p>
      </div>
      {control}
      <p className="text-[11.5px] leading-relaxed text-muted-foreground">{offNote}</p>
    </div>
  )
}
