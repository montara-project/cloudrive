export function Timestamp({ value }: { value?: string }) {
  return (
    <time className="text-xs text-muted-foreground" dateTime={value}>
      {value ? new Date(value).toLocaleString() : 'Never'}
    </time>
  )
}
