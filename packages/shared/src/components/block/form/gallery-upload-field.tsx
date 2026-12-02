import {
  IconAlertTriangle,
  IconPhoto,
  IconTrash,
  IconUpload,
  IconX,
  IconZoomIn,
} from '@tabler/icons-react'
import { useSelector } from '@tanstack/react-form'
import {
  type DragEvent,
  type InputHTMLAttributes,
  type Ref,
  useEffect,
  useRef,
  useState,
} from 'react'

import { useFieldContext } from '../../../hooks/form-context'
import {
  type FileMetadata,
  type FileWithPreview,
  formatBytes,
  useFileUpload,
} from '../../../hooks/use-file-upload'
import { cn } from '../../../lib/utils'
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from '../../ui/alert'
import { Button } from '../../ui/button'
import { Field, FieldError } from '../../ui/field'

interface GalleryUploadFieldProps {
  label?: string
  minFiles?: number
  maxFiles?: number
  maxSize?: number
  accept?: string
  multiple?: boolean
  className?: string
  onFilesChange?: (files: FileWithPreview[]) => void
  defaultFiles?: FileMetadata[]
}

function isImageFile(file: File | FileMetadata) {
  return file.type.startsWith('image/')
}

function GalleryDropzone({
  label,
  maxFiles,
  maxSize,
  isInvalid,
  isDragging,
  inputProps,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onOpenDialog,
}: {
  label?: string
  maxFiles: number
  maxSize: number
  isInvalid: boolean
  isDragging: boolean
  inputProps: InputHTMLAttributes<HTMLInputElement> & { ref: Ref<HTMLInputElement> }
  onDragEnter: (e: DragEvent<HTMLElement>) => void
  onDragLeave: (e: DragEvent<HTMLElement>) => void
  onDragOver: (e: DragEvent<HTMLElement>) => void
  onDrop: (e: DragEvent<HTMLElement>) => void
  onOpenDialog: () => void
}) {
  const tone = isInvalid ? 'destructive' : isDragging ? 'active' : 'idle'
  const borderClass =
    tone === 'destructive'
      ? 'border-destructive bg-destructive/5'
      : tone === 'active'
        ? 'border-primary bg-primary/5'
        : 'border-muted-foreground/25 hover:border-muted-foreground/50'
  const badgeClass =
    tone === 'destructive'
      ? 'bg-destructive/10 text-destructive'
      : tone === 'active'
        ? 'bg-primary/10 text-primary'
        : 'bg-muted text-muted-foreground'

  return (
    <div
      className={cn(
        'relative rounded-lg border border-dashed p-8 text-center transition-colors',
        borderClass
      )}
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <input {...inputProps} className="sr-only" />

      <div className="flex flex-col items-center gap-4">
        <div className={cn('flex h-16 w-16 items-center justify-center rounded-full', badgeClass)}>
          <IconPhoto className="h-5 w-5" />
        </div>

        <div className="space-y-2">
          <h3 className={cn('text-lg font-semibold', isInvalid && 'text-destructive')}>
            {label || 'Upload Images'}
          </h3>
          <p className={cn('text-sm', isInvalid ? 'text-destructive' : 'text-muted-foreground')}>
            Drag and drop images here or click to browse
          </p>
          <p className={cn('text-xs', isInvalid ? 'text-destructive/80' : 'text-muted-foreground')}>
            Max size: {formatBytes(maxSize)}, Max files: {maxFiles}
          </p>
        </div>

        <Button
          onClick={onOpenDialog}
          type="button"
          variant="outline"
          className="border-primary text-primary rounded-lg"
        >
          <IconUpload className="text-primary h-4 w-4" />
          Select Images
        </Button>
      </div>
    </div>
  )
}

