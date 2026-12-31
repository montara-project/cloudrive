import { useAppForm } from '@cloudrive/shared/hooks'
import { cn } from '@cloudrive/shared/lib'
import {
  Button,
  Dialog,
  DialogContent,
  DialogPortal,
  DialogOverlay,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
} from '@cloudrive/shared/ui'
import { useMutation } from '@tanstack/react-query'
import {
  ArrowRight,
  CircleCheck,
  Cloud,
  Globe,
  Info,
  MapPin,
  Plus,
  Search,
  Server,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

import type { ProviderPreset } from '@/lib/api/dtos/provider-presets'
import type { Models } from '@/lib/api/models'

import { queries } from '@/lib/api/queries'

import { cloudDrive } from '../storage/cloud-drives'
import { s3Endpoint } from '../storage/connection-fields'
import { connectionProviders } from '../storage/connection-providers'
import { connectClass } from '../storage/setup'
import { extras, logos } from './model'

type Props = { wsId: string; name: string; providers: Models.Provider[]; presets: ProviderPreset[] }
const fields = [
  ['name', 'Provider name', Cloud, 'Northline Storage', 80],
  ['endpoint', 'S3 endpoint', Globe, 'https://s3.eu-west-1.example.com', 512],
  ['region', 'Region', MapPin, 'eu-west-1', 63],
] as const
const input =
  'h-[46px] rounded-[11px] border-[#c6d8f0] pl-11 text-base font-semibold shadow-none sm:text-[15px] dark:border-input'
export function AddProvider(props: Props) {
  const [open, setOpen] = useState(false)
  const mutation = useMutation(queries.providers.addPresets(props.wsId))
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="h-10 rounded-full border-[#c6daf5] bg-[#f4f9ff] px-4 text-[15px] font-extrabold text-primary shadow-none dark:border-input dark:bg-primary/10"
        >
          <Plus />
          Add provider
        </Button>
      </DialogTrigger>
      <DialogPortal>
        <DialogOverlay className="bg-[#0d203c63] backdrop-filter-none!" />
      </DialogPortal>
      <DialogContent
        overlay={false}
        showCloseButton={false}
        className="max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[608px] overflow-hidden rounded-[20px] border-0 p-0 font-nunito text-[#14243d] sm:rounded-[20px] dark:text-foreground"
      >
        {open && (
          <ProviderForm
            {...props}
            close={() => setOpen(false)}
            save={async (values) => {
              await mutation.mutateAsync(values)
              toast.success(values.length === 1 ? 'Provider added' : 'Providers added')
              setOpen(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
function ProviderForm({
  name,
  providers,
  presets,
  close,
  save,
}: Props & { close: () => void; save: (values: ProviderPreset[]) => Promise<void> }) {
  const [custom, setCustom] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const form = useAppForm({
    defaultValues: { name: '', endpoint: '', region: '', selected: [] as ProviderPreset[] },
    onSubmit: async ({ value }) => {
      setError('')
      let values = value.selected
      if (custom) {
        const endpoint = s3Endpoint(value.endpoint)
        if (!value.name.trim()) return setError('Enter a provider name.')
        if (!endpoint) return setError('Enter an S3 host without a bucket, path or credentials.')
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(value.region.trim()))
          return setError('Enter a valid region, such as eu-west-1.')
        values = [
          {
            kind: 's3',
            name: value.name.trim(),
            endpoint: (endpoint.secure ? 'https://' : 'http://') + endpoint.host,
            region: value.region.trim(),
          },
        ]
      }
      if (!values.length) return
      try {
        await save(values)
      } catch (err) {
        const status = (err as { response?: { status?: number } }).response?.status
        setError(
          status === 403
            ? 'Only organization owners and admins can add providers.'
            : status === 409
              ? 'This provider name or endpoint is already available.'
              : status === 400
                ? 'Check the provider name, endpoint and region.'
                : 'Could not add providers. Please try again.'
        )
      }
    },
  })
  const choices: { name: string; src?: string; description: string; value?: ProviderPreset }[] = [
    ...extras.map((p) => ({
      name: p.name,
      src: logos[p.kind],
      description: cloudDrive(p.kind)?.method ?? 'S3-compatible storage',
      value: presets.some(
        (item) => item.kind === p.kind || item.name.toLowerCase() === p.name.toLowerCase()
      )
        ? undefined
        : p,
    })),
    ...providers.map((p) => {
      const info = connectionProviders.get(p.slug)
      return {
        name: info?.name ?? p.name,
        src: info?.src,
        description: p.auth_type === 'oauth2' ? 'Cloud drive' : (info?.method ?? p.protocol),
      }
    }),
    ...presets
      .filter((p) => p.kind === 's3')
      .map((p) => ({ name: p.name, src: logos.s3, description: 'S3-compatible storage' })),
  ]
  const visible = choices.filter((c) => c.name.toLowerCase().includes(search.toLowerCase().trim()))
  function switchMode() {
    setCustom(!custom)
    setError('')
  }
  return (
    <form
      className="flex min-h-0 flex-col text-[15px] font-semibold [--muted-foreground:#526781] dark:[--muted-foreground:#afc1db]"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(busy) => (
          <>
            <fieldset
              disabled={busy}
              className="min-h-0 min-w-0 overflow-y-auto px-4 pt-5 pb-[26px] sm:px-7 sm:pt-6"
            >
              <div className="flex items-center justify-between gap-3">
                <DialogTitle className="text-[22px] leading-[34px] font-black sm:text-2xl">
                  {custom ? 'Add a custom S3 provider' : 'Add storage providers'}
                </DialogTitle>
                <Button
                  variant="ghost"
                  type="button"
                  aria-label="Close"
                  className="size-9 text-muted-foreground"
                  onClick={close}
                >
                  <X className="size-5!" />
                </Button>
              </div>
              <DialogDescription className="mt-3 mb-4 text-[15px] leading-[21px] font-semibold text-muted-foreground">
                {custom
                  ? 'Use the S3 endpoint and region supplied by your storage provider.'
                  : 'Choose providers for ' + name + '. You can connect accounts afterward.'}
              </DialogDescription>
              {custom ? (
                <div className="space-y-[18px]">
                  {fields.map(([key, label, Icon, placeholder, max]) => (
                    <form.Field key={key} name={key}>
                      {(field) => (
                        <label className="block text-[14.5px] font-extrabold">
                          {label}{' '}
                          <span aria-hidden className="text-destructive">
                            *
                          </span>
                          <span className="relative mt-[7px] block">
                            <Icon
                              size={17}
                              className="absolute top-3.5 left-4 text-muted-foreground"
                            />
                            <Input
                              required
                              maxLength={max}
                              placeholder={placeholder}
                              className={input}
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) => field.handleChange(e.target.value)}
                            />
                          </span>
                        </label>
                      )}
                    </form.Field>
                  ))}
                  <p className="flex items-start gap-3 rounded-[11px] bg-[#f0f6ff] px-4 py-[15px] text-[14.5px] leading-[22px] text-[#365673] dark:bg-primary/10 dark:text-primary">
                    <Info size={17} className="mt-0.5 shrink-0 text-primary" />
                    You’ll enter the bucket name and access keys when you connect an account. Adding
                    this provider won’t grant access to any files.
                  </p>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search size={17} className="absolute top-3.5 left-4 text-muted-foreground" />
                    <Input
                      type="search"
                      aria-label="Search providers"
                      placeholder="Search providers"
                      className={input}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <form.Field name="selected">
                    {(field) => (
                      <div className="mt-4 max-h-[272px] divide-y overflow-y-auto rounded-[11px] border border-[#c6d8f0] dark:border-input">
                        {!visible.length && (
                          <p className="p-4 text-muted-foreground">No matching providers</p>
                        )}
                        {visible.map(({ name: label, src, description, value }) => {
                          const checked = field.state.value.some((p) => p.kind === value?.kind)
                          return (
                            <label
                              key={label}
                              className={cn(
                                'flex min-h-[68px] items-center gap-3 px-4 sm:gap-4',
                                value && 'cursor-pointer hover:bg-muted',
                                checked && 'bg-[#eff6ff] dark:bg-primary/10'
                              )}
                            >
                              {src ? <img width={27} height={27} src={src} alt="" /> : <Server />}
                              <span className="min-w-0 grow wrap-anywhere">
                                <strong className="block text-[15.5px] font-extrabold">
                                  {label}
                                </strong>
                                <span className="text-[13.5px] text-muted-foreground">
                                  {description}
                                </span>
                              </span>
                              {value ? (
                                <input
                                  className="size-5 shrink-0 accent-[#0078d4]"
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    field.handleChange(
                                      e.target.checked
                                        ? [...field.state.value, value]
                                        : field.state.value.filter((p) => p.kind !== value.kind)
                                    )
                                  }
                                />
                              ) : (
                                <span className="flex max-w-28 items-center gap-1.5 text-[13px] text-[#00784a] sm:max-w-none dark:text-green-300">
                                  <CircleCheck size={15} />
                                  Already available
                                </span>
                              )}
                            </label>
                          )
                        })}
                      </div>
                    )}
                  </form.Field>
                  <button
                    type="button"
                    className="mt-[18px] flex min-h-6 items-center gap-2 font-extrabold text-[#006dc5] hover:underline dark:text-primary"
                    onClick={switchMode}
                  >
                    <Server size={17} />
                    Add a custom S3 provider <ArrowRight size={16} />
                  </button>
                </>
              )}
              {error && (
                <p className="mt-3 text-destructive" role="alert">
                  {error}
                </p>
              )}
            </fieldset>
            <div className="flex shrink-0 flex-wrap justify-end gap-2.5 border-t bg-[#f7f9fc] px-4 py-[19px] sm:px-7 dark:bg-muted">
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                className="h-[42px] rounded-full border-[#d5e3f4] px-4 font-bold dark:border-input shadow-none"
                onClick={custom ? switchMode : close}
              >
                {custom ? 'Back' : 'Cancel'}
              </Button>
              <form.Subscribe selector={(state) => state.values.selected.length}>
                {(count) => (
                  <Button
                    type="submit"
                    disabled={busy || (!custom && !count)}
                    className={connectClass}
                  >
                    <Plus />
                    {busy
                      ? 'Adding…'
                      : custom || !count
                        ? 'Add provider'
                        : 'Add ' + count + ' provider' + (count === 1 ? '' : 's')}
                  </Button>
                )}
              </form.Subscribe>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  )
}
