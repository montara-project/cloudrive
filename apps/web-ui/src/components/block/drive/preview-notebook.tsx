// Notebook content is untrusted. Only read cell source and saved text outputs.
// In particular, never instantiate a kernel, HTML renderer, widget or attachment.
function multiline(value: unknown) {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.every((line) => typeof line === 'string')) return value.join('')
  throw Error('Invalid notebook text')
}

function outputText(output: unknown) {
  if (!output || typeof output !== 'object') throw Error('Invalid output')
  if ('text' in output) return multiline(output.text)
  if ('traceback' in output && Array.isArray(output.traceback)) {
    if (!output.traceback.every((line) => typeof line === 'string')) throw Error()
    return output.traceback.join('\n')
  }
  if (
    'data' in output &&
    output.data &&
    typeof output.data === 'object' &&
    'text/plain' in output.data
  )
    return multiline(output.data['text/plain'])
  return '[Rich output omitted]'
}

export function notebook(text: string) {
  const doc = JSON.parse(text)
  if (doc?.nbformat !== 4 || !Array.isArray(doc.cells)) throw Error('Invalid notebook')
  return (
    <article className="mx-auto max-w-4xl space-y-4 p-4">
      <p className="text-sm text-muted-foreground">
        Notebook · source and saved text only · up to 500 cells and 50 outputs per cell
      </p>
      {doc.cells.slice(0, 500).map((cell: unknown, index: number) => {
        if (!cell || typeof cell !== 'object' || !('cell_type' in cell) || !('source' in cell))
          throw Error('Invalid cell')
        const kind = cell.cell_type
        if (kind !== 'code' && kind !== 'markdown' && kind !== 'raw') throw Error('Invalid type')
        const outputs = kind === 'code' && 'outputs' in cell ? cell.outputs : []
        if (!Array.isArray(outputs)) throw Error('Invalid outputs')
        return (
          <section key={index} className="overflow-hidden rounded-md border">
            <h3 className="px-3 py-2 text-xs font-semibold uppercase">
              {kind} · {index + 1}
            </h3>
            <pre className="bg-muted p-3 text-sm whitespace-pre-wrap wrap-anywhere">
              {multiline(cell.source)}
            </pre>
            {outputs.length > 0 && (
              <pre className="border-t p-3 text-sm whitespace-pre-wrap wrap-anywhere">
                {outputs.slice(0, 50).map(outputText).join('\n')}
              </pre>
            )}
          </section>
        )
      })}
    </article>
  )
}
