import { Badge, Button, Tabs, TabsContent, TabsList, TabsTrigger } from '@cloudrive/shared/ui'
import { IconFolders, IconListCheck, IconPlus } from '@tabler/icons-react'
import { useState, useEffect } from 'react'

import type { TransferPrefill } from '@/lib/api/dtos/transfer-center'

import { PageLoading } from '@/components/block/common/page-status'
import { usePoolAccess } from '@/hooks/use-pool-access'
import { parsePoolRef } from '@/lib/api/pool-ref'

import type { TransferStart } from '../overview-model'

import { primaryButton, SharedEmpty } from '../../drive/shared-controls'
import { ConnectionDialog } from '../../storage/connection-dialog'
import { FirstConnection } from '../first-connection'
import { DualPane } from './dual-pane'
import { nodeKey, type Draft } from './model'
import { Problem } from './parts'
import { QueueTools, Queue, useFinishedRefresh } from './queue'
import { ReviewDialog } from './review-dialog'
import { SetupDialog } from './setup-dialog'
import { useTransferAccounts } from './use-transfer-accounts'

type Props = {
  initial?: TransferStart
  prefill?: TransferPrefill
  onPrefillUsed?: () => void
}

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

function TransferCenter({ wsId, initial, prefill, onPrefillUsed }: Props & { wsId: string }) {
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-10 w-fit gap-1 rounded-xl bg-muted p-1 [&_button]:h-full [&_button]:rounded-lg [&_button]:py-0 [&_button]:font-bold [&_button[data-state=active]]:font-extrabold [&_button[data-state=active]]:text-primary">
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
          className="mt-4 min-w-0 data-[state=inactive]:hidden"
        >
          {loading ? (
            <PageLoading label="Loading accounts…" />
          ) : error && !accounts.length ? (
            <Problem error={error} retry={retry} size="page" />
          ) : accounts.length === 0 ? (
            <FirstConnection wsId={wsId} tab="transfers" />
          ) : accounts.length < 2 || !accounts.some((a) => !parsePoolRef(a.id)) ? (
            <SharedEmpty
              icon={IconFolders}
              title="Connect another account"
              description="Transfers need two Google Drive or S3-compatible accounts, or one account and a storage pool."
            >
              <ConnectionDialog wsId={wsId}>
                <Button className={primaryButton}>
                  <IconPlus />
                  Connect account
                </Button>
              </ConnectionDialog>
            </SharedEmpty>
          ) : (
            <DualPane
              initial={initial}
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
        <TabsContent value="queue" className="mt-4">
          <Queue
            key={status + ':' + query}
            view={status}
            query={query}
            wsId={wsId}
            review={setReviewing}
            browse={() => setView('browse')}
            clear={() => {
              setText('')
              setQuery('')
              setStatus('all')
            }}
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
