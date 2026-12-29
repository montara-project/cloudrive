export type View = {
  q: string
  provider: string
  pool: string
  status: string
  filter: string
  group: string
  sort: string
  dir: string
  label: string
}

export type Preferences = {
  revision: number
  labels: Record<string, string[]>
  views: { name: string; view: View }[]
}
