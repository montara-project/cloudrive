// Pickers list accounts and pools together, so one string has to name either.
// Account IDs are UUIDs and never start with these prefixes.
export type PoolKind = 'virtual' | 'shared'

export const poolSlugs = { virtual: 'virtual_pool', shared: 'shared_pool' } as const
export const poolKinds = { virtual: 'Virtual pool', shared: 'Google shared pool' } as const

export const poolRef = (kind: PoolKind, id: string) => `${kind}:${id}`

export function parsePoolRef(value: string): { kind: PoolKind; id: string } | undefined {
  const [, kind, id] = /^(virtual|shared):(.+)$/.exec(value) ?? []
  return id ? { kind: kind as PoolKind, id } : undefined
}

/** The request field for a pool, or undefined when the value names an account. */
export function poolField(value: string) {
  const pool = parsePoolRef(value)
  if (!pool) return
  return pool.kind === 'virtual' ? { virtual_pool_id: pool.id } : { shared_pool_id: pool.id }
}

/** The picker value for a row that points at a pool. */
export function rowPoolRef(row: {
  virtual_pool_id?: string | null
  shared_pool_id?: string | null
}) {
  if (row.virtual_pool_id) return poolRef('virtual', row.virtual_pool_id)
  if (row.shared_pool_id) return poolRef('shared', row.shared_pool_id)
}
