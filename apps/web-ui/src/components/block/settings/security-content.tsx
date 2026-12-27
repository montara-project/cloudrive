import { LoadingRows, BusyLabel, Button } from '@cloudrive/shared/ui'
import { useMutation, useQuery } from '@tanstack/react-query'

import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'
import { authClient } from '@/lib/auth/client'
import { getAuthProviders } from '@/lib/auth/email-auth'

import { ChangePassword } from './reset-password'

export default function SecurityContent() {
  const session = useSession()
  const providers = useQuery({ queryKey: ['auth/providers'], queryFn: getAuthProviders })
  const request = useMutation({
    mutationFn: async (email: string) => {
      const { error } = await authClient.requestPasswordReset({ email })
      if (error) throw error
    },
  })
  const user = session.data?.user
  return (
    <div className="flex max-w-2xl wrap-anywhere flex-col gap-5 pb-6">
      <PageHeader title="Security" />
      {session.isPending || providers.isPending ? (
        <LoadingRows label="Loading settings…" count={3} />
      ) : !user ? (
        <p>Could not load your session.</p>
      ) : (
        <>
          <p>This browser is signed in as {user.email}.</p>
          <section className="flex flex-col gap-4 rounded-2xl border bg-card p-3 sm:p-6">
            <h3 className="text-lg font-bold">Change password</h3>
            {providers.data?.password_reset ? (
              <>
                <p>
                  Request a one-time link for {user.email}. Open it or paste it here within one
                  hour.
                </p>
                <Button
                  autoHeight
                  className="py-1.5 whitespace-normal wrap-anywhere"
                  disabled={request.isPending}
                  onClick={() => request.mutate(user.email)}
                >
                  {request.isPending ? <BusyLabel>Requesting…</BusyLabel> : 'Request reset link'}
                </Button>
                {request.isError && <p role="alert">Could not request a reset link. Try again.</p>}
                {request.isSuccess && (
                  <p role="status">
                    Reset requested. Check your inbox if this account uses a password.
                  </p>
                )}
                <ChangePassword />
              </>
            ) : (
              <p>Email password reset is unavailable on this server.</p>
            )}
          </section>
          <p className="text-sm text-muted-foreground">
            Two-factor authentication, other device sessions and security alert settings are
            unavailable.
          </p>
        </>
      )}
    </div>
  )
}
