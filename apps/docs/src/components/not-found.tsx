import { Link } from '@tanstack/react-router'

export function NotFound() {
  return (
    <div className="text-fd-muted-foreground flex flex-1 flex-col items-center justify-center gap-3 p-16 text-center">
      <h1 className="text-fd-foreground text-2xl font-semibold">404</h1>
      <p className="text-sm">Page not found</p>
      <Link className="text-fd-primary text-sm underline" to="/">
        Back to docs
      </Link>
    </div>
  )
}
