import { createFileRoute } from '@tanstack/react-router'

import ConnectGate from '@/components/block/connect/connect-gate'

export const Route = createFileRoute('/connect')({
  head: () => ({ meta: [{ title: 'Connect an app — Cloudrive' }] }),
  component: ConnectGate,
})
