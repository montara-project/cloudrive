import { type ReactNode, useEffect, useId } from 'react'
import { toast } from 'sonner'

/** Shows an upload list as one toast. It stays until `finished`, then closes after a few seconds. */
export function UploadToast({
  label,
  finished,
  onClose,
  children,
}: {
  label: string
  finished: boolean
  onClose: () => void
  children: ReactNode
}) {
  const id = useId()
  // Runs on every render: the toaster lives outside this tree and measures only new content.
  // A `position` here would take this toast out of the stack, and others would cover it.
  useEffect(() => {
    toast.custom(
      () => (
        <section
          aria-label={label}
          className="w-full rounded-xl border bg-popover font-nunito text-sm text-popover-foreground shadow-lg min-[601px]:w-(--width)"
        >
          {children}
        </section>
      ),
      {
        id,
        dismissible: false,
        duration: finished ? 5000 : Infinity,
        onAutoClose: onClose,
      }
    )
  })
  useEffect(() => () => void toast.dismiss(id), [id])
  return null
}
