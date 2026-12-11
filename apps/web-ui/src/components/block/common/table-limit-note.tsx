/** Footer for a fixed-limit table whose list holds more rows than it fetches. */
export default function TableLimitNote({ shown, total }: { shown: number; total: number }) {
  if (shown >= total) return null

  return (
    <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
      Showing the first {shown} of {total}.
    </p>
  )
}
