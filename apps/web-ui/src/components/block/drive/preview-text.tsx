import type { Token } from 'marked'

import { useEffect, useState, type ReactNode } from 'react'

import { PreviewLoading } from './preview-loading'
import { notebook } from './preview-notebook'

export function tableRows(text: string, delimiter: string) {
  const rows: string[][] = []
  let quoted = false,
    cell = '',
    row: string[] = []
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = !quoted
    } else if (!c || (!quoted && (c === delimiter || c === '\n'))) {
      if (row.length < 80) row.push(cell.replace(/\r$/, ''))
      cell = ''
      if (c !== delimiter) {
        rows.push(row)
        row = []
        if (rows.length === 500) break
      }
    } else cell += c
  }
  return rows
}

export function markdown(tokens: Token[], depth = 0): ReactNode {
  if (depth > 30) throw Error('Too deeply nested')
  return tokens.map((t, i) => {
    const nested = () => markdown('tokens' in t && t.tokens ? t.tokens : [], depth + 1)
    switch (t.type) {
      case 'heading':
        return (
          <h3 className="mt-4 text-xl font-semibold" key={i}>
            {nested()}
          </h3>
        )
      case 'paragraph':
        return (
          <p className="my-2" key={i}>
            {nested()}
          </p>
        )
      case 'strong':
        return <strong key={i}>{nested()}</strong>
      case 'em':
        return <em key={i}>{nested()}</em>
      case 'del':
        return <del key={i}>{nested()}</del>
      case 'blockquote':
        return (
          <blockquote className="border-l-2 pl-4" key={i}>
            {nested()}
          </blockquote>
        )
      case 'hr':
        return <hr key={i} />
      case 'br':
        return <br key={i} />
      case 'code':
        return (
          <pre key={i} className="overflow-auto rounded bg-muted p-3">
            {t.text}
          </pre>
        )
      case 'codespan':
        return (
          <code key={i} className="bg-muted">
            {t.text}
          </code>
        )
      case 'list': {
        const List = t.ordered ? 'ol' : 'ul'
        return (
          <List key={i} className={t.ordered ? 'list-decimal pl-5' : 'list-disc pl-5'}>
            {t.items.map((item: { tokens: Token[] }, j: number) => (
              <li key={j}>{markdown(item.tokens, depth + 1)}</li>
            ))}
          </List>
        )
      }
      case 'link':
        return /^https?:\/\//i.test(t.href) ? (
          <a
            key={i}
            className="text-primary underline"
            target="_blank"
            rel="noopener noreferrer"
            href={t.href}
          >
            {nested()}
          </a>
        ) : (
          nested()
        )
      case 'text':
        return t.tokens ? nested() : t.text
      case 'space':
        return null
      default:
        return t.raw
    }
  })
}

const token =
  /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*|#.*|\b(?:import|export|class|if|then|else|for|while|from|def|fn|function|return|func|var|let|const|type|interface|package|public|private|new|async|await|true|false|null|nil|select|where|insert|update|delete|\d+)\b)/gi
export function source(text: string) {
  return (
    <pre className="p-3 text-sm">
      {text.split('\n', 5000).map((line, i) => (
        <div key={i}>
          <span className="mr-4 inline-block w-10 text-right text-muted-foreground select-none">
            {i + 1}
          </span>
          {line.length > 2048 || text.length > 250000
            ? line
            : line.split(token).map((part, j) =>
                j % 2 ? (
                  <span
                    className={
                      /^['"]/.test(part)
                        ? 'text-emerald-600'
                        : /^(#|\/\/)/.test(part)
                          ? 'text-muted-foreground'
                          : 'text-indigo-500'
                    }
                    key={j}
                  >
                    {part}
                  </span>
                ) : (
                  part
                )
              )}
        </div>
      ))}
    </pre>
  )
}

async function renderText(blob: Blob, ext: string) {
  let text = new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer())
  if (text.includes('\0')) throw Error()
  if (ext === 'ipynb') return notebook(text)
  if (ext === 'csv' || ext === 'tsv')
    return (
      <>
        <p className="p-3 text-xs">Up to 500 rows and 80 columns</p>
        <table className="text-sm">
          <tbody>
            {tableRows(text, ext === 'csv' ? ',' : '\t').map((row, i) => (
              <tr key={i} className="first:bg-muted first:font-semibold">
                {row.map((cell, j) => (
                  <td key={j} className="max-w-md border p-2 whitespace-pre-wrap wrap-anywhere">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </>
    )
  if (['md', 'markdown', 'mdwn', 'mkd'].includes(ext) && text.length < 200000) {
    const { lexer } = await import('marked')
    return (
      <article className="mx-auto max-w-3xl p-5 wrap-anywhere">{markdown(lexer(text))}</article>
    )
  }
  if (text.length < 200000) {
    try {
      if (['json', 'geojson', 'topojson', 'webmanifest', 'har'].includes(ext))
        text = JSON.stringify(JSON.parse(text), null, 2)
      if (ext === 'yaml' || ext === 'yml') {
        const { parseDocument } = await import('yaml')
        const doc = parseDocument(text, { schema: 'core' })
        if (!doc.errors.length) text = doc.toString()
      }
    } catch {
      /* Show source when formatting fails. */
    }
  }
  return (
    <>
      {text.split('\n', 5001).length > 5000 && <p>Showing first 5,000 lines</p>}
      {source(text)}
    </>
  )
}
export default function TextView({
  blob,
  extension,
  fail,
}: {
  blob: Blob
  extension: string
  fail: () => void
}) {
  const [view, setView] = useState<ReactNode>()
  useEffect(() => {
    let live = true
    renderText(blob, extension)
      .then((v) => {
        if (live) setView(v)
      })
      .catch(() => {
        if (live) fail()
      })
    return () => {
      live = false
    }
  }, [blob, extension, fail])
  return view ?? <PreviewLoading message="Reading text…" />
}
