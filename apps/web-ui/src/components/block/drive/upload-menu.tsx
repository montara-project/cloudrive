import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconChevronDown, IconFileUpload, IconFolderUp, IconUpload } from '@tabler/icons-react'
import { type ComponentProps, useEffect, useRef } from 'react'
import { toast } from 'sonner'

import { droppedFiles } from './folder-upload'

type Select = (files: File[]) => void

function drop(data: DataTransfer, select: Select) {
  void droppedFiles(data).then(
    (files) => {
      if (files.length) select(files)
      else toast.info('No files found in this folder.')
    },
    () => toast.error('Could not read the dropped files. Try the folder picker.')
  )
}

export function useUploadDrop(select?: Select) {
  useEffect(() => {
    if (!select) return
    function drag(e: DragEvent) {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (
        e.target instanceof Element &&
        (!e.target.closest('#app-main') ||
          e.target.closest('[data-read-only], [role=dialog], [role=alertdialog], dialog'))
      ) {
        e.dataTransfer.dropEffect = 'none'
        return
      }
      if (e.type === 'drop' && select) drop(e.dataTransfer, select)
    }
    window.addEventListener('dragover', drag)
    window.addEventListener('drop', drag)
    return () => {
      window.removeEventListener('dragover', drag)
      window.removeEventListener('drop', drag)
    }
  })
}

type Props = ComponentProps<typeof Button> & {
  choose: Select
  chosenFiles?: File[]
  compact?: boolean
  beforeFiles?: (open: (send: Select) => void) => void
}

export function UploadMenu({ choose, chosenFiles, compact, beforeFiles, ...button }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const destination = useRef<Select | null>(null)
  const open = (send: Select) => {
    destination.current = send
    input.current?.click()
  }
  const onChange: React.ChangeEventHandler<HTMLInputElement> = (e) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    const send = e.target === input.current ? destination.current : null
    destination.current = null
    if (e.target === folder.current && files.some((file) => !file.webkitRelativePath)) {
      toast.error('This browser did not provide folder paths. Try dragging the folder here.')
      return
    }
    if (files.length) (send ?? choose)(files)
  }
  if (chosenFiles?.length)
    return (
      <Button type="button" {...button} onClick={() => choose(chosenFiles)}>
        <IconUpload />
        Upload here
      </Button>
    )
  return (
    <>
      <input
        hidden
        multiple
        type="file"
        ref={input}
        aria-label="Files to upload"
        onChange={onChange}
      />
      <input
        hidden
        multiple
        type="file"
        ref={folder}
        aria-label="Folder to upload"
        {...{ webkitdirectory: '' }}
        onChange={onChange}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            aria-label="Upload"
            {...button}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.stopPropagation()
              e.preventDefault()
              if (!button.disabled) drop(e.dataTransfer, choose)
            }}
          >
            <IconUpload />
            <span className={compact ? 'max-sm:hidden' : ''}>Upload</span>
            <IconChevronDown className={compact ? 'max-sm:hidden size-4' : 'size-4'} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            className="max-md:min-h-11"
            onSelect={() => (beforeFiles ? beforeFiles(open) : open(choose))}
          >
            <IconFileUpload />
            Upload files
          </DropdownMenuItem>
          <DropdownMenuItem className="max-md:min-h-11" onSelect={() => folder.current?.click()}>
            <IconFolderUp />
            Upload folder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
