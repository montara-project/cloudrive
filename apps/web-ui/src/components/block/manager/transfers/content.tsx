import { Badge, BusyLabel, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconFolders, IconListCheck } from '@tabler/icons-react'
import { useState, useEffect } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { usePoolAccess } from '@/hooks/use-pool-access'
import { parsePoolRef } from '@/lib/api/pool-ref'

import { FirstConnection } from '../first-connection'
import { DualPane } from './dual-pane'
import { nodeKey, type Draft } from './model'
import { Problem } from './parts'
import { QueueTools, Queue, useFinishedRefresh } from './queue'
import { ReviewDialog } from './review-dialog'
import { SetupDialog } from './setup-dialog'
import { useTransferAccounts } from './use-transfer-accounts'

type Props = { prefill?: TransferPrefill; onPrefillUsed?: () => void }

export default function Transfers(props: Props) {
  const { wsId, allowed } = usePoolAccess()
  if (!allowed)
    return (
      <p className="text-sm text-muted-foreground">
        Only organization owners and admins can transfer files.
      </p>
    )
  return <TransferCenter key={wsId} wsId={wsId} {...props} />
}

function TransferCenter({ wsId, prefill, onPrefillUsed }: Props & { wsId: string }) {
  const { accounts, loading, error, retry } = useTransferAccounts(wsId)
  const [view, setView] = useState('browse')
  const [draft, setDraft] = useState<Draft & { clearSubmitted: () => void }>()
  const [reviewing, setReviewing] = useState('')
  const [status, setStatus] = useState('all')
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 250)
    return () => clearTimeout(timer)
  }, [text])
  const { active, empty } = useFinishedRefresh(wsId)
  const [compareSlot, slot] = useState<HTMLDivElement | null>(null)
  if (!loading && !error && !accounts.length && empty)
    return <FirstConnection wsId={wsId} tab="transfers" />
  // New files from another screen replace the old ones, selection included.
  const handover = prefill && JSON.stringify([prefill.account_id, prefill.items.map(nodeKey)])
  return (
    <div className="min-w-0">
      <Tabs value={view} onValueChange={setView}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList
            size="sm"
            className="w-fit rounded-xl bg-muted p-1 [&_button]:rounded-lg [&_button]:font-bold [&_button[data-state=active]]:text-primary"
          >
            <TabsTrigger value="browse">
              <IconFolders />
              Browse
            </TabsTrigger>
            <TabsTrigger value="queue">
              <IconListCheck />
              Transfer Center
              {active > 0 && (
                <Badge size="xs" appearance="light" aria-label={`${active} open`}>
                  {active}
                </Badge>
              )}
            </TabsTrigger>
          </TabsList>
          <div ref={slot} className={view === 'queue' ? 'hidden' : 'min-w-0'} />
          {view === 'queue' && (
            <QueueTools view={status} show={setStatus} text={text} change={setText} />
          )}
        </div>
        {/* Both stay mounted so switching keeps open folders and the selection. */}
        <TabsContent
          value="browse"
          forceMount
          className="mt-2 min-w-0 data-[state=inactive]:hidden"
        >
          {loading ? (
            <BusyLabel>Loading accounts…</BusyLabel>
          ) : error && !accounts.length ? (
            <Problem error={error} retry={retry} />
          ) : accounts.length === 0 ? (
            <FirstConnection wsId={wsId} tab="transfers" />
          ) : accounts.length < 2 || !accounts.some((a) => !parsePoolRef(a.id)) ? (
            <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
              Connect at least two Google Drive or S3-compatible accounts, or one and a storage
              pool, to transfer files.
            </p>
          ) : (
            <DualPane
              compareSlot={compareSlot}
              key={handover ?? 'browse'}
              wsId={wsId}
              accounts={accounts}
              prefill={prefill}
              onPrefillUsed={onPrefillUsed}
              start={setDraft}
            />
          )}
        </TabsContent>
        <TabsContent value="queue">
          <Queue
            key={status + ':' + query}
            view={status}
            query={query}
            wsId={wsId}
            review={setReviewing}
          />
        </TabsContent>
      </Tabs>
      {draft && (
        <SetupDialog
          wsId={wsId}
          draft={draft}
          names={new Map(accounts.map((a) => [a.id, a.name]))}
          google={accounts.find((a) => a.id === draft.source)?.slug === 'google_drive'}
          close={() => setDraft(undefined)}
          created={(job) => {
            draft.clearSubmitted()
            setDraft(undefined)
            setText('')
            setQuery('')
            setStatus('all')
            setView('queue')
            setReviewing(job.id)
            onPrefillUsed?.()
          }}
        />
      )}
      {reviewing && (
        <ReviewDialog
          key={reviewing}
          wsId={wsId}
          jobId={reviewing}
          close={() => setReviewing('')}
        />
      )}
    </div>
  )
}
