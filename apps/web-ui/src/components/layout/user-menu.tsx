import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  BusyLabel,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@cloudrive/shared/ui'
import { Link } from '@tanstack/react-router'
import { CreditCard, LogOut, Moon, Settings, Sun, UserRound } from 'lucide-react'
import { useTheme } from 'next-themes'

import { useSession, useSignOut } from '@/hooks/use-session'

const row =
  'min-h-[43px] cursor-pointer gap-3 rounded-[9px] px-[13px] text-[15px] font-bold pointer-coarse:min-h-11 [&_svg]:size-[18px] [&_svg]:opacity-100'

export default function UserMenu() {
  const { data: session } = useSession()
  const { signOut, isSigningOut } = useSignOut()
  const { resolvedTheme, setTheme } = useTheme()
  const user = session?.user
  const name =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'User'
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  const avatar = (small: boolean) => (
    <Avatar className={small ? 'size-[34px]' : 'size-10'}>
      <AvatarImage src={user?.image || undefined} alt="" />
      <AvatarFallback className="border-0 bg-[#DCEEFF] font-nunito text-[15px] leading-none font-extrabold text-[#035FA7] dark:bg-[#14294A] dark:text-[#7EC0FF]">
        {initials}
      </AvatarFallback>
    </Avatar>
  )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Account menu"
          className="grid size-9 cursor-pointer place-items-center rounded-full outline-hidden hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[state=open]:ring-2 data-[state=open]:ring-[#3993E0] max-md:size-11 pointer-coarse:size-11"
        >
          {avatar(true)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="dashboard-menu w-[298px] max-w-[calc(100vw-1rem)] space-y-0 p-[7px]"
        align="end"
        alignOffset={20}
        collisionPadding={8}
        sideOffset={8}
      >
        <DropdownMenuLabel className="flex min-h-16 items-center gap-3 px-[11px]">
          {avatar(false)}
          <div className="min-w-0 leading-[1.4] wrap-anywhere">
            <div className="text-base font-extrabold text-foreground">{name}</div>
            <div className="text-[13.5px] font-semibold">{user?.email}</div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="mx-0" />
        <DropdownMenuItem className={row} asChild>
          <Link to="/settings/account/profile">
            <UserRound className="text-muted-foreground" /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className={row + ' text-muted-foreground data-disabled:opacity-100'}
          disabled
        >
          <CreditCard /> Billing
          <span className="ml-auto text-xs font-semibold">Unavailable</span>
        </DropdownMenuItem>
        <DropdownMenuItem className={row} asChild>
          <Link to="/settings/general">
            <Settings className="text-muted-foreground" /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className={row + ' sm:hidden'}
          onSelect={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        >
          {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
          {resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
        </DropdownMenuItem>
        <DropdownMenuSeparator className="mx-0" />
        <DropdownMenuItem
          className={row + ' [--destructive:#B62C3C] dark:[--destructive:#FF9E96]'}
          variant="destructive"
          disabled={isSigningOut}
          onSelect={signOut}
        >
          <LogOut className="text-current" />
          {isSigningOut ? <BusyLabel>Signing out…</BusyLabel> : 'Sign out'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
