import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { useQueryState } from 'nuqs'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import BucketsTab from './buckets-tab'
import CredentialsTab from './credentials-tab'

export default function S3Content() {
  const { workspace, wsId } = useWorkspaceContext()
  // The active tab lives in `?view=` so the Recent / Starred / Shared listings
  // can link a row straight to the bucket it lives in instead of dropping the
  // user on the credentials tab.
  const [view, setView] = useQueryState('view')

  if (!wsId) {
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        Pick a workspace in the sidebar to manage the S3 gateway.
      </p>
    )
  }

  const scope = workspace ? `for ${workspace.name}` : 'for the selected workspace'

  return (
    <Tabs
      value={view === 'buckets' ? 'buckets' : 'credentials'}
      onValueChange={(value) => setView(value === 'credentials' ? null : value)}
    >
      <TabsList className="mb-4">
        <TabsTrigger value="credentials">Credentials</TabsTrigger>
        <TabsTrigger value="buckets">Buckets</TabsTrigger>
      </TabsList>
      <TabsContent value="credentials">
        <CredentialsTab wsId={wsId} description={`S3-compatible credentials ${scope}.`} />
      </TabsContent>
      <TabsContent value="buckets">
        <BucketsTab wsId={wsId} description={`Virtual buckets ${scope}.`} />
      </TabsContent>
    </Tabs>
  )
}
