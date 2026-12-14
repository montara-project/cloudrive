import { cn } from '@cloudrive/shared/lib'
import { IconMail } from '@tabler/icons-react'

import type { Models } from '@/lib/api/models'

export type Seat =
  | {
      kind: 'member'
      key: string
      userId: string
      role: string
      initials: string
      name: string
      isYou: boolean
    }
  | {
      kind: 'pending'
      key: string
      invitationId: string
      email: string
      role: string
      expiresAt: string
      createdAt: string
    }
  | { kind: 'empty'; key: string; number: number }

export const TOTAL_SEATS = 10

export const ROLE_ORDER = ['owner', 'admin', 'member'] as const

export function roleLabel(role: string): string {
  if (role === 'owner') return 'OWNER'
  if (role === 'admin') return 'ADMIN'
  if (role === 'pending') return 'PENDING'
  return 'MEMBER'
}

export function roleDotClass(role: string): string {
  if (role === 'owner') return 'bg-[#0f172b]'
  if (role === 'admin') return 'bg-[#0078d4]'
  if (role === 'pending') return 'bg-[#f0a90e]'
  return 'bg-[#7cc0f5]'
}

export function humanizeUserId(userId: string): string {
  const cleaned = userId
    .replace(/^user[_-]/i, '')
    .replace(/[_-]+/g, ' ')
    .trim()
  if (!cleaned || cleaned === userId) return userId.slice(0, 8)
  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase())
}

export function initialsFor(name: string, email: string): string {
  const source = name.trim() || humanizeUserId(email)
  return (
    source
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}

/** Order seats around the table: owner left, members/invites top, empty
 *  seats bottom/right — total padded to TOTAL_SEATS with open chairs. */
export function buildSeats(
  members: Models.OrganizationMember[],
  invitations: Models.OrganizationInvitation[],
  currentUserId?: string,
  nameForUser?: (userId: string) => string
): Seat[] {
  const memberSeats: Seat[] = members.map((m) => {
    const name = nameForUser?.(m.user_id) ?? ''
    return {
      kind: 'member',
      key: `member-${m.user_id}`,
      userId: m.user_id,
      role: m.role,
      initials: initialsFor(name, m.user_id),
      name: name || humanizeUserId(m.user_id),
      isYou: m.user_id === currentUserId,
    }
  })
  const pendingSeats: Seat[] = invitations
    .filter((inv) => inv.status === 'pending')
    .map((inv) => ({
      kind: 'pending',
      key: `invite-${inv.id}`,
      invitationId: inv.id,
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expires_at,
      createdAt: inv.created_at,
    }))

  const taken = [...memberSeats, ...pendingSeats]
  const seats: Seat[] = [...taken]
  const total = Math.max(TOTAL_SEATS, taken.length)
  for (let n = taken.length + 1; n <= total; n++) {
    seats.push({ kind: 'empty', key: `empty-${n}`, number: n })
  }
  return seats
}

export function seatPosition(index: number, total: number) {
  // Pen layout (1192x492 board, table 640x180 at x276 y140):
  // seat1 left (y196), seats top y78 x370.., seat10 right (y196),
  // bottom seats y336. Labels sit outside chairs.
  if (index === 0) return { side: 'left' as const, x: 18.0, y: 39.8 }
  const last = index === total - 1
  if (last) return { side: 'right' as const, x: 78.2, y: 39.8 }
  const rest = index - 1
  const topCount = Math.ceil((total - 2) / 2)
  if (rest < topCount) {
    return { side: 'top' as const, x: 31.0 + rest * 10.74, y: 15.9 }
  }
  const bottomIndex = rest - topCount
  return { side: 'bottom' as const, x: 31.0 + bottomIndex * 10.74, y: 68.3 }
}

export function Chair({
  seat,
  selected,
  onSelect,
}: {
  seat: Seat
  selected: boolean
  onSelect: (seat: Seat) => void
}) {
  const isEmpty = seat.kind === 'empty'
  const isPending = seat.kind === 'pending'
  return (
    <button
      type="button"
      onClick={() => onSelect(seat)}
      aria-label={
        seat.kind === 'member'
          ? `${seat.name} (${seat.role})`
          : seat.kind === 'pending'
            ? `Pending invitation for ${seat.email}`
            : `Seat ${seat.number}, invite`
      }
      aria-pressed={selected}
      className={cn(
        'relative flex size-[68px] cursor-pointer items-center justify-center rounded-xl border bg-white/70 shadow-xs transition-colors dark:bg-card/80',
        seat.kind === 'member' && seat.role === 'owner' && 'border-[#0f172b]',
        seat.kind === 'member' && seat.role === 'admin' && 'border-primary',
        isPending && 'border-dashed border-[#f0a90e] bg-[#fff7e6]/70 dark:bg-amber-950/30',
        isEmpty && 'border-dashed border-[#b6c0cc] text-muted-foreground',
        selected && 'border-[2px] border-primary bg-[#f3f9fe] dark:bg-primary/10'
      )}
    >
      {seat.kind === 'member' ? (
        <span className="flex size-8 items-center justify-center rounded-full bg-[#0f172b] text-[11px] font-bold text-white dark:bg-zinc-200 dark:text-zinc-950">
          {seat.initials}
        </span>
      ) : isPending ? (
        <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-[#f0a90e] text-[#b45309]">
          <IconMail className="size-3.5" aria-hidden="true" />
        </span>
      ) : (
        <span className="text-lg font-light text-primary">+</span>
      )}
      {selected && (
        <span className="absolute -top-2 -right-2 rounded-full bg-primary px-1.5 py-px text-[9px] font-bold text-white shadow-xs">
          Editing
        </span>
      )}
    </button>
  )
}
