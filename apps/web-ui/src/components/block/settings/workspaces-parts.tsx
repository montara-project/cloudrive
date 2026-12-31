import { formatBytes } from '@cloudrive/shared/lib'

export const GB = 1024 ** 3

export function capacityUnit(largest: number) {
  return Math.max(1, Math.ceil(largest / (1000 * GB))) * 10 * GB
}

export function capacityCells(used: number, total: number, unit: number) {
  const count = Math.min(100, Math.ceil(total / unit))
  return Array.from({ length: count }, (_, i) => Math.max(0, Math.min(1, (used - i * unit) / unit)))
}

export function capacityLabel(bytes: number) {
  return bytes < GB
    ? formatBytes(bytes)
    : (bytes / GB).toLocaleString('en-US', { maximumFractionDigits: 1 }) + ' GB'
}

export function capacityPair(used: number, total?: number | null) {
  const label = capacityLabel(used)
  return (
    (total && total >= GB && used >= GB ? label.slice(0, -3) : label) +
    ' / ' +
    (total ? capacityLabel(total) : '—')
  )
}

export function initialsFor(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}
