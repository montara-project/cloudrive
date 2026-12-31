import { IconBrandGithub } from '@tabler/icons-react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Bug,
  ChevronDown,
  Cloud,
  Copy,
  HardDrive,
  Link2,
  Scale,
  Search,
  Users,
} from 'lucide-react'
import { useContext, useState } from 'react'
import { toast } from 'sonner'

import { SearchOpenContext } from '@/components/layout/global-search'
import { useWorkspaceContext } from '@/hooks/use-workspace-context'

import pkg from '../../../../package.json'
import HelpKeyboard from './help-keyboard'

const repository = 'https://github.com/montara-project/cloudrive'
const questions = [
  [
    Cloud,
    'How do I connect a storage account?',
    'In Storage, select your provider and choose Connect account. If your provider isn’t listed, choose Add provider first.',
    'Storage',
    '/settings/storage',
  ],
  [
    Search,
    'Why can’t I find a file in search?',
    'Check that you’re in the right workspace. In Sync & Indexing, look for your account and check whether Cloudrive is still indexing its files.',
    'Sync & Indexing',
    '/settings/sync',
  ],
  [
    Link2,
    'How do I stop sharing a public link?',
    'In Sharing & Links, find the file and choose Revoke. Confirm to stop anyone from using that link.',
    'Sharing & Links',
    '/settings/sharing',
  ],
  [
    Users,
    'How do I invite a teammate?',
    'Organization owners and admins can choose Invite member in Organizations. Enter your teammate’s email address, select a role and create the invitation.',
    'Organizations',
    '/settings/organizations',
  ],
  [
    HardDrive,
    'Where can I check my storage usage?',
    'Open Storage to see how much space your connected accounts use. Some providers don’t report a storage limit.',
    'Storage',
    '/settings/storage',
  ],
] as const
const resources = [
  [Bug, 'Report an issue', '/issues/new'],
  [IconBrandGithub, 'View source on GitHub', ''],
  [Scale, 'MIT License', '/blob/HEAD/LICENSE.md'],
] as const
const action =
  'inline-flex items-center gap-2 text-[14.5px] font-extrabold text-[#006cc2] hover:underline dark:text-sky-300'
const heading = 'text-xl leading-7 font-extrabold'
const external = { target: '_blank', rel: 'noopener noreferrer' }

