import { createFileRoute, useLocation } from '@tanstack/react-router'

import { PublicDownload } from '@/components/block/share/public-download'

export const Route = createFileRoute('/share')({ component: SharePage })

function SharePage() {
  const token = useLocation({ select: (location) => location.hash })
  return <PublicDownload key={token} token={token} />
}
