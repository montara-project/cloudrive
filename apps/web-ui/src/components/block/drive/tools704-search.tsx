import { useAppForm } from '@cloudrive/shared/hooks'
import {
  BusyLabel,
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Input,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@cloudrive/shared/ui'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Filters704, ToolFile } from '@/lib/api/services/tools704'

import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries704 } from '@/lib/api/queries/tools704'

import { Tools704 } from './tools704'

const fields = {
  name: 'Name contains',
  text: 'Full text',
  owner: 'Owner email or me',
  after: 'Modified from (UTC)',
  before: 'Before (UTC)',
}
const types = [
  'document',
  'spreadsheet',
  'presentation',
  'folder',
  'pdf',
  'image',
  'video',
  'audio',
]
const empty: Filters704 = {
  name: '',
  text: '',
  owner: '',
  kind: '',
  after: '',
  before: '',
  starred: '',
}
const pillPrimary =
  'h-11 rounded-full bg-[#0078D4] px-5 font-extrabold text-white shadow-none hover:bg-[#0069BF] sm:h-[42px]'
const pillOutline = 'h-11 rounded-full border-border px-5 font-bold shadow-none sm:h-[42px]'

type Props = {
  accounts: { id: string; name: string }[]
  initial: string
  term: string
  close: () => void
}
export function Search704({ accounts, initial, term, close }: Props) {
  const { wsId } = useWorkspaceContext()
  const [submitted, setSubmitted] = useState<{ account: string; filters: Filters704 }>()
  const [selected, setSelected] = useState<ToolFile>()
  const [error, setError] = useState('')
  const form = useAppForm({
    defaultValues: {
      ...empty,
      name: term,
      account: accounts.find((a) => a.id === initial)?.id ?? accounts[0]?.id ?? '',
    },
    onSubmit: ({ value }) => {
      const { account, ...filters } = value
      if (filters.before && filters.after >= filters.before) {
        setError('Choose an end date after the start date.')
        return
      }
      setError('')
      setSubmitted({ account, filters })
    },
  })
  const account = submitted?.account ?? ''
  const api = queries704(wsId, account)
  const results = useInfiniteQuery(api.pages('search', submitted?.filters ?? empty, !!account))
  const sync = useQuery({ ...api.changes(), enabled: false })
  const pages = results.data?.pages ?? []
  const files = pages.flatMap((p) => p.files ?? [])
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] flex-col gap-0 overflow-hidden rounded-[20px] p-0 font-nunito sm:rounded-[20px] [&>button]:end-3 [&>button]:top-3 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center">
        <div className="scrollbar-seamless min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-5 sm:px-6 sm:pt-6">
          <DialogHeader className="mb-4 pe-10 text-start">
            <DialogTitle className="text-[22px] font-black tracking-tight sm:text-2xl">
              Advanced Google Drive search
            </DialogTitle>
            <DialogDescription className="text-[15px] font-semibold text-[#526781] dark:text-muted-foreground">
              Search one account within its configured root.
            </DialogDescription>
          </DialogHeader>
          <form
            id="tools704-search-form"
            className="grid min-w-0 gap-3 text-sm sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              void form.handleSubmit()
            }}
          >
            <form.Field name="account">
              {(field) => (
                <div className="grid min-w-0 gap-1 sm:col-span-2">
                  Account
                  <Select value={field.state.value} onValueChange={field.handleChange}>
                    <SelectTrigger aria-label="Account" className="h-11 w-full border-border">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </form.Field>
            {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
              <form.Field key={key} name={key}>
                {(field) => (
                  <label className="grid min-w-0 gap-1">
                    {fields[key]}
                    <Input
                      className="h-11 min-w-0 border-border"
                      type={key === 'before' || key === 'after' ? 'date' : 'text'}
                      maxLength={120}
                      value={field.state.value}
                      onChange={(event) => field.handleChange(event.target.value)}
                    />
                  </label>
                )}
              </form.Field>
            ))}
            <form.Field name="kind">
              {(field) => (
                <div className="grid gap-1">
                  File type
                  <Select
                    value={field.state.value || 'all'}
                    onValueChange={(v) => field.handleChange(v === 'all' ? '' : v)}
                  >
                    <SelectTrigger
                      aria-label="File type"
                      className="h-11 w-full border-border capitalize"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['all', ...types].map((t) => (
                        <SelectItem key={t} value={t} className="capitalize">
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </form.Field>
            <form.Field name="starred">
              {(field) => (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#0078D4]"
                    checked={!!field.state.value}
                    onChange={(e) => field.handleChange(e.target.checked ? 'true' : '')}
                  />
                  Starred only
                </label>
              )}
            </form.Field>
          </form>
          {error && <p role="alert">{error}</p>}
          {submitted && (
            <div className="grid min-w-0 gap-2 text-sm">
              {sync.isError && (
                <p role="status">Auto-refresh paused. Check Google permissions and quota.</p>
              )}
              {results.isError && (
                <p role="alert">Search failed. Check filters, Google access and quota.</p>
              )}
              {pages.some((p) => p.incompleteSearch) && (
                <p role="status">Google returned partial results.</p>
              )}
              {results.isSuccess && (
                <p role="status">
                  {files.length} results loaded · {accounts.find((a) => a.id === account)?.name}
                </p>
              )}
              {files.map((f) => (
                <Button
                  key={f.id}
                  type="button"
                  className="h-auto min-h-11 min-w-0 justify-start rounded-[11px] border-border py-2 text-left shadow-none"
                  variant="outline"
                  onClick={() => setSelected(f)}
                >
                  <span className="min-w-0 truncate">
                    {f.name}
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {new Date(f.modifiedTime).toLocaleString()} · {f.id}
                    </span>
                  </span>
                </Button>
              ))}
              {results.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  className={pillOutline}
                  disabled={results.isFetchingNextPage}
                  onClick={() => void results.fetchNextPage()}
                >
                  {results.isFetchingNextPage ? (
                    <BusyLabel>Loading…</BusyLabel>
                  ) : (
                    'Load more results'
                  )}
                </Button>
              )}
            </div>
          )}
          {selected && (
            <Tools704
              open
              editable={false}
              wsId={wsId}
              entry={{ ...selected, account_id: account }}
              onOpenChange={() => setSelected(undefined)}
            />
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t bg-[#F8FAFD] px-5 py-4 sm:px-6 dark:bg-card">
          <Button type="button" variant="outline" className={pillOutline} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="tools704-search-form"
            className={pillPrimary}
            disabled={!accounts.length || results.isFetching}
          >
            {results.isLoading ? <BusyLabel>Searching…</BusyLabel> : 'Search Google Drive'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
