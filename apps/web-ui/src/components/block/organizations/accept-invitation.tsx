import { CloudriveLogo } from '@cloudrive/shared/block'
import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'

import { useSession } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'

const primary =
  'h-11 sm:h-[42px] w-full rounded-full bg-[#0078D4] px-5 font-extrabold whitespace-normal text-white shadow-none hover:bg-[#0068ba]'
const outline =
  'h-11 sm:h-[42px] w-full rounded-full border-border px-5 font-extrabold whitespace-normal shadow-none'

export default function AcceptInvitation() {
  const token = useLocation({ select: (location) => location.hash })
  const session = useSession()
  const accept = useMutation(queries.organizations.invitations.accept())
  return (
    <main className="bg-finegrid grid min-h-svh place-items-center bg-[#f2f6fa] p-3 font-nunito sm:p-6 dark:bg-background">
      <section className="flex w-full max-w-md min-w-0 flex-col gap-4 wrap-anywhere rounded-[20px] bg-white p-5 ring-1 ring-border ring-inset sm:p-8 dark:bg-card">
        <div className="flex flex-col items-center gap-[10px] text-center">
          <CloudriveLogo size="lg" className="max-w-full flex-wrap justify-center" />
          <p className="text-[15px] leading-[22px] font-semibold text-muted-foreground">
            All your clouds. One drive.
          </p>
        </div>
        <h1 className="text-2xl font-black tracking-tight sm:text-[28px]">
          Organization invitation
        </h1>
        {!/^[a-f0-9]{64}$/.test(token) ? (
          <p>Open the complete invitation link.</p>
        ) : session.isPending ? (
          <BusyLabel>Checking your session…</BusyLabel>
        ) : !session.data ? (
          <>
            <p>Sign in with the invited email address in a new tab, then return here to accept.</p>
            <Button asChild className={primary}>
              <a href="/sign-in" target="_blank" rel="noreferrer">
                Sign in
              </a>
            </Button>
            <Button variant="outline" className={outline} onClick={() => void session.refetch()}>
              Check sign-in
            </Button>
          </>
        ) : accept.isSuccess ? (
          <>
            <p>
              {accept.data.data.workspace_name
                ? 'You joined the organization and the ' +
                  accept.data.data.workspace_name +
                  ' workspace' +
                  (accept.data.data.workspace_role
                    ? ' as ' + accept.data.data.workspace_role
                    : '') +
                  '.'
                : 'You joined the organization.'}
            </p>
            <Button asChild className={primary}>
              <Link to="/organizations/$orgId" params={{ orgId: accept.data.data.organization_id }}>
                View organization
              </Link>
            </Button>
          </>
        ) : (
          <>
            <p>Join the organization as {session.data.user.email}?</p>
            {accept.isError && <p role="alert">{axiosErrorMessage(accept.error)}</p>}
            <Button
              className={primary}
              disabled={accept.isPending}
              onClick={() => accept.mutate(token)}
            >
              {accept.isPending ? <BusyLabel>Accepting…</BusyLabel> : 'Accept invitation'}
            </Button>
          </>
        )}
      </section>
    </main>
  )
}
