import slugify from 'slugify'

const slugFor = (name: string) => slugify(name, { lower: true, strict: true })

export function nextSlug(previousName: string, currentSlug: string, name: string) {
  return currentSlug === slugFor(previousName) ? slugFor(name) : currentSlug
}
