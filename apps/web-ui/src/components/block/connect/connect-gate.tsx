import { axiosErrorMessage } from '@cloudrive/shared/lib'
import { Button } from '@cloudrive/shared/ui'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import SessionLoading, { SESSION_UNREACHABLE } from '@/components/block/auth/session-loading'
import { useSession } from '@/hooks/use-session'
import { queries } from '@/lib/api/queries'
import {
  clearConnectRequest,
  parseConnectRequest,
  saveConnectRequest,
  type ConnectRequest,
} from '@/lib/connect-request'

import { ConnectCard, outlineAction } from './connect-card'
import ConnectConsent from './connect-consent'

/** Landing page of another app that asks for a bucket. See docs/connect.md. */
export default function ConnectGate() {
  const [request] = useState(() => parseConnectRequest(window.location.search))
  if (!request) {
    return <ConnectProblem message="The link is incomplete. Start again from the app." />
  }
  return <ConnectSession request={request} />
}

function ConnectSession({ request }: { request: ConnectRequest }) {
  const navigate = useNavigate()
  const { data: session, isError } = useSession()
  const isSignedIn = !!session
  const isSignedOut = session === null

  useEffect(() => {
    if (isSignedIn) clearConnectRequest()
  }, [isSignedIn])

  useEffect(() => {
    if (!isSignedOut) return
    saveConnectRequest(request)
    void navigate({ to: '/sign-in', replace: true })
  }, [isSignedOut, request, navigate])

  const app = useQuery(queries.connect.app(request.clientId, request.redirectUri, isSignedIn))

  if (!session) return <SessionLoading message={isError ? SESSION_UNREACHABLE : undefined} />
  if (app.isError) return <ConnectProblem message={axiosErrorMessage(app.error)} />
  if (!app.data) return <SessionLoading message="Checking the app…" />
  return <ConnectConsent request={request} app={app.data} email={session.user.email} />
}

// Never links back to the app: its address is not verified here.
function ConnectProblem({ message }: { message: string }) {
  return (
    <ConnectCard title="This app cannot connect">
      <p role="alert">{message}</p>
      <Button asChild variant="outline" className={outlineAction}>
        <Link to="/dashboard">Open Cloudrive</Link>
      </Button>
    </ConnectCard>
  )
}
