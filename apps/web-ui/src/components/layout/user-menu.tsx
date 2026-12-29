import { BusyLabel, Avatar, AvatarFallback, AvatarImage } from '@cloudrive/shared/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { IconMoon, IconSun } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { BadgeCheck, CircleHelp, LogOut } from 'lucide-react'
import { useTheme } from 'next-themes'

import { SIDEBAR_MENU } from '@/data/sidebar-menu'
import { useSession, useSignOut } from '@/hooks/use-session'

function initials(name: string) {
  return (
    name
      .split(' ')
      .map((part) => part[0])
      .filter(Boolean)
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'U'
  )
}

/**
 * The top-bar account menu: circular initial avatar opening identity,
 * account settings, help center, theme toggle (mobile), and sign out.
 */
export default function UserMenu() {
  const navigate = useNavigate()
  const { data: session } = useSession()
  const { signOut, isSigningOut } = useSignOut()
  const { resolvedTheme, setTheme } = useTheme()

  const user = session
    ? {
        name: [session.user.first_name, session.user.last_name].filter(Boolean).join(' ') || 'User',
        email: session.user.email,
        avatar: session.user.image ?? '',
      }
    : { ...SIDEBAR_MENU.user }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="grid size-9 cursor-pointer place-items-center rounded-full outline-hidden transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 max-md:size-11 pointer-coarse:size-11"
        >
          <Avatar className="size-[34px] rounded-full">
            <AvatarImage src={user.avatar} alt={user.name} />
            <AvatarFallback className="rounded-full bg-[#DCEEFF] font-nunito text-[13px] leading-none font-extrabold text-[#035FA7] dark:bg-[#14294A] dark:text-[#7EC0FF]">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="min-w-[min(14rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] rounded-xl"
        align="end"
        sideOffset={8}
      >
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
            <Avatar className="size-8 rounded-full">
              <AvatarImage src={user.avatar} alt={user.name} />
              <AvatarFallback className="rounded-full bg-[#DCEEFF] font-nunito text-xs font-extrabold text-[#035FA7] dark:bg-[#14294A] dark:text-[#7EC0FF]">
                {initials(user.name)}
              </AvatarFallback>
            </Avatar>
            <div className="grid min-w-0 flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="wrap-anywhere text-xs text-muted-foreground">{user.email}</span>
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => navigate({ to: '/settings', search: { tab: 'profile' } })}
          >
            <BadgeCheck />
            Account settings
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <a href="https://cloudrive.us.ci" target="_blank" rel="noreferrer">
              <CircleHelp /> Help center
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem
            className="sm:hidden"
            onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          >
            {resolvedTheme === 'dark' ? <IconSun /> : <IconMoon />}
            {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={isSigningOut} onClick={signOut}>
          <LogOut />
          {isSigningOut ? <BusyLabel>Signing out...</BusyLabel> : 'Log out'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
