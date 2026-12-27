import PageHeader from '@/components/layout/page-header'

import pkg from '../../../../package.json'

export default function HelpContent() {
  return (
    <section className="flex max-w-2xl wrap-anywhere flex-col gap-5 pb-6">
      <PageHeader title="Help &amp; About" />
      <div className="space-y-3 rounded-2xl border bg-card p-3 sm:p-6">
        <h3 className="text-lg font-bold">Cloudrive {pkg.version}</h3>
        <p>
          Press <kbd>Ctrl + K</kbd> or <kbd>⌘ + K</kbd> to search pages and connected storage
          accounts.
        </p>
      </div>
    </section>
  )
}
