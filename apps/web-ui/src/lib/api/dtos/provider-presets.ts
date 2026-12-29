export type ProviderPreset = {
  kind: 'b2' | 'mega' | 'terabox' | 's3'
  name: string
  endpoint?: string
  region?: string
}
