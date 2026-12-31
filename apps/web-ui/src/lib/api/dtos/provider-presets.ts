export type ProviderPreset = {
  kind: 'b2' | 'mega' | 'terabox' | 'proton_drive' | 'pcloud' | 'cloudgate' | 's3'
  name: string
  endpoint?: string
  region?: string
}
