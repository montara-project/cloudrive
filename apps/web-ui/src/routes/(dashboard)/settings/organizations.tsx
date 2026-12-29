import { createFileRoute, useSearch } from '@tanstack/react-router'

import OrganizationContent from '@/components/block/organizations/content'
import OrganizationsBoard from '@/components/block/settings/organizations-board'

export const Route = createFileRoute('/(dashboard)/settings/organizations')({
  head: () => ({ meta: [{ title: 'Organizations | Settings | Cloudrive' }] }),
  component: OrganizationsSettingsPage,
})

function OrganizationsSettingsPage() {
  const { view } = useSearch({ strict: false })
  return view === 'list' ? <OrganizationContent /> : <OrganizationsBoard />
}
