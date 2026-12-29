const rows = [
  'esc 1 2 3 4 5 6 7 8 9 0 - = delete',
  'tab Q W E R T Y U I O P [ ] \\',
  "caps A S D F G H J K L ; ' return",
  'shift Z X C V B N M , . / shift',
  'fn ctrl opt ⌘ space ⌘ opt ← arrows →',
]

const widths: Record<string, number> = {
  esc: 57,
  delete: 57,
  tab: 57,
  '\\': 57,
  caps: 67,
  return: 88,
  shift: 88,
  '⌘': 47,
  space: 221,
}

export default function HelpKeyboard() {
  return (
    <div aria-hidden className="@container w-full max-w-[630px] select-none">
      <div className="flex aspect-[630/220] flex-col gap-[0.8cqw] rounded-[2.3cqw] border border-[#c6daef] bg-[#dce7f5] p-[1.45cqw] shadow-[0_6px_16px_#0c386411] dark:border-slate-600 dark:bg-slate-700">
        {rows.map((row, i) => (
          <div key={row} className="flex min-h-0 flex-1 gap-[0.8cqw]">
            {row.split(' ').map((key, j) => {
              const highlighted = key === 'K' || (key === '⌘' && j === 3)
              const size = i === 3 && j === 11 ? 108 : (widths[key] ?? 36)
              return (
                <div
                  key={key + j}
                  style={{ flex: size }}
                  className="flex min-w-0 flex-col gap-[0.4cqw]"
                >
                  {(key === 'arrows' ? ['↑', '↓'] : [key]).map((label) => (
                    <span
                      key={label}
                      data-highlight={highlighted}
                      className="grid min-h-0 flex-1 place-items-center rounded-[0.9cqw] bg-white text-[2cqw] leading-none font-bold text-[#395477] shadow-[0_0.36cqw_#b5c9df] data-[highlight=true]:bg-[#0078d4] data-[highlight=true]:text-[2.5cqw] data-[highlight=true]:font-extrabold data-[highlight=true]:text-white data-[highlight=true]:shadow-[0_0.36cqw_#0066b5] dark:bg-slate-800 dark:text-slate-100 dark:shadow-[0_0.36cqw_#0f172a]"
                    >
                      {label === 'space' ? '' : label}
                    </span>
                  ))}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
