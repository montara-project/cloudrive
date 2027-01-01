import { createFileRoute, useLocation } from '@tanstack/react-router'

import { PublicDrop } from '@/components/block/share/public-drop'

export const Route = createFileRoute('/drop')({ component: DropPage })

function DropPage() {
  const token = useLocation({ select: (location) => location.hash })
  return <PublicDrop key={token} token={token} />
}
