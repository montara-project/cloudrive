import { createFileRoute } from '@tanstack/react-router'

import OrganizationDetailContent from '@/components/block/organizations/detail-content'

function OrganizationDetailPage() {
  const { orgId } = Route.useParams()
  return <OrganizationDetailContent orgId={orgId} />
}

export const Route = createFileRoute('/(dashboard)/organizations/$orgId')({
  head: () => ({ meta: [{ title: 'Organization | Cloudrive' }] }),
  component: OrganizationDetailPage,
})
