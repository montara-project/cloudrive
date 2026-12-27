import pkg from '../../../../package.json'

export default function HelpContent() {
  return (
    <section className="flex max-w-2xl flex-col gap-5 py-6">
      <h2 className="font-nunito text-[26px] font-extrabold">Help &amp; About</h2>
      <div className="space-y-3 rounded-2xl border bg-card p-6">
        <h3 className="text-lg font-bold">Cloudrive {pkg.version}</h3>
        <p>
          Press <kbd>Ctrl + K</kbd> or <kbd>⌘ + K</kbd> to search pages and connected storage
          accounts.
        </p>
      </div>
    </section>
  )
}
