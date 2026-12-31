import { CloudriveLogo } from '@cloudrive/shared/block'
import { cn } from '@cloudrive/shared/lib'
import { Spinner } from '@cloudrive/shared/ui'

export const SESSION_UNREACHABLE = 'Cannot reach Cloudrive. Trying again…'

type SessionLoadingProps = {
  /** What the app is doing right now, shown under the app name. */
  message?: string
  className?: string
}

/**
 * The one transition layer for every auth check.
 *
 * Rendered instead of — never on top of — the destination screen, so the user
 * sees a single full-screen state while the session is unknown: no sign-in form
 * that flashes away for an already-authenticated visitor, and no dashboard
 * chrome that gets replaced once the check resolves.
 */
export default function SessionLoading({
  message = 'Checking your session…',
  className,
}: SessionLoadingProps) {
  return (
    <div
      role="status"
      className={cn(
        'bg-background cloudrive-loading overflow-auto p-3 wrap-anywhere fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 duration-200',
        className
      )}
    >
      <div className="flex flex-col items-center gap-1 text-center">
        <div aria-hidden>
          <CloudriveLogo
            size="lg"
            className="max-w-full flex-wrap justify-center max-[22rem]:[&>span]:text-2xl"
          />
        </div>
        <p className="flex items-center justify-center gap-2 font-nunito text-sm font-semibold text-muted-foreground">
          <Spinner />
          {message}
        </p>
      </div>
    </div>
  )
}
