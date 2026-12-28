import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js'
import { useEffect, useState } from 'react'

import { PreviewLoading } from './preview-loading'

const listing = (ext: string) =>
  'zip jar war ear apk aab xpi cbz kmz whl vsix nupkg'.split(' ').includes(ext)
type Section = { title: string; rows: string[][] }
const nodes = (el: Document | Element, name: string) =>
  Array.from(el.getElementsByTagNameNS('*', name))

// Drop the declaration before XML parsing. Never resolve a DTD or accept an internal subset.
const htmlDoctype =
  /<!DOCTYPE\s+html(?:\s+PUBLIC\s+(?:"[^"<>[\]]*"|'[^'<>[\]]*')\s+(?:"[^"<>[\]]*"|'[^'<>[\]]*'))?\s*>/i

export function archiveXml(text: string, ext: string) {
  if (ext === 'epub') text = text.replace(htmlDoctype, '')
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || text.split('<', 300001).length > 300000) throw Error()
  return text
}

// Limit actual decompressed bytes in addition to the sizes in the ZIP directory.
// No paths are extracted to disk, no relationships or embedded objects are opened.
export async function readArchive(blob: Blob, ext: string, signal: AbortSignal) {
  const zip = new ZipReader(new BlobReader(blob), { useWebWorkers: false })
  let remaining = 8 * 1024 * 1024
  const files = new Map<string, FileEntry>()
  async function xml(name: string) {
    const entry = files.get(name)
    if (!entry || entry.encrypted || entry.uncompressedSize > remaining) throw Error()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let text = ''
    await entry.getData(
      new WritableStream<Uint8Array>({
        write(chunk) {
          remaining -= chunk.length
          if (remaining < 0) throw Error()
          text += decoder.decode(chunk, { stream: true })
        },
      }),
      { signal, checkSignature: true }
    )
    text += decoder.decode()
    const doc = new DOMParser().parseFromString(archiveXml(text, ext), 'application/xml')
    if (doc.querySelector('parsererror')) throw Error()
    // Bound repeated textContent traversal even for malicious nested paragraphs.
    const walk = doc.createTreeWalker(doc, NodeFilter.SHOW_ELEMENT)
    while (walk.nextNode()) {
      let depth = 0
      for (let el = walk.currentNode.parentElement; el; el = el.parentElement) {
        if (++depth > 64) throw Error()
      }
    }
    return doc
  }
  try {
    const rows: string[][] = []
    for await (const entry of zip.getEntriesGenerator()) {
      if (rows.length >= 2000 && listing(ext)) break
      if (entry.filename.length > 4096) throw Error()
      if (signal.aborted || rows.length >= 2000) throw Error()
      rows.push([entry.filename, entry.uncompressedSize + ' B'])
      if (!entry.directory) files.set(entry.filename, entry)
    }
    if (listing(ext))
      return [
        {
          title:
            rows.length === 2000 ? 'Archive contents · first 2,000 entries' : 'Archive contents',
          rows,
        },
      ]
    const sections: Section[] = []
    let output = 2000000
    let cells = 50000
    function bounded(value: string) {
      output -= value.length
      if (output < 0 || --cells < 0) throw Error()
      return value
    }
    const paragraphs = (doc: Document | Element) =>
      Array.from(doc.getElementsByTagName('*'))
        .filter((el) => el.localName === 'p' || el.localName === 'h')
        .slice(0, 3000)
        .map((p) => [bounded(p.textContent ?? '')])
    const names = (re: RegExp) =>
      [...files.keys()]
        .filter((n) => re.test(n))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
        .slice(0, 100)
    if (ext === 'epub') {
      // Read local XHTML as XML in filename order. Never load the spine,
      // stylesheets or image references into the live document.
      const container = await xml('META-INF/container.xml')
      if (!nodes(container, 'rootfile').length) throw Error()
      for (const name of names(/\.x?html$/i)) {
        const doc = await xml(name)
        const body = nodes(doc, 'body')[0]
        if (!body) continue
        const rows = Array.from(body.getElementsByTagName('*'))
          .filter((el) => /^(p|h[1-6]|li|pre|blockquote)$/.test(el.localName))
          .slice(0, 3000)
          .map((el) => [bounded(el.textContent ?? '')])
        if (rows.length) sections.push({ title: name, rows })
      }
    } else if (['docx', 'docm', 'dotx', 'dotm'].includes(ext))
      sections.push({ title: 'Document', rows: paragraphs(await xml('word/document.xml')) })
    else if (['pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'potm'].includes(ext)) {
      for (const name of names(/^ppt\/slides\/slide\d+\.xml$/))
        sections.push({
          title: 'Slide ' + (sections.length + 1),
          rows: paragraphs(await xml(name)),
        })
    } else if (['xlsx', 'xlsm', 'xltx', 'xltm'].includes(ext)) {
      const strings = files.has('xl/sharedStrings.xml')
        ? nodes(await xml('xl/sharedStrings.xml'), 'si').map((n) => n.textContent ?? '')
        : []
      for (const name of names(/^xl\/worksheets\/sheet\d+\.xml$/)) {
        const sheet = await xml(name)
        sections.push({
          title: 'Sheet ' + (sections.length + 1),
          rows: nodes(sheet, 'row')
            .slice(0, 500)
            .map((row) =>
              nodes(row, 'c')
                .slice(0, 80)
                .map((cell) => {
                  const value =
                    nodes(cell, 'v')[0]?.textContent ?? nodes(cell, 'is')[0]?.textContent ?? ''
                  return bounded(
                    (cell.getAttribute('r') ?? '') +
                      ' ' +
                      (cell.getAttribute('t') === 's' ? (strings[Number(value)] ?? '') : value)
                  )
                })
            ),
        })
      }
    } else {
      const doc = await xml('content.xml')
      if (ext === 'ods' || ext === 'ots') {
        for (const table of nodes(doc, 'table').slice(0, 100))
          sections.push({
            title: table.getAttribute('table:name') || 'Sheet',
            rows: nodes(table, 'table-row')
              .slice(0, 500)
              .map((row) =>
                nodes(row, 'table-cell')
                  .slice(0, 80)
                  .map((cell) => bounded(cell.textContent ?? ''))
              ),
          })
      } else if (['odp', 'odg', 'otp', 'otg'].includes(ext)) {
        for (const page of nodes(doc, 'page').slice(0, 100))
          sections.push({ title: 'Page ' + (sections.length + 1), rows: paragraphs(page) })
      } else sections.push({ title: 'Document', rows: paragraphs(doc) })
    }
    if (!sections.some((s) => s.rows.some((r) => r.some(Boolean)))) throw Error()
    return sections
  } finally {
    await zip.close()
  }
}

export default function Archive({
  blob,
  extension,
  fail,
}: {
  blob: Blob
  extension: string
  fail: () => void
}) {
  const [pages, setPages] = useState<Section[]>([])
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    readArchive(blob, extension, controller.signal)
      .then(setPages)
      .catch(() => {
        if (!controller.signal.aborted) fail()
      })
    return () => controller.abort()
  }, [blob, extension, fail])
  const section = pages[index]
  return section ? (
    <article className="mx-auto max-w-5xl p-4">
      {!listing(extension) && (
        <p className="mb-3 text-xs text-muted-foreground">
          Text and saved values in archive filename order · up to 100 slides or sheets, 500 rows ×
          80 cells, 3,000 paragraphs per section
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {pages.length > 1 && (
          <button disabled={!index} onClick={() => setIndex(index - 1)}>
            Previous
          </button>
        )}
        <h3 className="font-semibold wrap-anywhere">{section.title}</h3>
        {pages.length > 1 && (
          <button disabled={index + 1 >= pages.length} onClick={() => setIndex(index + 1)}>
            Next
          </button>
        )}
      </div>
      <table className="text-sm">
        <tbody>
          {section.rows.map((row, i) => (
            <tr key={i}>
              {row.map((value, j) => (
                <td className="border-b p-2 whitespace-pre-wrap wrap-anywhere" key={j}>
                  {value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  ) : (
    <PreviewLoading message="Opening archive…" />
  )
}
