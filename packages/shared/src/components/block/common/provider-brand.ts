export function providerBrandName(slug?: string | null, name?: string | null): string {
  if (name) return name
  if (!slug) return 'Storage'
  return slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
