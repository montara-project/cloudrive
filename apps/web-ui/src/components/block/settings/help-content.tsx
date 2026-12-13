import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import { ShortcutDeck } from './help-keyboard'
import { AboutPlate, UpdateStrip } from './help-plate'
import { SupportRow } from './help-support'

/**
 * Settings — Help & About (Redesign): metal plate with real version +
 * specimen specs/odometers, update strip, keyboard deck + legend (only
 * ⌘K truly wired), support row (help center / contact / diagnostics
 * specimen). No version, release, ticket, or diagnostics endpoint exists
 * yet — every such control says so instead of pretending.
 */
export default function HelpContent() {
  const { workspace } = useWorkspaceContext()
  const workspaceName = workspace?.name ?? workspace?.slug ?? 'WS 1'

  return (
    <div className="flex w-full max-w-[1240px] flex-col gap-[22px] pt-6 pb-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">
            Settings&nbsp;&nbsp;/&nbsp;&nbsp;Sharing &amp; Other&nbsp;&nbsp;/&nbsp;&nbsp;Help &amp;
            About
          </p>
          <h2 className="font-nunito text-[26px] leading-[1.15] font-extrabold tracking-tight text-foreground">
            Help &amp; About
          </h2>
          <p className="text-[13.5px] leading-relaxed text-muted-foreground">
            What&apos;s running, how to drive it from the keyboard, and who to ask.
          </p>
        </div>
        <p className="flex shrink-0 items-center gap-2 rounded-full bg-[#e8f7ef] px-3 py-[7px] text-[12.5px] font-semibold text-[#0f8a55]">
          <span className="size-[7px] rounded-full bg-[#0f8a55]" aria-hidden="true" />
          All systems normal · API, S3 gateway, 4 connectors
        </p>
      </header>

      <AboutPlate workspaceName={workspaceName} />
      <UpdateStrip />
      <ShortcutDeck />
      <SupportRow />
    </div>
  )
}
