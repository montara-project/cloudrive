import { createFileRoute } from '@tanstack/react-router'

import ProfileContent from '@/components/block/settings/profile-content'

export const Route = createFileRoute('/(dashboard)/settings/account/profile')({
  head: () => ({ meta: [{ title: 'Profile | Settings | Cloudrive' }] }),
  component: ProfileContent,
})
