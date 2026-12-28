import type { Ownership, Proposal, ProposalItem } from '@/lib/api/dtos/manager-balance'

export const proposalStates = {
  open: 'Waiting for review',
  submitted: 'Sent to Transfers',
  dismissed: 'Dismissed',
  expired: 'Expired',
} satisfies Record<Proposal['state'], string>

export const ownershipStates = {
  requesting: 'Sending request',
  pending: 'Waiting for acceptance',
  accepting: 'Accepting',
  completed: 'Completed',
  canceling: 'Canceling',
  canceled: 'Canceled',
  failed: 'Failed',
} satisfies Record<Ownership['state'], string>

export const lastResults: Record<string, string> = {
  created: 'Proposal created',
  below_trigger: 'Below the start level',
  no_candidates: 'No files matched the rule',
  no_destination: 'No account had enough space',
  open_proposal: 'A proposal is still waiting for review',
  capacity_unknown: 'Google did not report the storage limit',
  unavailable: 'The account could not be checked',
  not_authorized:
    'Turned off because the person who saved this rule is no longer an owner or admin',
}

/** Text for the reason codes of proposals and ownership requests. */
export const balanceReasons: Record<string, string> = {
  not_selected: 'Not selected.',
  changed: 'The file changed after the proposal.',
  missing: 'The file is gone.',
  denied: 'Google denied access.',
  no_space: 'The destination no longer has enough space.',
  source_changed: 'The source account changed.',
  destination_changed: 'The destination account changed.',
  rejected: 'Transfers did not accept this file.',
  retry: 'Not confirmed yet. Try again.',
  same_account: 'Both connections are the same Google account.',
  different_organization: 'Google does not allow this between different organizations.',
  not_owned: 'The source account does not own this file.',
  folder: 'Folders cannot change owner here.',
  not_shareable: 'This file cannot be shared.',
  not_supported: 'Google does not support this for the file.',
  already_offered: 'An ownership request already exists.',
  refused: 'Google refused the change.',
  unclear: 'Google did not confirm the change. Check the status.',
  owner_changed: 'The owner has already changed.',
  withdrawn: 'The request was withdrawn.',
}
export const reasonText = (reason: string) =>
  reason && (balanceReasons[reason] ?? 'This file cannot be changed.')

export const proposed = (proposal: Proposal, method: ProposalItem['method']) =>
  proposal.state === 'open'
    ? (proposal.items ?? []).filter((item) => item.method === method && item.state === 'proposed')
    : []

/** The API takes one destination and at most 25 files per ownership request. */
export function ownershipBatches(items: ProposalItem[]) {
  const groups = new Map<string, ProposalItem[]>()
  for (const item of items) {
    const group = groups.get(item.destination_account_id)
    if (group) group.push(item)
    else groups.set(item.destination_account_id, [item])
  }
  return [...groups.values()].flatMap((group) =>
    Array.from({ length: Math.ceil(group.length / 25) }, (_, i) => group.slice(i * 25, i * 25 + 25))
  )
}

export const totalSize = (items: { size_bytes: number | null }[]) =>
  items.reduce((sum, item) => sum + (item.size_bytes ?? 0), 0)

/** Files with an unfinished or finished request must not be offered again. */
export const requestedFiles = (list: Ownership[]) =>
  new Map(
    list
      .filter((item) => item.state !== 'failed' && item.state !== 'canceled')
      .map((item) => [`${item.source_account_id}/${item.file_id}`, item])
  )
