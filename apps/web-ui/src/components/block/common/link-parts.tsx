import { Button, Input } from '@cloudrive/shared/ui'
import { toast } from 'sonner'

export const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'

export function LinkLifetime({
  value,
  change,
  disabled,
}: {
  value: number
  change: (days: number) => void
  disabled?: boolean
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 font-bold">Expires after</legend>
      <div className="flex flex-wrap gap-2">
        {[1, 7, 30].map((n) => (
          <label key={n} className="cursor-pointer">
            <input
              type="radio"
              name="link-days"
              className="peer sr-only"
              checked={value === n}
              onChange={() => change(n)}
            />
            <span className="flex min-h-11 items-center rounded-full border border-border px-5 font-bold shadow-none peer-checked:border-[#0078D4] peer-checked:bg-[#0078D4] peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background dark:peer-checked:border-[#0078D4]">
              {n} {n === 1 ? 'day' : 'days'}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function CopyLink({ label, url }: { label: string; url: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Link copied')
    } catch {
      toast.error('Select and copy the link manually.')
    }
  }
  return (
    <>
      <Input
        className="h-11 border-border"
        aria-label={label}
        readOnly
        value={url}
        onFocus={(event) => event.target.select()}
      />
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button type="button" className={pillPrimary} onClick={copy}>
          Copy link
        </Button>
      </div>
    </>
  )
}
