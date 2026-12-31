import type { ReactNode } from 'react'

import {
  IconCloudUpload,
  IconCopy,
  IconFileText,
  IconFiles,
  IconFolderOpen,
  IconTrash,
  type Icon,
} from '@tabler/icons-react'

import type { GeneralPrefs } from '@/lib/api/models/user'

import {
  formatSpecimenDate,
  formatSpecimenTime,
  MODIFIED_WORD,
  SPECIMEN_DATE,
} from './general-parts'

function PreviewStep({
  icon: Icon,
  title,
  warning,
  children,
}: {
  icon: Icon
  title: string
  warning?: boolean
  children: ReactNode
}) {
  return (
    <li className="relative flex gap-3.5 pb-7 last:pb-0 before:absolute before:left-4 before:top-8 before:bottom-0 before:border-l-2 before:border-[#d2e6ff] dark:before:border-slate-700 last:before:hidden">
      <span
        className={
          'grid size-[34px] shrink-0 place-items-center rounded-full ' +
          (warning
            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
            : 'bg-[#e6f3ff] text-[#0078d4] dark:bg-sky-950 dark:text-sky-300')
        }
      >
        <Icon aria-hidden className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1 pt-1 space-y-1 text-[14.5px] leading-[21px] text-muted-foreground">
        <h3
          className={
            'text-[15.5px] font-extrabold ' +
            (warning ? 'text-amber-800 dark:text-amber-300' : 'text-[#14243d] dark:text-foreground')
          }
        >
          {title}
        </h3>
        {children}
      </div>
    </li>
  )
}

export function FilePreview({ draft, destination }: { draft: GeneralPrefs; destination: string }) {
  const file = draft.auto_rename ? 'Q4-board-deck (1).pdf' : 'Q4-board-deck.pdf'
  return (
    <aside className="min-w-0 space-y-[19px]" aria-label="File preview">
      <h2>File preview</h2>
      <div className="overflow-hidden rounded-2xl border bg-background shadow-[0_6px_24px_#00375a0d]">
        <div className="bg-[#f6f9fd] dark:bg-muted/50 border-b p-[21px] space-y-4">
          <div className="flex items-center gap-3.5">
            <span className="grid h-[46px] w-[42px] place-items-center shrink-0 bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-300 rounded-[10px]">
              <IconFileText className="size-6" aria-hidden />
            </span>
            <div>
              <h3 className="font-black text-base">Q4-board-deck.pdf</h3>
              <p className="text-sm text-muted-foreground">PDF document · 8.4 MB</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 justify-between items-center">
            <span className="text-muted-foreground text-sm">{MODIFIED_WORD[draft.language]}</span>
            <strong className="font-extrabold">
              {formatSpecimenDate(SPECIMEN_DATE, draft.date_format, draft.time_zone)}{' '}
              <span className="ml-1">{formatSpecimenTime(SPECIMEN_DATE, draft.time_zone)}</span>
            </strong>
          </div>
        </div>
        <ol className="p-[21px] pt-6 pb-12">
          <PreviewStep icon={IconFolderOpen} title="Upload destination">
            <p>{destination}</p>
          </PreviewStep>
          <PreviewStep
            icon={draft.auto_rename ? IconCopy : IconFiles}
            title={draft.auto_rename ? 'Duplicate renamed' : 'Existing file replaced'}
            warning={!draft.auto_rename}
          >
            <p>
              {draft.auto_rename
                ? 'The 3 Dec version stays in the folder.'
                : 'The upload replaces the 3 Dec version.'}
            </p>
            <p
              className={
                'font-extrabold ' +
                (draft.auto_rename ? 'text-[#0071cd] dark:text-sky-300' : 'text-foreground')
              }
            >
              {file}
            </p>
          </PreviewStep>
          <PreviewStep
            icon={IconCloudUpload}
            title={draft.resume_uploads ? 'Upload resumed' : 'Upload restarted'}
          >
            <p>Wi-Fi disconnected at 5.2 MB.</p>
            <div className="mt-3 h-1.5 rounded-full bg-[#dfe8f2] dark:bg-muted">
              <div
                className="h-full rounded-full bg-[#0078d4]"
                style={{ width: draft.resume_uploads ? '62%' : '0%' }}
              />
            </div>
            <div className="flex justify-between text-[13px] font-bold">
              <span>{draft.resume_uploads ? '5.2' : '0'} MB of 8.4 MB</span>
              <span className="text-[#0071cd] dark:text-sky-300">
                {draft.resume_uploads ? '62%' : '0%'}
              </span>
            </div>
          </PreviewStep>
          <PreviewStep
            icon={IconTrash}
            title={draft.confirm_delete ? 'Deletion confirmation' : 'Moved to Trash'}
          >
            <p>
              {draft.confirm_delete
                ? `Move “${file}” to Trash?`
                : `“${file}” goes straight to Trash.`}
            </p>
          </PreviewStep>
        </ol>
      </div>
    </aside>
  )
}
