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
      <DialogContent className="max-h-[92dvh] w-[calc(100%-24px)] overflow-y-auto rounded-xl p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Advanced Google Drive search</DialogTitle>
          <DialogDescription>Search one account within its configured root.</DialogDescription>
        </DialogHeader>
        <form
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
                  <SelectTrigger aria-label="Account" className="w-full">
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
                    className="min-w-0"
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
                  <SelectTrigger aria-label="File type" className="w-full capitalize">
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
                  checked={!!field.state.value}
                  onChange={(e) => field.handleChange(e.target.checked ? 'true' : '')}
                />
                Starred only
              </label>
            )}
          </form.Field>
          <Button type="submit" disabled={!accounts.length || results.isFetching}>
            {results.isLoading ? <BusyLabel>Searching…</BusyLabel> : 'Search Google Drive'}
          </Button>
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
                className="h-auto min-w-0 justify-start py-2 text-left"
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
                variant="outline"
                disabled={results.isFetchingNextPage}
                onClick={() => void results.fetchNextPage()}
              >
                {results.isFetchingNextPage ? <BusyLabel>Loading…</BusyLabel> : 'Load more results'}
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
      </DialogContent>
    </Dialog>
  )
}
