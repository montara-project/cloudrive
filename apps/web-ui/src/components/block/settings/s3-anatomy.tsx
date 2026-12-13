import { Button, Switch } from '@cloudrive/shared/ui'
import { IconCopy } from '@tabler/icons-react'
import { useQueryState } from 'nuqs'
import { useState } from 'react'
import { toast } from 'sonner'

import type { Models } from '@/lib/api/models'

import { GATEWAY_ORIGIN, GATEWAY_REGION } from './s3-parts'

/**
 * Request anatomy board: one real URL taken apart — endpoint bracket,
 * bucket bracket, object-key bracket, region annotation. Path-style is the
 * gateway's only dialect today (separate listener, see server.go), shown as
 * on in the design with the virtual form for reference.
 */
export default function S3Anatomy({
  bucket,
  bucketCount,
  providerName,
}: {
  bucket?: Models.S3Bucket
  bucketCount: number
  providerName?: string
}) {
  const [pathStyle, setPathStyle] = useState(true)
  const [, setView] = useQueryState('view')
  const bucketName = bucket?.name ?? 'ws1-assets'
  const objectKey = 'brand/hero@2x.png'
  const endpoint = GATEWAY_ORIGIN

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(`${label} copied`)
    } catch {
      toast.error('Could not copy — select the text manually')
    }
  }

  return (
    <section className="bg-fine-grid-board flex flex-col gap-4 rounded-2xl border border-border p-6">
      <div className="relative mx-auto w-full max-w-[1192px]">
        <p className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <span className="rounded-md bg-[#0f172b] px-2 py-[3px] font-geist-mono text-[11px] font-bold tracking-wide text-white">
            GET
          </span>
          <span className="text-[#475569] dark:text-muted-foreground">
            A request your S3 client sent 2 min ago, taken apart. Each highlighted part is a setting
            on this page.
          </span>
        </p>

        <div className="@container relative mt-8">
          <p className="absolute -top-7 left-[14.8%] flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap">
            <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-[#0060ab]">
              REGION
            </span>
            <span className="text-xs text-muted-foreground">signed by your keys</span>
            <span
              className="ml-1 cursor-not-allowed rounded-full border border-border bg-white px-2 py-0.5 text-[11px] font-semibold text-muted-foreground opacity-70"
              title="Region is set by the server (S3_REGION) — clients must sign with this region"
            >
              Change
            </span>
          </p>

          <div className="relative">
            <p className="flex flex-wrap items-baseline font-geist-mono text-[27px] leading-tight tracking-tight">
              <span className="text-[#94a3b8]">https://</span>
              <span className="font-semibold text-[#0f172b] dark:text-foreground">s3.</span>
              <span className="mx-0.5 rounded-md bg-[#e3f0fb] px-1.5 py-0.5 font-semibold text-[#0060ab]">
                {GATEWAY_REGION}
              </span>
              <span className="font-semibold text-[#0f172b] dark:text-foreground">.cloudrive.app</span>
              <span className="text-[#94a3b8]">/</span>
              <span className="mx-0.5 rounded-md bg-[#e3f6ec] px-1.5 py-0.5 font-semibold text-[#0f6b45]">
                {bucketName}
              </span>
              <span className="text-[#94a3b8]">/</span>
              <span className="text-[#62748e] dark:text-muted-foreground">{objectKey}</span>
            </p>
            <svg
              className="pointer-events-none absolute inset-x-0 top-full mt-1 hidden h-[56px] w-full @min-[860px]:block"
              viewBox="0 0 1192 56"
              fill="none"
              aria-hidden="true"
              preserveAspectRatio="none"
            >
              <path d="M132 0v8h511V0" stroke="#0f172b" strokeWidth="1.5" />
              <path d="M664 0v8h170V0" stroke="#0f6b45" strokeWidth="1.5" />
              <path d="M855 0v8h272V0" stroke="#94a3b8" strokeWidth="1.5" />
              <path d="M170 16v40" stroke="#0f172b" strokeWidth="1.5" />
              <path d="M749 16v40" stroke="#0f6b45" strokeWidth="1.5" />
              <path d="M991 16v40" stroke="#94a3b8" strokeWidth="1.5" />
              <circle cx="170" cy="14" r="3" fill="#0f172b" />
              <circle cx="749" cy="14" r="3" fill="#0f6b45" />
              <circle cx="991" cy="14" r="3" fill="#94a3b8" />
            </svg>
          </div>

          <div className="mt-10 grid gap-6 @min-[860px]:mt-[68px] @min-[860px]:grid-cols-[420px_220px_190px] @min-[860px]:justify-between">
            <div className="flex flex-col gap-1">
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px]">
                ENDPOINT
              </span>
              <p className="text-[13.5px] font-bold break-all">{endpoint}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Paste this into any S3-compatible client: rclone, Cyberduck, the AWS CLI with
                --endpoint-url.
              </p>
              <p className="mt-2 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  className="h-[34px] rounded-full bg-[#0f172b] px-3.5 text-xs font-bold text-white hover:bg-[#0f172b]/90 dark:bg-zinc-200 dark:text-zinc-950"
                  onClick={() => void copy(endpoint, 'Endpoint')}
                >
                  <IconCopy className="size-3.5" aria-hidden="true" />
                  Copy endpoint
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-[34px] rounded-full px-3.5 text-xs font-bold"
                  onClick={() =>
                    void copy(
                      `[s3]\nendpoint = ${endpoint}\nregion = ${GATEWAY_REGION}\naccess_key_id = <your key>\nsecret_access_key = <your secret>`,
                      'rclone config'
                    )
                  }
                >
                  rclone config
                </Button>
              </p>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-[#0f6b45]">
                BUCKET
              </span>
              <p className="text-[13.5px] font-bold break-all">
                {bucketName}
                {providerName ? ` → ${providerName}` : ''}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {bucket
                  ? `Mapped to bucket ${bucketName}. ${bucketCount} of ${bucketCount} buckets in this workspace.`
                  : 'No bucket mapped yet — create one below.'}
              </p>
              <button
                type="button"
                onClick={() => void setView('buckets')}
                className="mt-1 w-fit cursor-pointer text-[12.5px] font-bold text-primary hover:underline"
              >
                Edit bucket mappings
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-geist-mono text-[10.5px] font-bold tracking-[0.8px] text-[#94a3b8]">
                OBJECT KEY
              </span>
              <p className="text-[13.5px] font-bold break-all">{objectKey}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                The file&apos;s path in the bucket. The bytes come straight from the backing store,
                never copied.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-2 border-t border-[#d6dee8] pt-4 dark:border-border">
          <div className="flex flex-wrap items-start gap-8">
            <div className="flex w-full max-w-[300px] items-start gap-3">
              <Switch
                checked={pathStyle}
                onCheckedChange={setPathStyle}
                aria-label="Path-style access"
                className="mt-0.5 h-5 w-9 shrink-0 data-[state=unchecked]:bg-[#cbd5e1]"
              />
              <div className="min-w-0">
                <p className="text-[13px] font-bold">Path-style access</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {pathStyle
                    ? 'On. Required by some legacy clients. Turning it off moves the bucket into the host name.'
                    : 'Off. The bucket moves into the host name (virtual-host style).'}
                </p>
              </div>
            </div>

            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-geist-mono text-[13px] break-all">
                <span
                  className={`inline-flex items-center gap-1.5 font-sans text-[11px] font-bold tracking-wide ${pathStyle ? 'text-[#0060ab]' : 'text-muted-foreground'}`}
                >
                  <span
                    className={`size-2 rounded-full ${pathStyle ? 'bg-[#0060ab]' : 'bg-muted-foreground/40'}`}
                  />
                  PATH-STYLE
                </span>
                <span className={pathStyle ? 'text-foreground' : 'text-muted-foreground/70'}>
                  {endpoint}/
                  <span
                    className={pathStyle ? 'bg-[#e3f6ec] px-1 font-semibold text-[#0f6b45]' : ''}
                  >
                    {bucketName}
                  </span>
                  /{objectKey}
                </span>
              </p>
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-geist-mono text-[13px] break-all">
                <span
                  className={`inline-flex items-center gap-1.5 font-sans text-[11px] font-bold tracking-wide ${!pathStyle ? 'text-[#0060ab]' : 'text-muted-foreground'}`}
                >
                  <span
                    className={`size-2 rounded-full ${!pathStyle ? 'bg-[#0060ab]' : 'bg-muted-foreground/40'}`}
                  />
                  VIRTUAL
                </span>
                <span className={!pathStyle ? 'text-foreground' : 'text-muted-foreground/70'}>
                  https://
                  <span
                    className={!pathStyle ? 'bg-[#e3f6ec] px-1 font-semibold text-[#0f6b45]' : ''}
                  >
                    {bucketName}
                  </span>
                  .s3.{GATEWAY_REGION}.cloudrive.app/{objectKey}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                rclone and Cyberduck work either way. Old NAS backup tools usually need path-style.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
