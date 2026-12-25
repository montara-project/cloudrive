import {
  IconBellRinging,
  IconFolderLock,
  IconKey,
  IconLock,
  IconLockOpen,
  IconShieldCheck,
  IconUserQuestion,
} from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

import { AccountMarkColors, SidebarFileAccount } from './security-parts'

export function DoorsDiagram({
  accounts,
  accountsLoading,
  providerById,
}: {
  accounts: Models.StorageAccount[]
  accountsLoading: boolean
  providerById: Map<string, Models.Provider>
}) {
  return (
    <section className="@container bg-fine-grid-board overflow-hidden rounded-2xl border border-border p-4 sm:p-6">
      <div className="relative mx-auto hidden w-full max-w-[1192px] @min-[1080px]:block">
        <div className="relative aspect-[1192/330] w-full">
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 1192 330"
            fill="none"
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <path d="M366 60h92m218 0h92" stroke="#94a3b8" strokeWidth="3" />
            <path d="M754 70l46 18 0 214-46-12z" stroke="#cbd5e1" strokeWidth="1.5" />
            <path d="M262 140h110" stroke="#64748b" strokeWidth="2" strokeDasharray="5 5" />
            <path d="M262 230h662" stroke="#c02626" strokeWidth="2.5" />
            <path
              d="M914 223l10 7-10 7"
              stroke="#c02626"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          </svg>

          <div className="absolute top-0 left-[28.5%] flex w-[12.08%] -translate-x-1/2 flex-col items-center gap-0.5 text-center">
            <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-[#0f8a55]">
              DOOR 1 · LOCKED
            </span>
            <span className="text-[13.5px] font-bold">Password</span>
          </div>
          <div className="absolute top-0 left-[60.65%] flex w-[12.08%] -translate-x-1/2 flex-col items-center gap-0.5 text-center">
            <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-[#b45309]">
              DOOR 2 · OPEN
            </span>
            <span className="text-[13.5px] font-bold">Second step</span>
          </div>

          <div className="absolute top-[21.21%] left-[31.88%] flex h-[66.67%] w-[5.37%] items-center justify-center rounded-md border-[1.5px] border-[#94a3b8] bg-[linear-gradient(105deg,#b9c3d1,#d7dde6_45%,#aeb9c8)] shadow-[4px_6px_12px_rgba(15,23,43,0.15)]">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#0f172b]">
              <IconLock className="size-4 text-white" aria-hidden="true" />
            </span>
          </div>
          <div className="absolute top-[21.21%] left-[57.89%] h-[66.67%] w-[5.37%] rounded-md border-2 border-dashed border-[#f0a90e] bg-[#fff7e6]/40">
            <span className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#f0a90e] bg-[#fff7e6]">
              <IconLockOpen className="size-4 text-[#b45309]" aria-hidden="true" />
            </span>
          </div>

          <Visitor
            className="absolute top-[35.15%] left-0 w-[20.97%]"
            icon={<IconUserQuestion className="size-[17px]" aria-hidden="true" />}
            iconClassName="bg-[#64748b]"
            title="Someone guessing"
            sub="Tries common passwords"
          />
          <Visitor
            className="absolute top-[62.42%] left-0 w-[20.97%]"
            icon={<IconKey className="size-[17px]" aria-hidden="true" />}
            iconClassName="bg-[#c02626]"
            title="Someone with your password"
            sub="From a leak on another site"
          />

          <span className="absolute top-[38.48%] left-[28.52%] flex size-[26px] items-center justify-center rounded-full border-[1.5px] border-[#0f8a55] bg-[#e8f7ef]">
            <IconShieldCheck className="size-[13px] text-[#0f8a55]" aria-hidden="true" />
          </span>
          <span className="absolute top-[39.39%] left-[38.59%] rounded-full bg-[#e8f7ef] px-2 py-0.5 font-geist-mono text-[10.5px] font-bold whitespace-nowrap text-[#0f8a55]">
            STOPPED · strong password
          </span>
          <span className="absolute top-[65.76%] left-[33.39%] flex size-[26px] items-center justify-center rounded-full border-[1.5px] border-[#c02626] bg-[#fdecec]">
            <IconKey className="size-[13px] text-[#c02626]" aria-hidden="true" />
          </span>
          <span className="absolute top-[72.73%] left-[38.59%] rounded-full bg-[#fdecec] px-2 py-0.5 font-geist-mono text-[10.5px] font-bold whitespace-nowrap text-[#c02626]">
            GETS IN · nothing asks for a second step
          </span>

          <div className="absolute top-[21.21%] right-0 flex h-[66.67%] w-[21.98%] flex-col gap-2 rounded-xl border-[1.5px] border-[#cbd5e1] bg-white p-4 shadow-xs dark:bg-card">
            <div className="flex items-center gap-2">
              <IconFolderLock className="size-4 shrink-0" aria-hidden="true" />
              <p className="text-[13px] font-bold">What&apos;s behind the doors</p>
            </div>
            {accountsLoading ? (
              <p className="text-[11.5px] text-muted-foreground">Loading accounts…</p>
            ) : accounts.length === 0 ? (
              <p className="text-[11.5px] text-muted-foreground">No connected accounts yet.</p>
            ) : (
              accounts
                .slice(0, 4)
                .map((account, index) => (
                  <SidebarFileAccount
                    key={account.id}
                    color={AccountMarkColors[index % AccountMarkColors.length]}
                    name={providerById.get(account.provider_id)?.name ?? 'Storage account'}
                    sub={
                      account.account_email ?? account.display_name ?? account.external_account_id
                    }
                  />
                ))
            )}
            <p className="mt-auto font-geist-mono text-[10px] font-bold tracking-[0.8px] text-muted-foreground">
              {accounts.length} {accounts.length === 1 ? 'ACCOUNT' : 'ACCOUNTS'}
              {accounts.length > 0 ? ' · ' : ''}
              {accounts.length > 0 ? '' : ''}
            </p>
          </div>

          <p className="absolute top-[90.91%] left-[31.88%] flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-border bg-white px-2.5 py-1 text-[11.5px] font-semibold whitespace-nowrap text-[#0060ab] shadow-xs dark:bg-card">
            <IconBellRinging className="size-[13px] text-primary" aria-hidden="true" />
            Either way, you get an email about the new sign-in
          </p>
        </div>
      </div>

      {/* Narrow: same story as a plain list (diagram needs 1080px of room) */}
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4 @min-[1080px]:hidden">
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-bold text-[#0f8a55]">Door 1 · Password — locked.</span> Someone
          guessing common passwords is stopped.{' '}
          <span className="font-bold text-[#c02626]">Door 2 · Second step — open.</span> Someone
          with your password still gets in, because nothing asks for a second step.
        </p>
        <p className="text-[12.5px] text-muted-foreground">
          {accountsLoading
            ? 'Loading accounts…'
            : accounts.length > 0
              ? `${accounts.length} connected ${accounts.length === 1 ? 'account' : 'accounts'} sit behind the doors.`
              : 'No connected accounts yet.'}
        </p>
      </div>
    </section>
  )
}

function Visitor({
  className,
  icon,
  iconClassName,
  title,
  sub,
}: {
  className?: string
  icon: React.ReactNode
  iconClassName: string
  title: string
  sub: string
}) {
  return (
    <div className={`flex items-center gap-2.5 ${className ?? ''}`}>
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-full text-white ${iconClassName}`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="truncate text-[13px] font-bold">{title}</p>
        <p className="truncate text-[11.5px] text-muted-foreground">{sub}</p>
      </div>
    </div>
  )
}
