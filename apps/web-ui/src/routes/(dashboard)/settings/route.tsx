import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/(dashboard)/settings')({
  // Panels read these through nuqs; declared here so typed links to any settings page compile.
  validateSearch: (search: Record<string, unknown>) =>
    search as { view?: string; org?: string; ws?: string; bucket?: string; account?: string },
  component: () => (
    // The dashboard container owns page width and padding, so panels drop their own.
    <div className="min-w-0 [&>*]:max-w-none! [&>*]:py-0!">
      <Outlet />
    </div>
  ),
})
