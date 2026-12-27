import PageHeader from '@/components/layout/page-header'
import { useSession } from '@/hooks/use-session'

/**
 * The dashboard's page header: the shared PageHeader with a welcome message.
 * The member stack and Invite live in the top bar (HeaderActions).
 */
export default function WelcomeHeader() {
  const { data: session } = useSession()
  const firstName = session?.user.first_name

  return (
    <PageHeader
      title={firstName ? `Welcome back, ${firstName} 👋` : 'Welcome back'}
      description="Storage and files in your current workspace."
    />
  )
}
