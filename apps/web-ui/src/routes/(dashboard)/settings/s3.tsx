import { createFileRoute, useSearch } from '@tanstack/react-router'

import S3Content from '@/components/block/s3/content'
import S3GatewayContent from '@/components/block/settings/s3-content'

export const Route = createFileRoute('/(dashboard)/settings/s3')({
  head: () => ({ meta: [{ title: 'S3 Gateway | Settings | Cloudrive' }] }),
  component: S3SettingsPage,
})

function S3SettingsPage() {
  const { view } = useSearch({ strict: false })
  return view === 'buckets' ? <S3Content /> : <S3GatewayContent />
}
