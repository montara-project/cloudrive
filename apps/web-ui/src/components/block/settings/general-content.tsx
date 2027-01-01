import { useAppForm } from '@cloudrive/shared/hooks'
import { LoadingRows } from '@cloudrive/shared/ui'
import {
  IconCalendar,
  IconCheck,
  IconCloudUpload,
  IconCopy,
  IconFolderSymlink,
  IconLanguage,
  IconTrash,
  IconWorld,
} from '@tabler/icons-react'
import { useMutation } from '@tanstack/react-query'

import type { User } from '@/lib/api/models/user'

import { PageError } from '@/components/block/common/page-status'
import { useSession } from '@/hooks/use-session'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'
import { queries } from '@/lib/api/queries'

import { FilePreview } from './general-journey'
import {
  changedPreferences,
  DATE_FORMATS,
  destinationOptions,
  formatSpecimenDate,
  formatSpecimenTime,
  LANGUAGES,
  LANGUAGE_NAMES,
  resolveGeneralPrefs,
  SPECIMEN_DATE,
  TIME_ZONES,
} from './general-parts'
import { PreferenceSelect, PreferenceSwitch } from './general-reads'
import { SettingsActions } from './settings-actions'

export default function GeneralContent() {
  const { data, isLoading } = useSession()
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#465f7c] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-7 wrap-anywhere pt-2 pb-3 md:pt-[22px]">
        <header>
          <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
            General
          </h1>
          <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
            Cloudrive saves these preferences for preview only. They won’t change the app or your
            files.
          </p>
        </header>
        {data?.user ? (
          <GeneralForm key={data.user.id} user={data.user} />
        ) : isLoading ? (
          <LoadingRows count={3} label="Loading settings…" />
        ) : (
          <PageError message="Could not load your general settings." />
        )}
      </div>
    </div>
  )
}

const languages = LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] }))
const changes = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven']

function GeneralForm({ user }: { user: User }) {
  const { workspace, workspaces } = useWorkspaceContext()
  const saved = resolveGeneralPrefs(user.general_prefs)
  const save = useMutation(queries.user.updateMe())
  const form = useAppForm({
    defaultValues: saved,
    onSubmit: ({ value }) => {
      if (save.isPending || !changedPreferences(value, saved).length) return
      save.mutate(
        {
          first_name: user.first_name,
          last_name: user.last_name ?? '',
          phone: user.phone ?? '',
          job_title: user.job_title ?? '',
          bio: user.bio ?? '',
          general_prefs: value,
        },
        { onSuccess: (updated) => form.reset(resolveGeneralPrefs(updated.general_prefs)) }
      )
    },
  })
  const destinations = destinationOptions(workspaces, workspace, saved.upload_destination)
  const disabled = save.isPending
  function edit() {
    if (save.isSuccess || save.isError) save.reset()
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Subscribe selector={(s) => s.values}>
        {(draft) => {
          const changed = changedPreferences(draft, saved)
          const dates = DATE_FORMATS.map((value) => ({
            value,
            label: formatSpecimenDate(SPECIMEN_DATE, value, draft.time_zone),
          }))
          const destination =
            destinations.find((o) => o.value === draft.upload_destination)?.label ??
            draft.upload_destination
          return (
            <div className="space-y-7">
              <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(34%,370px)] @min-[66rem]:gap-14 [&_h2]:text-xl [&_h2]:leading-7 [&_h2]:font-extrabold">
                <div className="@container min-w-0 space-y-[26px]">
                  <section>
                    <h2>Language and region</h2>
                    <div className="mt-[7px] divide-y">
                      <PreferenceSelect
                        icon={IconLanguage}
                        label="Language"
                        detail="Labels and actions in the file list."
                        disabled={disabled}
                        value={draft.language}
                        options={languages}
                        change={(v) => {
                          edit()
                          form.setFieldValue('language', v)
                        }}
                      />
                      <PreferenceSelect
                        icon={IconCalendar}
                        label="Date format"
                        detail="How dates appear in lists and reports."
                        disabled={disabled}
                        value={draft.date_format}
                        options={dates}
                        change={(v) => {
                          edit()
                          form.setFieldValue('date_format', v)
                        }}
                      />
                      <PreferenceSelect
                        icon={IconWorld}
                        label="Time zone"
                        detail={`File activity at 02:12 UTC appears as ${formatSpecimenTime(SPECIMEN_DATE, draft.time_zone)}.`}
                        disabled={disabled}
                        value={draft.time_zone}
                        options={TIME_ZONES}
                        change={(v) => {
                          edit()
                          form.setFieldValue('time_zone', v)
                        }}
                      />
                    </div>
                  </section>
                  <section>
                    <h2>Uploads and deletion</h2>
                    <div className="mt-[7px] divide-y">
                      <PreferenceSelect
                        icon={IconFolderSymlink}
                        label="Default upload destination"
                        detail="Where uploads go if you don’t pick a folder."
                        disabled={disabled}
                        value={draft.upload_destination}
                        options={destinations}
                        change={(v) => {
                          edit()
                          form.setFieldValue('upload_destination', v)
                        }}
                      />
                      <PreferenceSwitch
                        icon={IconCopy}
                        label="Auto-rename duplicates"
                        detail={
                          draft.auto_rename
                            ? 'Keep both files when their names match.'
                            : 'A new upload replaces a file with the same name.'
                        }
                        checked={draft.auto_rename}
                        disabled={disabled}
                        change={(v) => {
                          edit()
                          form.setFieldValue('auto_rename', v)
                        }}
                      />
                      <PreferenceSwitch
                        icon={IconCloudUpload}
                        label="Resume interrupted uploads"
                        detail={
                          draft.resume_uploads
                            ? 'Pick up where you left off when you reconnect.'
                            : 'Start the upload over when you reconnect.'
                        }
                        checked={draft.resume_uploads}
                        disabled={disabled}
                        change={(v) => {
                          edit()
                          form.setFieldValue('resume_uploads', v)
                        }}
                      />
                      <PreferenceSwitch
                        icon={IconTrash}
                        label="Confirm before deleting"
                        detail={
                          draft.confirm_delete
                            ? 'Ask before moving a file to Trash.'
                            : 'Move files to Trash without asking.'
                        }
                        checked={draft.confirm_delete}
                        disabled={disabled}
                        change={(v) => {
                          edit()
                          form.setFieldValue('confirm_delete', v)
                        }}
                      />
                    </div>
                  </section>
                </div>
                <FilePreview draft={draft} destination={destination} />
              </div>
              <SettingsActions
                changed={changed}
                status={save.status}
                submitLabel="Save preferences"
                idle={{
                  title: 'No unsaved changes',
                  detail: user.email,
                  icon: <IconCheck className="size-4" />,
                }}
                success={{
                  title: 'General settings saved',
                  detail: 'These preferences apply only to the preview.',
                }}
                error={{
                  title: 'Couldn’t save general settings',
                  detail:
                    changed.length === 1
                      ? 'Your change is still here. Try saving again.'
                      : `Your ${changes[changed.length]} changes are still here. Try saving again.`,
                }}
                cancel={() => {
                  form.reset(saved)
                  save.reset()
                }}
              />
            </div>
          )
        }}
      </form.Subscribe>
    </form>
  )
}
