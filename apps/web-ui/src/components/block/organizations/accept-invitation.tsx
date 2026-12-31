import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'

export default function AcceptInvitation() {
  const token = useLocation({ select: (location) => location.hash })
  const session = useSession()
  const accept = useMutation(queries.organizations.invitations.accept())
  return (
    <main className="mx-auto mt-12 flex max-w-md flex-col gap-4 wrap-anywhere rounded-xl border bg-card p-3 font-nunito sm:p-5">
      <PageHeader title="Organization invitation" />
      {!/^[a-f0-9]{64}$/.test(token) ? (
        <p>Open the complete invitation link.</p>
      ) : session.isPending ? (
        <BusyLabel>Checking your session…</BusyLabel>
      ) : !session.data ? (
        <>
          <p>Sign in with the invited email address in a new tab, then return here to accept.</p>
          <Button asChild>
            <a href="/sign-in" target="_blank" rel="noreferrer">
              Sign in
            </a>
          </Button>
          <Button variant="outline" onClick={() => void session.refetch()}>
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
                (accept.data.data.workspace_role ? ' as ' + accept.data.data.workspace_role : '') +
                '.'
              : 'You joined the organization.'}
          </p>
          <Button asChild>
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
            autoHeight
            className="py-1.5 whitespace-normal wrap-anywhere"
            disabled={accept.isPending}
            onClick={() => accept.mutate(token)}
          >
            {accept.isPending ? <BusyLabel>Accepting…</BusyLabel> : 'Accept invitation'}
          </Button>
        </>
      )}
    </main>
  )
}
