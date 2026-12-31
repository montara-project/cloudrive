import { createFileRoute, useSearch } from '@tanstack/react-router'

import WorkspacesBoard from '@/components/block/settings/workspaces-board'
import WorkspaceContent from '@/components/block/workspaces/content'

export const Route = createFileRoute('/(dashboard)/settings/workspaces')({
  head: () => ({ meta: [{ title: 'Workspaces | Settings | Cloudrive' }] }),
  component: WorkspacesSettingsPage,
})

function WorkspacesSettingsPage() {
  const { view } = useSearch({ strict: false })
  return view === 'list' ? <WorkspaceContent /> : <WorkspacesBoard />
}
