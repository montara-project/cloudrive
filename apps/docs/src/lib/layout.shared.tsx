import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <>
          <img src="/static/images/cloudrive.png" alt="" width={28} height={28} />
          <span className="text-lg font-semibold tracking-tight">
            Cloud<span className="text-blue-600">rive</span>
          </span>
        </>
      ),
    },
    githubUrl: 'https://github.com/montara-project/cloudrive',
  }
}
