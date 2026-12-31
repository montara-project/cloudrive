import { cn } from '@cloudrive/shared/lib'
import { CircleCheck, TriangleAlert } from 'lucide-react'
export function StorageStatus({ status, count }: { status: string; count?: number }) {
  const active = status === 'active'
  const Icon = active ? CircleCheck : TriangleAlert
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[13px] leading-[18px] font-extrabold',
        active
          ? 'bg-[#e7f8ef] text-[#00784a] dark:bg-green-950 dark:text-green-300'
          : 'bg-[#fff5df] text-[#995100] dark:bg-amber-950 dark:text-amber-300',
        !count && 'capitalize'
      )}
    >
      <Icon size={14} className="shrink-0 max-sm:hidden" />
      {count && count + ' '}
      {status.replace('_', ' ')}
    </span>
  )
}
