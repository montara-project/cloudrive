import { IconPlayerPlay } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import type { CategoryEntry } from '@/lib/api/services/types/s3'

import { previewQuery } from '@/lib/api/queries/drive-preview'
import { apiURL, bindPreviewURL } from '@/lib/api/services/drive-preview'
import { externalSource } from '@/lib/category-sources'

import FileIcon from '../dashboard/file-icon'
import { readKey } from './preview-format'

type Props = { wsId: string; file: CategoryEntry }

export function ThumbnailImage({ src }: { src: string }) {
  const [broken, setBroken] = useState(false)
  return broken ? null : (
    <img
      alt=""
      src={src}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
      className="absolute inset-0 h-full w-full object-cover"
    />
  )
}

// Recent files carry no signed URL, so their bytes come through the API client.
function GoogleThumbnail({ wsId, file }: Props) {
  const external = externalSource(file)
  const key = external ? readKey(file.name) : file.prefix + file.name
  const { data } = useQuery(
    previewQuery(wsId, file.account_id, key, file.id, 2, true, external && file.id)
  )
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (data?.type.startsWith('image/')) return bindPreviewURL(data, setUrl)
  }, [data])
  return url ? <ThumbnailImage key={url} src={url} /> : null
}

export function CategoryThumbnail({
  wsId,
  file,
  enabled,
  small,
  tile,
}: Props & { enabled: boolean; small?: boolean; tile?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const supported = enabled && file.provider_slug === 'google_drive' && !!file.id
  useEffect(() => {
    if (!supported || !ref.current) return
    let timer: ReturnType<typeof setTimeout>
    // Wait a moment so that files scrolled past never start a request.
    const observer = new IntersectionObserver(
      (entries) => {
        const shown = entries[entries.length - 1].isIntersecting
        clearTimeout(timer)
        timer = setTimeout(() => setVisible(shown), shown ? 150 : 0)
      },
      { rootMargin: '200px' }
    )
    observer.observe(ref.current)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [supported])
  return (
    <span
      ref={ref}
      className={
        tile
          ? 'relative grid size-full place-items-center overflow-hidden bg-muted'
          : small
            ? 'relative grid size-[30px] shrink-0 place-items-center overflow-hidden rounded-lg bg-muted'
            : 'relative grid aspect-[302/144] w-full place-items-center overflow-hidden rounded-xl bg-muted'
      }
    >
      <FileIcon
        fileName={file.name}
        contentType={file.content_type}
        className={small ? 'size-[30px]' : 'size-14 rounded-xl [&_svg]:size-7'}
      />
      {supported &&
        visible &&
        (file.thumbnail_url ? (
          <ThumbnailImage key={file.thumbnail_url} src={apiURL(file.thumbnail_url)} />
        ) : (
          <GoogleThumbnail wsId={wsId} file={file} />
        ))}
      {!small && !tile && file.category === 'video' && (
        <span className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/75 px-2 py-1 text-xs font-bold text-white">
          <IconPlayerPlay className="size-3" />
          Video
        </span>
      )}
    </span>
  )
}
