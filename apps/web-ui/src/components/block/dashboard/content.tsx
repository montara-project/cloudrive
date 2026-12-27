import DataStorageCard from './data-storage-card'
import RecentFilesStrip from './recent-files-strip'
import WelcomeHeader from './welcome-header'

export default function DashboardContent() {
  return (
    <div className="flex min-w-0 flex-col gap-5 md:gap-6">
      <WelcomeHeader />
      <DataStorageCard />
      <RecentFilesStrip />
    </div>
  )
}
