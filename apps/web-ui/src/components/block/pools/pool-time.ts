import { differenceInCalendarDays, differenceInMinutes, format } from 'date-fns'

export function poolTime(value: string | null, view: 'files' | 'history', now = new Date()) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const days = differenceInCalendarDays(now, date)
  const day = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : format(date, 'MMM d, yyyy')
  if (view === 'history') return day + ', ' + format(date, 'h:mm a')
  if (days !== 0) return day
  const minutes = differenceInMinutes(now, date)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + ' min ago'
  const hours = Math.floor(minutes / 60)
  return hours + (hours === 1 ? ' hour ago' : ' hours ago')
}
