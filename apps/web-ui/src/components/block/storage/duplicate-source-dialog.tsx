import { SimpleAlertDialog } from '@cloudrive/shared/block'
import { useCallback, useRef, useState } from 'react'

/** Promise form of the duplicate-source confirm, shown as an app dialog. */
export function useDuplicateSourceDialog() {
  const [message, setMessage] = useState('')
  const settle = useRef<(yes: boolean) => void>(undefined)
  const ask = useCallback(
    (prompt: string) =>
      new Promise<boolean>((resolve) => {
        settle.current = resolve
        setMessage(prompt)
      }),
    []
  )
  const answer = (yes: boolean) => {
    settle.current?.(yes)
    settle.current = undefined
    setMessage('')
  }
  return {
    ask,
    dialog: message ? (
      <SimpleAlertDialog
        open
        onOpenChange={(open) => !open && answer(false)}
        onCancel={() => answer(false)}
        onConfirm={() => answer(true)}
        title="Duplicate source?"
        description={message}
        cancelText="Cancel"
        confirmText="Use anyway"
        variant="primary"
      />
    ) : null,
  }
}
