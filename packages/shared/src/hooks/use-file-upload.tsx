import type React from 'react'

import {
  type ChangeEvent,
  type DragEvent,
  type InputHTMLAttributes,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'

export type FileMetadata = {
  name: string
  size: number
  type: string
  url: string
  id: string
}

export type FileWithPreview = {
  file: File | FileMetadata
  id: string
  preview?: string
}

export type FileUploadOptions = {
  maxFiles?: number
  maxSize?: number
  accept?: string
  multiple?: boolean
  initialFiles?: FileMetadata[]
  onFilesChange?: (files: FileWithPreview[]) => void
  onFilesAdded?: (addedFiles: FileWithPreview[]) => void
  onError?: (errors: string[]) => void
}

export type FileUploadState = {
  files: FileWithPreview[]
  isDragging: boolean
  errors: string[]
}

export type FileUploadActions = {
  addFiles: (files: FileList | File[]) => void
  removeFile: (id: string) => void
  clearFiles: () => void
  clearErrors: () => void
  handleDragEnter: (e: DragEvent<HTMLElement>) => void
  handleDragLeave: (e: DragEvent<HTMLElement>) => void
  handleDragOver: (e: DragEvent<HTMLElement>) => void
  handleDrop: (e: DragEvent<HTMLElement>) => void
  handleFileChange: (e: ChangeEvent<HTMLInputElement>) => void
  openFileDialog: () => void
  getInputProps: (
    props?: InputHTMLAttributes<HTMLInputElement>
  ) => InputHTMLAttributes<HTMLInputElement> & {
    ref: React.Ref<HTMLInputElement>
  }
}

export const useFileUpload = (
  options: FileUploadOptions = {}
): [FileUploadState, FileUploadActions] => {
  const {
    maxFiles = Number.POSITIVE_INFINITY,
    maxSize = Number.POSITIVE_INFINITY,
    accept = '*',
    multiple = false,
    initialFiles = [],
    onFilesChange,
    onFilesAdded,
    onError,
  } = options

  const [state, setState] = useState<FileUploadState>(() => ({
    files: initialFiles.map((file) => ({
      file,
      id: file.id,
      preview: file.url,
    })),
    isDragging: false,
    errors: [],
  }))

  const inputRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<FileWithPreview[]>(state.files)
  const revokersRef = useRef<Map<string, () => void>>(new Map())

  const revokePreview = useCallback((url?: string) => {
    if (!url) return
    const revoke = revokersRef.current.get(url)
    if (!revoke) return
    revoke()
    revokersRef.current.delete(url)
  }, [])

  useEffect(() => {
    const revokers = revokersRef.current
    return () => {
      for (const revoke of revokers.values()) {
        revoke()
      }
      revokers.clear()
    }
  }, [])

  const validateFile = useCallback(
    (file: File | FileMetadata): string | null => {
      if (file.size > maxSize) {
        return `File "${file.name}" exceeds the maximum size of ${formatBytes(maxSize)}.`
      }

      if (accept !== '*') {
        const acceptedTypes = accept.split(',').map((type) => type.trim())
        const fileType = file.type || ''
        const fileExtension = `.${file.name.split('.').pop()}`

        const isAccepted = acceptedTypes.some((type) => {
          if (type.startsWith('.')) {
            return fileExtension.toLowerCase() === type.toLowerCase()
          }
          if (type.endsWith('/*')) {
            const baseType = type.split('/')[0]
            return fileType.startsWith(`${baseType}/`)
          }
          return fileType === type
        })

        if (!isAccepted) {
          return `File "${file.name}" is not an accepted file type.`
        }
      }

      return null
    },
    [accept, maxSize]
  )

  const generateUniqueId = useCallback((file: File | FileMetadata): string => {
    if (file instanceof File) {
      return `${file.name}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
    }
    return file.id
  }, [])

  const clearFiles = useCallback(() => {
    for (const file of filesRef.current) {
      revokePreview(file.preview)
    }

    if (inputRef.current) {
      inputRef.current.value = ''
    }

    filesRef.current = []
    setState((prev) => ({
      ...prev,
      files: [],
      errors: [],
    }))
    onFilesChange?.([])
  }, [onFilesChange, revokePreview])

  const addFiles = useCallback(
    (newFiles: FileList | File[]) => {
      if (!newFiles || newFiles.length === 0) return

      const newFilesArray = Array.from(newFiles)
      const errors: string[] = []

      let currentFiles = filesRef.current
      if (!multiple) {
        for (const file of currentFiles) {
          revokePreview(file.preview)
        }
        currentFiles = []
      }

      if (
        multiple &&
        maxFiles !== Number.POSITIVE_INFINITY &&
        currentFiles.length + newFilesArray.length > maxFiles
      ) {
        errors.push(`You can only upload a maximum of ${maxFiles} files.`)
        setState((prev) => ({ ...prev, errors }))
        onError?.(errors)
        if (inputRef.current) {
          inputRef.current.value = ''
        }
        return
      }

      const validFiles: FileWithPreview[] = []

      for (const file of newFilesArray) {
        if (multiple) {
          const isDuplicate = currentFiles.some(
            (existingFile) =>
              existingFile.file.name === file.name && existingFile.file.size === file.size
          )
          if (isDuplicate) continue
        }

        if (file.size > maxSize) {
          errors.push(
            multiple
              ? `Some files exceed the maximum size of ${formatBytes(maxSize)}.`
              : `File exceeds the maximum size of ${formatBytes(maxSize)}.`
          )
          continue
        }

        const error = validateFile(file)
        if (error) {
          errors.push(error)
        } else {
          const previewUrl = URL.createObjectURL(file)
          revokersRef.current.set(previewUrl, () => URL.revokeObjectURL(previewUrl))
          validFiles.push({
            file,
            id: generateUniqueId(file),
            preview: previewUrl,
          })
        }
      }

      if (validFiles.length > 0) {
        const nextFiles = !multiple ? validFiles : [...currentFiles, ...validFiles]
        filesRef.current = nextFiles
        setState((prev) => ({
          ...prev,
          files: nextFiles,
          errors,
        }))
        onFilesAdded?.(validFiles)
        onFilesChange?.(nextFiles)
      } else if (errors.length > 0) {
        if (!multiple) {
          filesRef.current = []
        }
        setState((prev) => ({
          ...prev,
          files: multiple ? prev.files : [],
          errors,
        }))
        onError?.(errors)
      } else {
        setState((prev) => ({ ...prev, errors: [] }))
      }

      if (inputRef.current) {
        inputRef.current.value = ''
      }
    },
    [
      maxFiles,
      multiple,
      maxSize,
      validateFile,
      generateUniqueId,
      revokePreview,
      onFilesChange,
      onFilesAdded,
      onError,
    ]
  )

  const removeFile = useCallback(
    (id: string) => {
      const fileToRemove = filesRef.current.find((file) => file.id === id)
      revokePreview(fileToRemove?.preview)

      const nextFiles = filesRef.current.filter((file) => file.id !== id)
      filesRef.current = nextFiles
      setState((prev) => ({
        ...prev,
        files: nextFiles,
        errors: [],
      }))
      onFilesChange?.(nextFiles)
    },
    [onFilesChange, revokePreview]
  )

  const clearErrors = useCallback(() => {
    setState((prev) => ({
      ...prev,
      errors: [],
    }))
  }, [])

  const handleDragEnter = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setState((prev) => ({ ...prev, isDragging: true }))
  }, [])

  const handleDragLeave = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()

    if (e.currentTarget.contains(e.relatedTarget as Node)) {
      return
    }

    setState((prev) => ({ ...prev, isDragging: false }))
  }, [])

  const handleDragOver = useCallback((e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback(
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault()
      e.stopPropagation()
      setState((prev) => ({ ...prev, isDragging: false }))

      if (inputRef.current?.disabled) {
        return
      }

      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        if (!multiple) {
          const file = e.dataTransfer.files[0]
          addFiles([file])
        } else {
          addFiles(e.dataTransfer.files)
        }
      }
    },
    [addFiles, multiple]
  )

  const handleFileChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        addFiles(e.target.files)
      }
    },
    [addFiles]
  )

  const openFileDialog = useCallback(() => {
    if (inputRef.current) {
      inputRef.current.click()
    }
  }, [])

  const getInputProps = useCallback(
    (props: InputHTMLAttributes<HTMLInputElement> = {}) => {
      return {
        ...props,
        type: 'file' as const,
        onChange: handleFileChange,
        accept: props.accept || accept,
        multiple: props.multiple !== undefined ? props.multiple : multiple,
        ref: inputRef,
      }
    },
    [accept, multiple, handleFileChange]
  )

  return [
    state,
    {
      addFiles,
      removeFile,
      clearFiles,
      clearErrors,
      handleDragEnter,
      handleDragLeave,
      handleDragOver,
      handleDrop,
      handleFileChange,
      openFileDialog,
      getInputProps,
    },
  ]
}

// Helper function to format bytes to human-readable format
export const formatBytes = (bytes: number, decimals = 2): string => {
  if (bytes === 0) return '0 Bytes'

  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB']

  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return Number.parseFloat((bytes / k ** i).toFixed(dm)) + sizes[i]
}
