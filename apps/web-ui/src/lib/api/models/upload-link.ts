export type UploadLink = {
  id: string
  folder_id: string
  name: string
  max_files: number
  max_file_size: number
  allowed_types: string[]
  file_count: number
  created_at: string
  expires_at: string
}

/** What a visitor may know about an upload link. */
export type DropInfo = {
  name: string
  expires_at: string
  max_file_size: number
  allowed_types: string[]
  remaining_files: number
}
