import { Button } from '@cloudrive/shared/ui'
import { IconDoor } from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'

import { useSession } from '@/hooks/use-session'
import { useStorageUsage } from '@/hooks/use-storage-usage'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { authClient } from '@/lib/auth/client'

import { DoorCards } from './security-cards'
import { DoorsDiagram } from './security-diagram'
import { SessionsAlerts } from './security-sessions'

/**
 * Settings — Security (Redesign): two doors between a sign-in and the files.
 * The board mirrors the Pen frame — diagram, password + 2FA cards, sessions
 * and alerts — but only the password door has a backend today: changing it
 * goes through Authula's emailed reset link (request-password-reset), the
 * only password flow the API exposes. 2FA, session listing/revocation and
 * alert preferences have no endpoints yet, so those surfaces state that
 * plainly instead of faking a save.
 */
export default function SecurityContent() {
  const { data: session, isLoading } = useSession()
  const user = session?.user
  const { wsId } = useWorkspaceContext()
  const { accounts, isLoading: accountsLoading, providerById } = useStorageUsage(wsId || undefined)
  const [sent, setSent] = useState(false)

  const requestReset = useMutation({
    mutationFn: async (email: string) => {
      const { error } = await authClient.requestPasswordReset({ email })
      if (error) throw error
    },
    onSuccess: () => {
      setSent(true)
      toast.success('Reset link sent — check your inbox')
    },
    onError: () => toast.error('Could not send the reset link. Try again.'),
  })

  const handleSendLink = () => {
    if (!user?.email || requestReset.isPending) return
    requestReset.mutate(user.email)
  }

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-5 pt-6 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Account&nbsp;&nbsp;/&nbsp;&nbsp;Security
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Security
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            Password, two-factor authentication and active sessions. Two doors stand between a
            sign-in and your files.
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#fde4a8] bg-[#fffbeb] px-3.5 py-2 text-[12.5px] font-bold text-[#92400e] dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
          <IconDoor className="size-3.5" aria-hidden="true" />1 of 2 doors locked
        </span>
      </header>

      {isLoading && !user ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center">
          <span className="inline-block size-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : !user ? (
        <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
          Could not load your security settings.
        </div>
      ) : (
        <>
          <DoorsDiagram
            accounts={accounts}
            accountsLoading={isLoading || accountsLoading}
            providerById={providerById}
          />
          <DoorCards
            user={user}
            sent={sent}
            sending={requestReset.isPending}
            onSendLink={handleSendLink}
          />
          <SessionsAlerts user={user} />

          <footer className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 text-[12.5px] leading-relaxed text-muted-foreground">
              A new password takes effect from the reset link. You&apos;ll confirm it&apos;s you
              before the change is saved.
            </p>
            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                variant="outline"
                className="h-10 rounded-full px-[18px] text-sm font-semibold"
                onClick={() => setSent(false)}
              >
                Cancel
              </Button>
              <Button
                className="h-10 rounded-full bg-primary px-[18px] text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-100 disabled:[background:#0078d4] dark:[background:#28a8ea]"
                disabled
              >
                Save security
              </Button>
            </div>
          </footer>
        </>
      )}
    </div>
  )
}
