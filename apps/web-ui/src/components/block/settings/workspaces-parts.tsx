import { formatBytes } from '@cloudrive/shared/lib'

import type { Models } from '@/lib/api/models'

export const GB = 1024 ** 3

export type RoomUsage = {
  workspace: Models.Workspace
  usedBytes: number
  totalBytes: number
  usedGB: number
  totalGB: number
  memberCount: number | null
  isCurrent: boolean
}

/** Room size in whole GB from provider-reported quota (ceil total, round used). */
export function toRoomUsage(
  workspace: Models.Workspace,
  usedBytes: number,
  totalBytes: number,
  memberCount: number | null,
  isCurrent: boolean
): RoomUsage {
  return {
    workspace,
    usedBytes,
    totalBytes,
    usedGB: Math.round(usedBytes / GB),
    totalGB: Math.max(1, Math.ceil(totalBytes / GB)),
    memberCount,
    isCurrent,
  }
}

export function formatGB(bytes: number): string {
  return formatBytes(bytes)
}

export function humanizeUserId(userId: string): string {
  const cleaned = userId
    .replace(/^user[_-]/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (!cleaned || cleaned === userId) return userId.slice(0, 8)
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase())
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

export const CATEGORY_COLORS = ['#0078d4', '#22b07d', '#f0a90e', '#9b7bff', '#64748b'] as const

/** Squares for a room, capped at MAX_SQUARES: past 100 GB one square stands
 *  for more than 1 GB (labelled in the legend) so rooms stay drawable. */
export const MAX_SQUARES = 100

export function floorSquares(room: RoomUsage): Array<{ filled: boolean; partial: number }> {
  const total = Math.min(room.totalGB, MAX_SQUARES)
  const perSquareGB = room.totalGB / total
  const filledExact = room.usedGB / perSquareGB
  const squares: Array<{ filled: boolean; partial: number }> = []
  for (let i = 0; i < total; i++) {
    const remaining = filledExact - i
    squares.push({ filled: remaining >= 1, partial: Math.max(0, Math.min(1, remaining)) })
  }
  return squares
}
