export function Timestamp({ value }: { value?: string }) {
  if (!value) return <span className="text-muted-foreground">Never</span>
  const date = new Date(value)
  const today = date.toDateString() === new Date().toDateString()
  return (
    <time className="text-sm text-muted-foreground" dateTime={value} title={date.toLocaleString()}>
      {date.toLocaleString('en-US', {
        dateStyle: today ? undefined : 'medium',
        timeStyle: 'short',
      })}
    </time>
  )
}
