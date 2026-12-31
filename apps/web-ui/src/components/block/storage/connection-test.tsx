import { cn } from '@cloudrive/shared/lib'
import { Button, BusyLabel } from '@cloudrive/shared/ui'
import { CircleCheck, PlugZap } from 'lucide-react'
import { useRef, useState } from 'react'

import type { TestFormValues, useStorageConnection } from './use-storage-connection'

type TestResult = { ok: boolean; message: string }

export function useConnectionTest(
  testConnection: ReturnType<typeof useStorageConnection>['testConnection']
) {
  const [result, setResult] = useState<TestResult | null>(null)
  const active = useRef<AbortController | null>(null)

  async function run({ brand, ...value }: TestFormValues & { brand: string }, success: string) {
    setResult(null)
    const controller = new AbortController()
    active.current = controller
    const failure = await testConnection(value, brand, controller.signal)
    // Closed (or superseded) while testing: drop the late result.
    if (active.current !== controller) return
    active.current = null
    setResult(failure ? { ok: false, message: failure } : { ok: true, message: success })
  }
  return {
    result,
    run,
    fail: (message: string) => setResult({ ok: false, message }),
    clear: () => setResult(null),
    cancel: () => {
      active.current?.abort()
      active.current = null
    },
  }
}

export function ConnectionTestStatus({ result }: { result: TestResult | null }) {
  return (
    <p
      role={result && !result.ok ? 'alert' : 'status'}
      aria-live="polite"
      className={cn(
        'shrink-0 text-sm font-semibold',
        result ? 'px-4 py-2.5 sm:px-7' : 'px-4 py-0 sm:px-7',
        result?.ok
          ? 'bg-[#EAF7EE] text-[#146C2E] dark:bg-emerald-500/10 dark:text-emerald-300'
          : result
            ? 'bg-[#FDECEC] text-destructive dark:bg-destructive/10'
            : ''
      )}
    >
      {result?.ok && <CircleCheck className="mr-1.5 inline size-4 -translate-y-px" aria-hidden />}
      {result?.message}
    </p>
  )
}

export function ConnectionTestButton({
  testing,
  disabled,
  onClick,
}: {
  testing: boolean
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      onClick={onClick}
      className="mr-auto h-11 rounded-full border-border px-[18px] font-bold shadow-none max-[479px]:basis-full sm:h-[42px] sm:text-[14.5px]"
    >
      {testing ? (
        <BusyLabel>Testing…</BusyLabel>
      ) : (
        <>
          <PlugZap />
          Test Connection
        </>
      )}
    </Button>
  )
}
