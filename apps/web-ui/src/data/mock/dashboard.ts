/** Identity fixtures for the dev-only design preview (/preview). */

export const MOCK_USER = {
  name: 'Ruben Vaccaro',
  email: 'ruben.vaccaro@acme.io',
}

export const MOCK_ORG = {
  id: 'org-preview-acme',
  name: 'Acme Studio',
  slug: 'acme-studio',
}

export const MOCK_WORKSPACES = [
  { id: 'ws-preview-acme-team', name: 'Acme Team', slug: 'acme-team' },
  { id: 'ws-preview-personal', name: 'Personal', slug: 'personal' },
  { id: 'ws-preview-media', name: 'Image / Video', slug: 'image-video' },
]
