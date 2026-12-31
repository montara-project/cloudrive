import { createFileRoute } from '@tanstack/react-router'

import NotificationsContent from '@/components/block/settings/notifications-content'

export const Route = createFileRoute('/(dashboard)/settings/account/notifications')({
  head: () => ({ meta: [{ title: 'Notifications | Settings | Cloudrive' }] }),
  component: NotificationsContent,
})