export default function HelpContent() {
  const setOpen = useContext(SearchOpenContext)
  return (
    <div className="@container font-nunito text-[15px] font-semibold text-[#14243d] [--muted-foreground:#526781] [--border:#dfe8f2] dark:text-foreground dark:[--muted-foreground:#afc1db] dark:[--border:#304158]">
      <div className="mx-auto max-w-[1140px] space-y-[30px] wrap-anywhere pt-2 pb-4 md:pt-[22px]">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[30px] leading-[42px] font-black tracking-tight max-sm:text-2xl">
              Help &amp; About
            </h1>
            <p className="mt-[5px] text-[15.5px] leading-[22px] text-muted-foreground">
              Find answers to common questions and check your Cloudrive version.
            </p>
          </div>
          <a
            href="https://docs.cloudrive.us.ci"
            {...external}
            className={action + ' min-h-[42px] rounded-full border px-[18px] hover:bg-muted'}
          >
            <BookOpen size={17} /> Documentation
          </a>
        </header>
        <section className="grid items-center gap-[34px] rounded-2xl bg-[#edf5ff] px-5 py-6 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(58.56%,630px)] @min-[52rem]:px-8 @min-[52rem]:py-[30px] dark:bg-[#162c46]">
          <div className="space-y-5">
            <div>
              <h2 className="text-2xl leading-[34px] font-black tracking-tight">Quick search</h2>
              <p className="mt-[7px] text-[15.5px] leading-[23px] text-[#385a80] dark:text-slate-300">
                Search for files, pages and connected storage accounts from anywhere in Cloudrive.
              </p>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm font-bold text-[#385a80] dark:text-slate-300 [&_kbd]:grid [&_kbd]:h-[30px] [&_kbd]:min-w-[30px] [&_kbd]:place-items-center [&_kbd]:rounded-md [&_kbd]:border [&_kbd]:border-[#c8dbef] [&_kbd]:bg-background [&_kbd]:px-2 [&_kbd]:font-nunito [&_kbd]:font-extrabold [&_kbd]:text-foreground [&_kbd]:shadow-[0_2px_#b9cfe6]">
              <span className="flex items-center gap-[7px]">
                <kbd>⌘</kbd>
                <kbd>K</kbd> on Mac
              </span>
              <span className="flex items-center gap-[7px]">
                <kbd>Ctrl</kbd>
                <kbd>K</kbd> on Windows
              </span>
            </div>
            <button
              type="button"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#0078d4] px-[19px] text-[14.5px] font-extrabold text-white hover:bg-[#006abb] max-sm:min-h-11"
              onClick={() => setOpen(true)}
            >
              <Search size={17} /> Open search
            </button>
          </div>
          <HelpKeyboard />
        </section>
        <div className="grid items-start gap-8 @min-[52rem]:grid-cols-[minmax(0,1fr)_min(35%,390px)] @min-[66rem]:gap-14">
          <Questions />
          <About />
        </div>
      </div>
    </div>
  )
}

function Questions() {
  const [active, setActive] = useState(0)
  const { orgId, wsId } = useWorkspaceContext()
  return (
    <section>
      <h2 className={heading + ' mb-[9px]'}>Common questions</h2>
      {questions.map(([Icon, question, answer, label, to], i) => (
        <div className="border-b" key={question}>
          <h3>
            <button
              type="button"
              aria-expanded={i === active}
              aria-controls={'answer-' + i}
              onClick={() => setActive(i === active ? -1 : i)}
              className="group flex min-h-[58px] w-full items-center gap-[15px] px-0.5 py-3 text-left text-base leading-[22px] font-extrabold hover:text-primary [&_svg]:shrink-0 [&_svg]:text-muted-foreground aria-expanded:[&_svg]:text-primary"
            >
              <Icon size={20} strokeWidth={1.8} />
              {question}
              <ChevronDown className="ml-auto group-aria-expanded:rotate-180" size={17} />
            </button>
          </h3>
          <div id={'answer-' + i} hidden={i !== active} className="pr-6 pb-[18px] pl-[37px]">
            <p className="leading-[23px] text-muted-foreground">{answer}</p>
            <Link
              to={to}
              search={{ org: orgId, ws: wsId }}
              className={action + ' mt-3 leading-[21px]'}
            >
              Open {label} <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      ))}
    </section>
  )
}

function About() {
  async function copyVersion() {
    try {
      await navigator.clipboard.writeText(pkg.version)
      toast.success('Version copied')
    } catch {
      toast.error('Could not copy the version. Select the version number to copy it manually.')
    }
  }
  return (
    <aside className="min-w-0 space-y-5">
      <h2 className={heading}>About Cloudrive</h2>
      <div className="overflow-hidden rounded-[15px] border">
        <div className="flex min-h-[94px] items-center gap-4 px-5 py-4 max-sm:gap-2 max-sm:px-3">
          <img src="/static/images/cloudrive.png" alt="" className="size-[52px] shrink-0" />
          <div className="flex-1">
            <h3 className="text-xl leading-7 font-black">Cloudrive</h3>
            <p className="mt-1 text-[14.5px] font-bold text-muted-foreground">
              Web app · Version <span className="select-all">{pkg.version}</span>
            </p>
          </div>
          <button
            type="button"
            aria-label="Copy version"
            title="Copy version"
            onClick={copyVersion}
            className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-[#eff6ff] text-primary hover:bg-[#dcecff] max-sm:size-11 dark:bg-muted"
          >
            <Copy size={17} />
          </button>
        </div>
        <div className="flex min-h-[51px] flex-wrap items-center justify-between gap-2 border-t bg-[#f6f9fd] px-[21px] py-2 dark:bg-muted">
          <a className={action} href={repository + '/releases/tag/v' + pkg.version} {...external}>
            Release notes <ArrowUpRight size={16} />
          </a>
          {pkg.version === '0.8.0' && (
            <time dateTime="2026-12-25" className="text-sm text-muted-foreground">
              Dec 25, 2026
            </time>
          )}
        </div>
      </div>
      <div className="divide-y">
        {resources.map(([Icon, label, path]) => (
          <a
            key={label}
            href={repository + path}
            {...external}
            className="flex min-h-[54px] items-center gap-[14px] px-0.5 font-extrabold hover:text-primary [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
          >
            <Icon size={19} strokeWidth={1.8} />
            {label}
            <ArrowUpRight className="ml-auto" size={16} />
          </a>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">© {new Date().getFullYear()} Montara Project</p>
    </aside>
  )
}
