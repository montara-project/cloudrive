import { useAppForm } from '@cloudrive/shared/hooks'
import { toastAxiosError } from '@cloudrive/shared/lib'
import { BusyLabel, Button } from '@cloudrive/shared/ui'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import type { Models } from '@/lib/api/models'

import { ConnectionDialog } from '@/components/block/storage/connection-dialog'
import { useOAuthCallbackToast } from '@/components/block/storage/use-oauth-callback-toast'
import { useAccountLinks } from '@/components/layout/use-account-links'
import { useGatewayAccess } from '@/hooks/use-gateway-access'
import { useSignOut } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'
import {
  clearConnectRequest,
  connectResultUrl,
  saveConnectRequest,
  type ConnectRequest,
} from '@/lib/connect-request'

import { AccountChoice } from './account-choice'
import { ConnectCard, outlineAction, primaryAction } from './connect-card'
import { ScopePicker } from './scope-picker'

type Props = { request: ConnectRequest; app: Models.ConnectApp; email: string }

export default function ConnectConsent({ request, app, email }: Props) {
  useOAuthCallbackToast()
  const scope = useWorkspaceContext()
  const { orgId, wsId } = scope
  const accounts = useAccountLinks(wsId)
  const members = useQuery(queries.organizations.members.all(orgId))
  const canManage = useGatewayAccess(orgId)
  const isRefused = members.isSuccess && !canManage
  const { signOut, isSigningOut } = useSignOut()
  const createWorkspace = useMutation(queries.connect.createWorkspace())
  const authorize = useMutation(queries.connect.authorize())
  const [isAdding, setIsAdding] = useState(false)

  const active = accounts.links
    .filter((account) => account.status === 'active')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  // The account connected last is the one the user came back with.
  const resolve = (chosen: string) => active.find(({ id }) => id === chosen) ?? active[0]
  const isLoading = scope.isLoading || accounts.loading

  const form = useAppForm({
    defaultValues: { accountId: '' },
    onSubmit: async ({ value }) => {
      const account = resolve(value.accountId)
      if (!account) return
      try {
        const code = await authorize.mutateAsync({
          client_id: request.clientId,
          redirect_uri: request.redirectUri,
          code_challenge: request.codeChallenge,
          workspace_id: wsId,
          storage_account_id: account.id,
        })
        leave({ code })
      } catch (error) {
        toastAxiosError(error)
      }
    },
  })

  function leave(outcome: { code: string } | { error: string }) {
    clearConnectRequest()
    window.location.assign(connectResultUrl(request, outcome))
  }

  async function addStorage() {
    try {
      if (!wsId) await createWorkspace.mutateAsync(orgId)
      // The dialog may leave for the provider, which returns to the dashboard.
      saveConnectRequest(request)
      setIsAdding(true)
    } catch (error) {
      toastAxiosError(error)
    }
  }

  function switchUser() {
    saveConnectRequest(request)
    void signOut()
  }

  return (
    <ConnectCard title={`Connect ${app.name} to your storage`}>
      <div className="text-sm text-muted-foreground">
        <p>Signed in as {email}</p>
        <button
          type="button"
          disabled={isSigningOut}
          onClick={switchUser}
          className="min-h-11 font-bold text-primary underline underline-offset-4 sm:min-h-0"
        >
          Use another account
        </button>
      </div>

      <ScopePicker {...scope} />

      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit()
        }}
      >
        {isLoading ? (
          <BusyLabel>Loading your storage…</BusyLabel>
        ) : (
          <form.Field name="accountId">
            {(field) => (
              <AccountChoice
                accounts={active}
                value={resolve(field.state.value)?.id ?? ''}
                onChange={field.handleChange}
              />
            )}
          </form.Field>
        )}
        {accounts.failed && <p role="alert">Your storage could not be loaded. Reload the page.</p>}

        <Button
          type="button"
          variant="outline"
          className="h-11 font-bold shadow-none"
          disabled={isLoading || isRefused || createWorkspace.isPending}
          onClick={() => void addStorage()}
        >
          <Plus aria-hidden />
          {active.length > 0 ? 'Connect another storage' : 'Connect a storage'}
        </Button>

        <p className="text-sm">
          {app.name} can read, add and delete files in the folder{' '}
          <strong>{app.folder.replace(/\/$/, '')}</strong>. It cannot open your other files. You can
          remove its access key in Settings, S3 Gateway.
        </p>
        {isRefused && (
          <p role="alert" className="text-sm text-destructive">
            Only an owner or admin of this organization can connect an app. Choose another
            organization or ask an admin.
          </p>
        )}

        <div className="flex flex-col gap-2.5">
          <Button
            type="submit"
            className={primaryAction}
            disabled={isLoading || !canManage || active.length === 0 || authorize.isPending}
          >
            {authorize.isPending ? <BusyLabel>Connecting…</BusyLabel> : 'Allow'}
          </Button>
          <Button
            type="button"
            variant="outline"
            className={outlineAction}
            onClick={() => leave({ error: 'access_denied' })}
          >
            Cancel
          </Button>
        </div>
      </form>

      {isAdding && wsId && (
        <ConnectionDialog key={wsId} wsId={wsId} onDismiss={() => setIsAdding(false)} />
      )}
    </ConnectCard>
  )
}
