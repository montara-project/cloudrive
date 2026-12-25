import { Button } from '@cloudrive/shared/ui'
import { IconDeviceMobile, IconShieldCheck } from '@tabler/icons-react'

import { SecurityCard, SecurityKey } from './security-parts'

export function SessionsAlerts({ user }: { user: { email: string } }) {
  return (
    <>
      {/* Sessions + alerts */}
      <div className="grid gap-5 lg:grid-cols-[1fr_400px]">
        <SecurityCard>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <SecurityKey>ALREADY INSIDE</SecurityKey>
              <h3 className="font-nunito text-[17px] font-bold">Active sessions</h3>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                Devices signed in with this account. They don&apos;t pass the doors again until they
                sign out.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-[34px] shrink-0 rounded-full px-3 text-[12.5px] font-bold text-[#c02626] opacity-60 hover:text-[#c02626]"
              disabled
            >
              Sign out other devices
            </Button>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-[#b9dbf5] bg-[#f3f9fe] p-3.5 dark:border-primary/40 dark:bg-primary/10">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-primary">
              <IconDeviceMobile className="size-[18px] text-white" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-bold">This browser</p>
              <p className="truncate text-[11.5px] text-muted-foreground">
                Signed in as {user.email} · active now
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11.5px] font-bold text-primary">
              This device
            </span>
          </div>
          <p className="flex items-start gap-2 text-[12px] leading-relaxed text-muted-foreground">
            <IconShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Listing and signing out your other devices needs a sessions endpoint the API
            doesn&apos;t expose yet.
          </p>
        </SecurityCard>

        <SecurityCard>
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <SecurityKey>THE BELL</SecurityKey>
              <h3 className="font-nunito text-[17px] font-bold">Security alerts</h3>
              <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                Email me about new sign-ins and password changes.
              </p>
            </div>
            <span
              className="relative mt-1 h-5 w-9 shrink-0 rounded-full bg-muted"
              role="img"
              aria-label="Alerts not available yet"
            >
              <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-xs" />
            </span>
          </div>
          <div className="rounded-xl border border-border bg-muted/40 p-3.5 opacity-80">
            <p className="font-geist-mono text-[10.5px] text-muted-foreground">
              security@cloudrive.app → {user.email}
            </p>
            <p className="mt-1 text-[13px] font-bold">New sign-in: Cloudrive app on iPhone</p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
              Jakarta, ID · 9 Dec, 21:04. Not you? Change your password and sign out that device.
            </p>
          </div>
          <p className="text-[11.5px] leading-relaxed text-muted-foreground">
            Alert preferences aren&apos;t editable yet — new sign-in mail is sent by the server as
            events happen.
          </p>
        </SecurityCard>
      </div>
    </>
  )
}
