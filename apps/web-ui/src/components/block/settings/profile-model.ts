import type { User } from '@/lib/api/models/user'

export function profileDraft(user: User) {
  return {
    name: [user.first_name, user.last_name].filter(Boolean).join(' '),
    job_title: user.job_title ?? '',
    bio: user.bio ?? '',
    phone: user.phone ?? '',
  }
}

export type ProfileDraft = ReturnType<typeof profileDraft>

const labels = { name: 'Full name', job_title: 'Job title', bio: 'Bio', phone: 'Phone number' }

export function changedFields(value: ProfileDraft, saved: ProfileDraft) {
  return (Object.keys(labels) as (keyof ProfileDraft)[])
    .filter((key) => value[key].trim() !== saved[key].trim())
    .map((key) => labels[key])
}

export function profilePayload(value: ProfileDraft, user: User) {
  const name = value.name.trim()
  const [first, ...rest] = name.split(/\s+/)
  // Preserve multi-word given names when only another field was edited.
  const unchanged = name === profileDraft(user).name.trim()
  return {
    first_name: unchanged ? user.first_name : first,
    last_name: unchanged ? (user.last_name ?? '') : rest.join(' '),
    job_title: value.job_title.trim(),
    bio: value.bio.trim(),
    phone: value.phone.trim(),
  }
}
