import { RadioGroup, RadioGroupItem } from '@cloudrive/shared/ui'

import type { useAccountLinks } from '@/components/layout/use-account-links'

import { AccountIcon } from '@/components/layout/account-identity'

type Props = {
  accounts: ReturnType<typeof useAccountLinks>['links']
  value: string
  onChange: (id: string) => void
}

export function AccountChoice({ accounts, value, onChange }: Props) {
  if (accounts.length === 0) {
    return <p>Connect Google Drive, OneDrive, Dropbox or an S3 bucket to continue.</p>
  }
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 font-extrabold">Save files to</legend>
      <RadioGroup
        value={value}
        onValueChange={onChange}
        className="max-h-64 gap-0 divide-y overflow-y-auto rounded-[14px] border"
      >
        {accounts.map((account) => (
          <label
            key={account.id}
            htmlFor={'connect-' + account.id}
            className="flex min-h-[54px] cursor-pointer items-center gap-3 px-4 py-2 hover:bg-muted/50"
          >
            <RadioGroupItem id={'connect-' + account.id} value={account.id} />
            <AccountIcon
              slug={account.slug}
              brand={account.brand}
              provider={account.providerName}
            />
            <span className="min-w-0">
              <span className="block font-bold">{account.label}</span>
              <span className="block text-[13px] text-muted-foreground">
                {account.providerName}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
    </fieldset>
  )
}
