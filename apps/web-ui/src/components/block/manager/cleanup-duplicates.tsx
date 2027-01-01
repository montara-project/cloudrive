import { formatBytes } from '@cloudrive/shared/lib'
import { Button, Checkbox, LoadingRows } from '@cloudrive/shared/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { DuplicateGroup } from '@/lib/api/dtos/manager-cleanup'

import { PageEmpty } from '@/components/block/common/page-status'
import { cleanupQueries } from '@/lib/api/queries/manager-cleanup'

import {
  type Choice,
  duplicateTargets,
  isKept,
  itemKey,
  keepReasons,
  reclaimable,
} from './cleanup-model'
import CleanupReview from './cleanup-review'
import { CleanupRow } from './cleanup-row'
import { count, Failure, More } from './parts'

export default function CleanupDuplicates({ wsId, account }: { wsId: string; account: string }) {
  const query = useInfiniteQuery(cleanupQueries.duplicates(wsId, account))
  const [choices, setChoices] = useState(new Map<string, Choice>())
  const [reviewing, setReviewing] = useState(false)
  const groups = query.data?.pages.flatMap((page) => page.data) ?? []
  const targets = duplicateTargets(groups, choices)
  if (query.isPending) return <LoadingRows label="Loading duplicates…" count={5} />
  if (query.isError && !groups.length)
    return <Failure error={query.error} retry={() => void query.refetch()} size="section" />
  const choose = (group: DuplicateGroup, choice: Choice) =>
    setChoices(new Map(choices).set(group.md5 + group.size, choice))
  return (
    <div className="space-y-3">
      {query.data?.pages.some((page) => page.metadata.partial) && (
        <p role="alert">These results are incomplete. Scan again to see everything.</p>
      )}
      {!groups.length && <PageEmpty message="No duplicates found." size="section" />}
      {targets.length > 0 && (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-background py-2">
          <span role="status" className="tabular-nums">
            {count(targets.length, 'copy', 'copies')},{' '}
            {formatBytes(targets.reduce((sum, { item }) => sum + (item.size ?? 0), 0))}
          </span>
          <Button type="button" variant="outline" onClick={() => setChoices(new Map())}>
            Clear selection
          </Button>
          <Button type="button" variant="outline" onClick={() => setReviewing(true)}>
            Move to Trash ({targets.length})
          </Button>
        </div>
      )}
      <ul className="space-y-4">
        {groups.map((group) => {
          const id = group.md5 + group.size
          const { keep, remove } = choices.get(id) ?? { keep: group.suggested_keep, remove: [] }
          const others = group.items.filter(
            (item) => !isKept(item, keep) && item.actions.includes('trash')
          )
          return (
            <li key={id} className="rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
                <p>
                  <span className="font-medium">{count(group.count, 'copy', 'copies')}</span>
                  {group.accounts > 1 && ` in ${group.accounts} accounts`},{' '}
                  {formatBytes(group.size)} each. You can free{' '}
                  {formatBytes(reclaimable(group, keep))}.
                  {group.count > group.items.length && ` First ${group.items.length} shown.`}
                </p>
                {others.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => choose(group, { keep, remove: others.map(itemKey) })}
                  >
                    Select other copies
                  </Button>
                )}
              </div>
              <ul className="divide-y">
                {group.items.map((item) => {
                  const key = itemKey(item)
                  const kept = isKept(item, keep)
                  return (
                    <CleanupRow
                      key={key}
                      item={item}
                      control={
                        <Checkbox
                          className="mt-0.5"
                          aria-label={`Select this copy of ${item.name} in ${item.account_name}`}
                          disabled={kept || !item.actions.includes('trash')}
                          checked={!kept && remove.includes(key)}
                          onCheckedChange={(on) =>
                            choose(group, {
                              keep,
                              remove: on ? [...remove, key] : remove.filter((k) => k !== key),
                            })
                          }
                        />
                      }
                    >
                      <label className="flex min-h-8 w-fit cursor-pointer items-center gap-2">
                        <input
                          type="radio"
                          name={id}
                          className="size-4 accent-primary"
                          checked={kept}
                          onChange={() =>
                            choose(group, {
                              keep: { account_id: item.account_id, file_id: item.file_id },
                              remove: remove.filter((k) => k !== key),
                            })
                          }
                        />
                        Keep this copy
                      </label>
                      {isKept(item, group.suggested_keep) && (
                        <p className="text-xs text-muted-foreground">
                          {keepReasons[group.keep_reason]}
                        </p>
                      )}
                    </CleanupRow>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
      {query.isError && <Failure error={query.error} retry={() => void query.fetchNextPage()} />}
      <More query={query} />
      {reviewing && (
        <CleanupReview
          wsId={wsId}
          action="trash"
          category="duplicate"
          targets={targets}
          close={() => setReviewing(false)}
          finished={() => setChoices(new Map())}
        />
      )}
    </div>
  )
}
