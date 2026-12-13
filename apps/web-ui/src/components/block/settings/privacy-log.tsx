import { Button } from '@cloudrive/shared/ui'
import {
  IconArrowUpRight,
  IconBan,
  IconCheck,
  IconDownload,
  IconKey,
  IconLink,
  IconLogin,
  IconShieldExclamation,
  IconTrash,
} from '@tabler/icons-react'
import { toast } from 'sonner'

const LOG_ROWS = [
  {
    time: 'Today 09:12',
    icon: IconLogin,
    action: 'Signed in',
    detail: 'Chrome on macOS · Jakarta, ID',
    danger: false,
  },
  {
    time: 'Yesterday 16:40',
    icon: IconLink,
    action: 'Created a public link',
    detail: 'Q4-board-deck.pdf · expires 18 Dec',
    danger: false,
  },
  {
    time: '9 Dec 11:05',
    icon: IconDownload,
    action: 'Downloaded',
    detail: 'design-archive/2026/brand/hero@2x.png',
    danger: false,
  },
  {
    time: '8 Dec 21:33',
    icon: IconKey,
    action: 'Created access key',
    detail: 'laptop-sync · AKIA····9QXA',
    danger: false,
  },
  {
    time: '7 Dec 02:14',
    icon: IconShieldExclamation,
    action: 'Blocked sign-in',
    detail: 'Unknown device · Frankfurt, DE · wrong 2FA code',
    danger: true,
  },
]

const REMOVED = [
  'Your profile',
  '3 memberships',
  '2 access keys',
  '4 bucket mappings',
  'Credentials for 4 accounts',
]
const KEPT = [
  'Files in Google Drive',
  'Files in Dropbox',
  'Files in OneDrive',
  'Files in Backblaze B2',
]

function unavailable(action: string) {
  toast.info('Not available yet', {
    description: `${action} will work once that service ships. These panels are the design specimen.`,
  })
}

/**
 * Recent activity + Delete account (Pen `Log And Delete Row`). There is no
 * activity-log or account-deletion service yet: rows are the design
 * specimen, Export CSV / Open full log / This wasn't me / Transfer say so,
 * and Delete stays disabled behind its WS 1 ownership blocker.
 */
export function LogAndDelete() {
  return (
    <div className="flex flex-wrap items-start gap-5">
      <section
        aria-label="Recent activity"
        className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-2xl border border-border bg-card p-6 shadow-xs"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 pb-1.5">
          <div>
            <h3 className="font-nunito text-[17px] font-bold text-foreground">Recent activity</h3>
            <p className="text-[12.5px] text-muted-foreground">
              Sign-ins, shares, downloads and key changes · last 90 days
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-lg px-3.5 text-[13px] font-semibold"
              onClick={() => unavailable('Exporting the activity log')}
            >
              <IconDownload className="size-[14px]" aria-hidden="true" />
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-9 rounded-lg px-3.5 text-[13px] font-semibold"
              onClick={() => unavailable('Opening the full log')}
            >
              <IconArrowUpRight className="size-[14px]" aria-hidden="true" />
              Open full log
            </Button>
          </div>
        </div>
        {LOG_ROWS.map((row) => {
          const Icon = row.icon
          return (
            <div
              key={`${row.time}-${row.action}`}
              className={
                row.danger
                  ? 'flex items-center gap-3 rounded-lg bg-[#fff5f5] px-2 py-[9px] dark:bg-red-950/20'
                  : 'flex items-center gap-3 px-2 py-[9px]'
              }
            >
              <span className="w-[112px] shrink-0 font-geist-mono text-[11.5px] text-muted-foreground">
                {row.time}
              </span>
              <Icon
                className={
                  row.danger
                    ? 'size-[15px] shrink-0 text-[#c02626]'
                    : 'size-[15px] shrink-0 text-muted-foreground'
                }
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span
                  className={
                    row.danger
                      ? 'block text-[13.5px] font-semibold text-[#c02626]'
                      : 'block text-[13.5px] font-semibold text-foreground'
                  }
                >
                  {row.action}
                </span>
                <span className="block truncate text-[12px] text-muted-foreground">
                  {row.detail}
                </span>
              </span>
              {row.danger ? (
                <button
                  type="button"
                  onClick={() => unavailable('Reviewing a blocked sign-in')}
                  className="shrink-0 rounded-md border border-border bg-card px-[9px] py-[3px] text-[12px] font-semibold text-[#c02626] hover:bg-[#fdecec]"
                >
                  This wasn&apos;t me
                </button>
              ) : null}
            </div>
          )
        })}
      </section>

      <section
        aria-label="Delete account"
        className="flex w-full max-w-[460px] flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-xs max-lg:max-w-none"
      >
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-[#fdecec] text-[#c02626]">
            <IconTrash className="size-4" aria-hidden="true" />
          </span>
          <h3 className="font-nunito text-[17px] font-bold text-[#c02626]">Delete account</h3>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 rounded-xl bg-[#fff5f5] p-3 dark:bg-red-950/20">
            <p className="text-[12px] font-bold text-[#c02626]">Removed from Cloudrive</p>
            {REMOVED.map((label) => (
              <p key={label} className="flex items-center gap-1.5 text-[12px] text-foreground/80">
                <IconBan className="size-3 shrink-0 text-[#c02626]" aria-hidden="true" />
                {label}
              </p>
            ))}
          </div>
          <div className="flex flex-col gap-1.5 rounded-xl bg-[#f6fbf8] p-3 dark:bg-emerald-950/20">
            <p className="text-[12px] font-bold text-[#0f8a55]">Not touched</p>
            {KEPT.map((label) => (
              <p key={label} className="flex items-center gap-1.5 text-[12px] text-foreground/80">
                <IconCheck className="size-3 shrink-0 text-[#0f8a55]" aria-hidden="true" />
                {label}
              </p>
            ))}
          </div>
        </div>
        <p className="flex items-start gap-2.5 rounded-xl bg-[#fffbeb] p-3 text-[12.5px] font-semibold text-[#92400e]">
          <IconShieldExclamation
            className="mt-px size-[15px] shrink-0 text-[#b45309]"
            aria-hidden="true"
          />
          You own WS 1 (18 members). Transfer it before you can delete.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="h-9 rounded-lg px-3.5 text-[13px] font-semibold"
            onClick={() => unavailable('Transferring WS 1')}
          >
            Transfer WS 1
          </Button>
          <Button
            size="sm"
            disabled
            className="h-9 rounded-lg bg-[#fdecec] px-3.5 text-[13px] font-semibold text-[#e8a3a3]"
          >
            <IconTrash className="size-[14px]" aria-hidden="true" />
            Delete account
          </Button>
        </div>
      </section>
    </div>
  )
}
