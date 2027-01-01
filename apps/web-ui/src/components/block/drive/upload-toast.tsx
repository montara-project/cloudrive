import { cn } from '@cloudrive/shared/lib'
import { Button, Progress } from '@cloudrive/shared/ui'
import {
  IconAlertTriangle,
  IconChevronDown,
  IconChevronUp,
  IconCircleCheck,
  IconCloudUpload,
} from '@tabler/icons-react'
import { type ReactNode, useEffect, useId } from 'react'
import { toast } from 'sonner'

import FileIcon from '../dashboard/file-icon'

export const uploadAction =
  'h-8 rounded-[10px] border-border px-3 text-[13px] font-bold shadow-none max-md:h-11'

/** Shows an upload list as one toast. It stays until `finished`, then closes after a few seconds. */
export function UploadToast({
  title,
  total,
  done,
  issues,
  hint,
  summary,
  finished,
  collapsed,
  onToggle,
  onClear,
  onClose,
  children,
}: {
  title: string
  total: number
  done: number
  issues: number
  /** Shown above the list while files are still uploading. */
  hint?: string
  /** Overall progress and bulk actions. Stays visible while the list is collapsed. */
  summary?: ReactNode
  finished: boolean
  collapsed: boolean
  onToggle: () => void
  /** Leave out while there is nothing to clear. */
  onClear?: () => void
  onClose: () => void
  children: ReactNode
}) {
  const id = useId()
  const Icon = issues ? IconAlertTriangle : finished ? IconCircleCheck : IconCloudUpload
  // Runs on every render: the toaster lives outside this tree and measures only new content.
  // A `position` here would take this toast out of the stack, and others would cover it.
  useEffect(() => {
    toast.custom(
      () => (
        <section
          aria-label={title}
          className="w-full rounded-[15px] border bg-background text-sm font-semibold text-foreground min-[601px]:w-(--width)"
        >
          <div className="flex items-center gap-3 px-4 py-3">
            <span
              className={cn(
                'grid size-[38px] shrink-0 place-items-center rounded-[10px]',
                issues
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : finished
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-primary/10 text-primary'
              )}
            >
              <Icon className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 wrap-anywhere">
              <h2 className="text-[15px] leading-5 font-extrabold">{title}</h2>
              <p className="text-[13px] text-muted-foreground tabular-nums">
                {finished
                  ? `${total} ${total === 1 ? 'file' : 'files'} finished`
                  : `${done} of ${total} finished`}
                {issues > 0 && ` · ${issues} ${issues === 1 ? 'needs' : 'need'} attention`}
              </p>
            </div>
            {onClear && (
              <Button
                variant="ghost"
                aria-label="Clear finished"
                title="Clear finished"
                className="h-8 rounded-[10px] px-2 text-[13px] font-extrabold text-primary max-md:h-11"
                onClick={onClear}
              >
                Clear
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Show files' : 'Hide files'}
              title={collapsed ? 'Show files' : 'Hide files'}
              className="-mr-1.5 size-8 shrink-0 rounded-[10px] text-muted-foreground max-md:size-11"
              onClick={onToggle}
            >
              {collapsed ? <IconChevronUp /> : <IconChevronDown />}
            </Button>
          </div>
          {summary}
          <div
            hidden={collapsed}
            className="scrollbar-seamless max-h-[35dvh] overflow-y-auto border-t"
          >
            {hint && <p className="border-b px-4 py-2 text-[13px] text-muted-foreground">{hint}</p>}
            <ul className="divide-y">{children}</ul>
          </div>
        </section>
      ),
      {
        id,
        dismissible: false,
        duration: finished ? 5000 : Infinity,
        onAutoClose: onClose,
      }
    )
  })
  useEffect(() => () => void toast.dismiss(id), [id])
  return null
}

const tones = {
  done: 'text-emerald-700 dark:text-emerald-300',
  warning: 'text-amber-800 dark:text-amber-300',
  error: 'text-destructive',
}

export function UploadRow({
  file,
  name = file.name,
  place,
  status,
  tone,
  progress,
  children,
  ...data
}: {
  file: File
  /** The stored name, when it differs from the chosen file. */
  name?: string
  place: ReactNode
  status: ReactNode
  tone?: keyof typeof tones
  /** Percent sent. Leave out to hide the bar. */
  progress?: number
  /** Buttons for this file. */
  children?: ReactNode
  'data-pool-upload'?: string
  'data-state'?: string
}) {
  return (
    <li {...data} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <FileIcon fileName={name} contentType={file.type} className="size-[30px] self-start" />
      <div className="min-w-0 flex-[1_1_10rem] wrap-anywhere">
        <p className="font-bold">{name}</p>
        <div className="text-[13px] text-muted-foreground">{place}</div>
        {progress !== undefined && (
          <Progress
            aria-label={file.name}
            value={progress}
            indicatorClassName="bg-[#3294e7]"
            className="my-1.5"
          />
        )}
        <p
          role="status"
          className={cn('text-[13px]', tone ? tones[tone] : 'text-muted-foreground')}
        >
          {status}
        </p>
      </div>
      {children && <div className="ml-auto flex flex-wrap justify-end gap-2">{children}</div>}
    </li>
  )
}
