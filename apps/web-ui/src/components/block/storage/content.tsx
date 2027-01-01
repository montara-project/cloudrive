import { useState } from 'react'

import { PageEmpty, PageLoading } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { ConnectionDialog } from './connection-dialog'
import { Directory } from './directory'
import { useOAuthCallbackToast } from './use-oauth-callback-toast'

export default function StorageContent() {
  const [openAdd, setOpenAdd] = useState(false)
  useOAuthCallbackToast()
  const { wsId, orgId, isLoading } = useWorkspaceContext()
  const user = useSession().data?.user.id
  if (!wsId || !user)
    return isLoading || !user ? (
      <PageLoading label="Loading accounts…" />
    ) : (
      <PageEmpty message="Select a workspace to manage accounts." />
    )
  return (
    <>
      <Directory
        key={JSON.stringify([orgId, wsId, user])}
        ws={wsId}
        org={orgId}
        user={user}
        connect={() => setOpenAdd(true)}
      />
      {openAdd && <ConnectionDialog key={wsId} wsId={wsId} onDismiss={() => setOpenAdd(false)} />}
    </>
  )
}
