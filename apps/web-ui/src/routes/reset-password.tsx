import { createFileRoute } from '@tanstack/react-router'

import ResetPassword from '@/components/block/settings/reset-password'

export const Route = createFileRoute('/reset-password')({ component: ResetPassword })
