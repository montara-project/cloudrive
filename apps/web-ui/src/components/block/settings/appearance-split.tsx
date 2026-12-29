import { IconArrowsHorizontal, IconMoon, IconSun } from '@tabler/icons-react'
import { useState } from 'react'

import { MockDrive } from './appearance-parts'

export function SplitPreview({
  dark,
  compact,
  accent,
}: {
  dark: boolean
  compact: boolean
  accent: string
}) {
  const [position, setPosition] = useState<number>()
  const split = position ?? (dark ? 40.5 : 50)
  return (
    <div className="relative mt-4 @container overflow-hidden rounded-[14px] border shadow-[0_4px_18px_#14243d0d] select-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
      <MockDrive dark={false} compact={compact} accent={accent} />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
        <MockDrive dark compact={compact} accent={accent} />
      </div>
      <div
        className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[#0078d4]"
        style={{ left: split + '%' }}
      />
      <div
        aria-hidden
        className="absolute top-[72px] flex h-7 @min-[540px]:top-1/2 @min-[540px]:h-[38px] w-20 -translate-1/2 items-center justify-center gap-1.5 rounded-full border-2 border-[#0078d4] bg-white text-[#0078d4] shadow-md"
        style={{ left: `clamp(41px, ${split}%, 100% - 41px)` }}
      >
        <IconSun size={15} color="#f59e0b" />
        <IconArrowsHorizontal size={16} />
        <IconMoon size={15} color="#29466b" />
      </div>
      <input
        type="range"
        aria-label="Preview split between light and dark"
        aria-valuetext={`${split}% light, ${100 - split}% dark`}
        min={0}
        max={100}
        step={0.5}
        value={split}
        onChange={(e) => setPosition(e.currentTarget.valueAsNumber)}
        className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0"
      />
    </div>
  )
}
