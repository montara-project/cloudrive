import { createFileRoute } from '@tanstack/react-router'

import WorkspaceDetailContent from '@/components/block/workspaces/detail-content'

function WorkspaceDetailPage() {
  const { wsId } = Route.useParams()
  return <WorkspaceDetailContent wsId={wsId} />
}

export const Route = createFileRoute('/(dashboard)/workspaces/$wsId')({
  head: () => ({ meta: [{ title: 'Workspace | Cloudrive' }] }),
  component: WorkspaceDetailPage,
})
