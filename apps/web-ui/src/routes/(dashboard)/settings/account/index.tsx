import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/(dashboard)/settings/account/')({
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/settings/account/profile', search, replace: true })
  },
})
