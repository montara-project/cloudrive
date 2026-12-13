import { Button } from '@cloudrive/shared/ui'
import {
  IconCloud,
  IconDatabase,
  IconDownload,
  IconFileText,
  IconFolder,
  IconKey,
  IconListDetails,
  IconShieldCheck,
  IconUser,
} from '@tabler/icons-react'
import { toast } from 'sonner'

const HELD_ITEMS = [
  {
    icon: IconUser,
    title: 'Profile & sign-in',
    detail: 'Name, email, photo, 2FA settings',
    size: '41 KB',
  },
  {
    icon: IconFolder,
    title: 'Workspace memberships',
    detail: '3 workspaces, roles and join dates',
    size: '6 KB',
  },
  {
    icon: IconDatabase,
    title: 'Storage account credentials',
    detail: '4 accounts · AES-256-GCM, exported as names only',
    size: '—',
  },
  {
    icon: IconCloud,
    title: 'Bucket mappings',
    detail: '4 buckets → account + prefix',
    size: '3 KB',
  },
  {
    icon: IconKey,
    title: 'S3 access keys',
    detail: '2 keys · IDs and dates, never secrets',
    size: '2 KB',
  },
  {
    icon: IconListDetails,
    title: 'Activity log',
    detail: '1,312 events · kept 90 days',
    size: '2.2 MB',
  },
]

const PROVIDERS = [
  { name: 'Google Drive', usage: '6.0 GB', cls: 'bg-[#1a73e8]' },
  { name: 'Dropbox', usage: '1.31 TB', cls: 'bg-[#9b7bff]' },
  { name: 'OneDrive', usage: '25.0 GB', cls: 'bg-[#f0a90e]' },
  { name: 'Backblaze B2', usage: '31.0 GB', cls: 'bg-[#22b07d]' },
]

function unavailable(action: string) {
  toast.info('Not available yet', {
    description: `${action} will work once the export service ships. This panel is the design specimen.`,
  })
}

/**
 * Data inventory (Pen `Data Inventory`): what Cloudrive holds (left, with
 * the export button that has no service yet) vs never-held providers
 * (right, green). Provider rows stay specimen — real quotas come from the
 * storage queries, not this panel.
 */
export function DataInventory() {
  return (
    <section
      aria-label="What Cloudrive keeps about you"
      className="flex flex-wrap overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-nunito text-[17px] font-bold text-foreground">
              What Cloudrive keeps about you
            </h3>
            <p className="text-[12.5px] text-muted-foreground">
              All of it is in your export. Secrets are left out.
            </p>
          </div>
          <Button
            size="sm"
            className="h-9 shrink-0 rounded-lg px-3.5 text-[13px] font-semibold"
            onClick={() => unavailable('Exporting your data')}
          >
            <IconDownload className="size-[14px]" aria-hidden="true" />
            Export my data · .zip, 2.3 MB
          </Button>
        </div>
        {HELD_ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.title}
              className="flex items-center gap-3 border-b border-border/60 py-[9px] last:border-b-0"
            >
              <span className="flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold text-foreground">
                  {item.title}
                </span>
                <span className="block text-[12px] text-muted-foreground">{item.detail}</span>
              </span>
              <span className="shrink-0 font-geist-mono text-[12px] text-muted-foreground">
                {item.size}
              </span>
            </div>
          )
        })}
      </div>

      <div className="flex w-full max-w-[420px] flex-col gap-3.5 bg-[#f6fbf8] p-6 dark:bg-emerald-950/20 max-lg:max-w-none">
        <p className="flex w-fit items-center gap-1.5 rounded-md bg-[#e8f7ef] px-2.5 py-1 text-[12px] font-bold text-[#0f8a55]">
          <IconShieldCheck className="size-[13px]" aria-hidden="true" />
          Never held by Cloudrive
        </p>
        <h3 className="text-[20px] leading-tight font-extrabold tracking-tight text-foreground">
          Your files stay where they are
        </h3>
        <p className="text-[13px] leading-relaxed text-foreground/80">
          Cloudrive streams files between you and each provider. It never stores a copy, so there
          are no files to export or delete here.
        </p>
        <div className="flex flex-col gap-2">
          {PROVIDERS.map((p) => (
            <div
              key={p.name}
              className="flex items-center gap-2.5 rounded-lg bg-card px-2.5 py-[7px] shadow-xs"
            >
              <span
                className={`flex size-[22px] shrink-0 items-center justify-center rounded-md text-white ${p.cls}`}
              >
                <IconFileText className="size-3" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">
                {p.name}
              </span>
              <span className="shrink-0 text-[12px] text-muted-foreground">{p.usage}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
