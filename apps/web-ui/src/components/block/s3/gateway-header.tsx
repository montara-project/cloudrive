import { IconFolders, IconKey } from '@tabler/icons-react'
import { useQueryState } from 'nuqs'

const tabs = [
  { label: 'Credentials', value: null, icon: IconKey },
  { label: 'Buckets', value: 'buckets', icon: IconFolders },
]

export default function GatewayHeader({ workspace }: { workspace: string }) {
  const [view, setView] = useQueryState('view')
  const active = view === 'buckets' ? view : null
  return (
    <header className="mb-[26px]">
      <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
        S3 Gateway
      </h1>
      <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
        Connect S3 clients to files in {workspace}.
      </p>
      <nav aria-label="S3 Gateway" className="mt-5 flex gap-8 border-b font-extrabold">
        {tabs.map(({ label, value, icon: Icon }) => (
          <button
            key={label}
            type="button"
            aria-current={active === value ? 'page' : undefined}
            onClick={() => void setView(value)}
            className="-mb-px flex h-[47px] cursor-pointer items-center gap-2 border-b-2 border-transparent text-muted-foreground hover:text-[#006dc5] aria-[current=page]:border-[#0078d4] aria-[current=page]:text-[#006dc5] dark:hover:text-[#9addff] dark:aria-[current=page]:text-[#9addff]"
          >
            <Icon size={17} aria-hidden />
            {label}
          </button>
        ))}
      </nav>
    </header>
  )
}
