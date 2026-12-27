import { createFileRoute } from '@tanstack/react-router'

import DriveContent from '@/components/block/drive/content'
import { GoogleBrowser } from '@/components/block/drive/google-browser'

export const Route = createFileRoute('/(dashboard)/drive/')({
  head: () => ({ meta: [{ title: 'All Files | Cloudrive' }] }),
  component: () => (
    <GoogleBrowser>
      <DriveContent />
    </GoogleBrowser>
  ),
})
