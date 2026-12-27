import { createFileRoute } from '@tanstack/react-router'

import AcceptInvitation from '@/components/block/organizations/accept-invitation'

export const Route = createFileRoute('/invite')({ component: AcceptInvitation })
