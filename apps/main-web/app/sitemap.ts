import type { MetadataRoute } from 'next'

import { META_URL } from '@/lib/constants/meta'

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${META_URL}/` },
    { url: `${META_URL}/contact`, changeFrequency: 'monthly', priority: 0.7 },
    {
      url: `${META_URL}/terms`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${META_URL}/privacy`,
      lastModified: new Date(),
      changeFrequency: 'yearly',
      priority: 0.3,
    },
  ]
}
