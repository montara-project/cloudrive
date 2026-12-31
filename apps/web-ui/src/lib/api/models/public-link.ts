export type PublicLink = {
  id: string
  file_name: string
  created_at: string
  expires_at: string
  has_password: boolean
  max_downloads: number | null
  download_count: number
}

/** Short note about the guards of a link, or an empty string. */
export function linkGuards(link: PublicLink) {
  const { max_downloads: max, download_count: count } = link
  return [
    link.has_password && 'Password',
    max !== null && (count >= max ? 'Download limit reached' : `${count} of ${max} downloads used`),
  ]
    .filter(Boolean)
    .join(' · ')
}