function GalleryImageGrid({
  files,
  maxFiles,
  onClearAll,
  onPreview,
  onRemove,
}: {
  files: FileWithPreview[]
  maxFiles: number
  onClearAll: () => void
  onPreview: (url: string) => void
  onRemove: (id: string) => void
}) {
  if (files.length === 0) return null

  const totalBytes = files.reduce((acc, file) => acc + file.file.size, 0)

  return (
    <>
      <div className="mt-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h4 className="text-sm font-medium">
            Gallery: {files.length}/{maxFiles}
          </h4>
          <div className="text-muted-foreground text-xs">Total: {formatBytes(totalBytes)}</div>
        </div>
        <Button onClick={onClearAll} type="button" variant="destructive" appearance="ghost">
          <IconTrash />
          <span>Clear All</span>
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
        {files.map((fileItem) => (
          <div key={fileItem.id} className="group relative aspect-square">
            {isImageFile(fileItem.file) && fileItem.preview ? (
              <img
                src={fileItem.preview}
                alt={fileItem.file.name}
                width={800}
                height={800}
                className="h-full w-full rounded-lg border object-cover transition-transform group-hover:scale-105"
              />
            ) : (
              <div className="bg-muted flex h-full w-full items-center justify-center rounded-lg border">
                <IconPhoto className="text-muted-foreground h-8 w-8" />
              </div>
            )}

            <div className="absolute inset-0 flex items-center justify-center gap-2 rounded-lg bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
              {fileItem.preview && (
                <Button
                  onClick={() => onPreview(fileItem.preview!)}
                  variant="secondary"
                  size="icon"
                  className="size-7"
                  type="button"
                  aria-label={`Preview ${fileItem.file.name}`}
                >
                  <IconZoomIn className="opacity-100/80" />
                </Button>
              )}
              <Button
                onClick={() => onRemove(fileItem.id)}
                variant="secondary"
                size="icon"
                className="size-7"
                type="button"
                aria-label={`Remove ${fileItem.file.name}`}
              >
                <IconX className="opacity-100/80" />
              </Button>
            </div>

            <div className="absolute right-0 bottom-0 left-0 rounded-b-lg bg-black/70 p-2 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <p className="truncate text-xs font-medium">{fileItem.file.name}</p>
              <p className="text-xs text-gray-300">{formatBytes(fileItem.file.size)}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function GalleryPreviewModal({ src, onClose }: { src: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-label="Image preview"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      className="fixed inset-0 z-50 m-0 flex h-dvh max-h-none w-dvw max-w-none items-center justify-center border-0 bg-black/80 p-4 backdrop-blur-sm backdrop:bg-transparent"
    >
      <button
        type="button"
        aria-label="Close image preview"
        onClick={onClose}
        className="absolute inset-0 cursor-default border-0 bg-transparent"
      />
      <div className="relative z-10 max-h-full max-w-full">
        <img
          src={src}
          alt="Preview"
          width={800}
          height={800}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
        <Button
          onClick={onClose}
          variant="secondary"
          size="icon"
          aria-label="Close preview"
          className="absolute inset-e-2 top-2 size-7 p-0"
          type="button"
        >
          <IconX className="h-4 w-4" />
        </Button>
      </div>
    </dialog>
  )
}

export default function GalleryUploadField({
  label,
  maxFiles = 3,
  maxSize = 5 * 1024 * 1024,
  accept = 'image/*',
  multiple = true,
  className,
  onFilesChange,
  defaultFiles,
}: GalleryUploadFieldProps) {
  const field = useFieldContext<string>()
  const formErrors = useSelector(field.store, (state) => state.meta.errors)
  const isInvalid = Boolean(formErrors?.length)
  const [selectedImage, setSelectedImage] = useState<string | null>(null)

  const [
    { files, isDragging, errors },
    {
      removeFile,
      clearFiles,
      handleDragEnter,
      handleDragLeave,
      handleDragOver,
      handleDrop,
      openFileDialog,
      getInputProps,
    },
  ] = useFileUpload({
    maxFiles,
    maxSize,
    accept,
    multiple,
    initialFiles: defaultFiles || [],
    onFilesChange,
  })

  const errorsUpload = Array.from(new Set(errors))

  return (
    <Field data-invalid={isInvalid}>
      <div className={cn('w-full max-w-4xl', className)}>
        <GalleryDropzone
          label={label}
          maxFiles={maxFiles}
          maxSize={maxSize}
          isInvalid={isInvalid}
          isDragging={isDragging}
          inputProps={getInputProps()}
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onOpenDialog={openFileDialog}
        />

        <GalleryImageGrid
          files={files}
          maxFiles={maxFiles}
          onClearAll={clearFiles}
          onPreview={setSelectedImage}
          onRemove={removeFile}
        />

        {errorsUpload.length > 0 && (
          <Alert variant="destructive" appearance="light" className="mt-5">
            <AlertIcon>
              <IconAlertTriangle />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>
                {errorsUpload.map((error) => (
                  <p key={error} className="last:mb-0">
                    {error}
                  </p>
                ))}
              </AlertDescription>
            </AlertContent>
          </Alert>
        )}

        {isInvalid && (
          <div className="mt-4">
            <FieldError errors={field.state.meta.errors} />
          </div>
        )}

        {selectedImage && (
          <GalleryPreviewModal src={selectedImage} onClose={() => setSelectedImage(null)} />
        )}
      </div>
    </Field>
  )
}
