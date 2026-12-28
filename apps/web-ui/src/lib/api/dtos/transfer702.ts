export type TransferInput = {
  target: string
  destination: string
  key: string
  id: string
  folder: boolean
  move: boolean
  confirm?: string
}

export type TransferStatus = {
  job: string
  state: 'running' | 'done' | 'failed' | 'cancelled'
  bytes: number
  total: number
  index: number
  count: number
  current: string
  message?: string
}
