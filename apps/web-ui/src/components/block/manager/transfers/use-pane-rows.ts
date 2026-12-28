import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { CompareEntry } from '@/lib/api/dtos/transfer-center'

import { transferQueries } from '@/lib/api/queries/transfer-center'

import { compareRows, folderRef, type Location, type Picked, type Side } from './model'
import { shownSelection } from './totals'

const PAGE = 200

/** The rows one pane draws, and the part of its selection that is still among them. */
export function usePaneRows({
  wsId,
  side,
  location,
  comparison,
  differences,
  picked,
}: {
  wsId: string
  side: Side
  location: Location
  comparison?: CompareEntry[]
  differences: boolean
  picked: Picked[]
}) {
  // Another folder or filter starts at the top again.
  const place = JSON.stringify([folderRef(location), !!comparison, differences])
  const [paging, setPaging] = useState({ place, shown: PAGE })
  const shown = paging.place === place ? paging.shown : PAGE
  const listing = useInfiniteQuery({
    ...transferQueries.browse(wsId, folderRef(location)),
    enabled: !!location.account && !comparison,
  })
  const all = comparison
    ? compareRows(comparison, side, differences)
    : (listing.data?.pages ?? []).flatMap((page) =>
        page.items.map((node) => ({ node, status: undefined }))
      )
  // A comparison arrives whole, so limit how many rows are drawn at once.
  const rows = comparison ? all.slice(0, shown) : all
  return {
    listing,
    rows,
    selected: shownSelection(rows, picked),
    more: comparison ? all.length > shown : listing.hasNextPage && !listing.isError,
    showMore: () =>
      comparison ? setPaging({ place, shown: shown + PAGE }) : void listing.fetchNextPage(),
  }
}
export type PaneRows = ReturnType<typeof usePaneRows>
