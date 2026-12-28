import { Button, FieldError } from '@cloudrive/shared/ui'
import { IconArrowDown, IconArrowUp, IconPlus, IconX } from '@tabler/icons-react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { newRule } from '@/lib/api/dtos/virtual-pools'

import type { AccountOption, PoolForm } from './form'

const action = 'size-7 pointer-coarse:size-11'

export function RulesField({ form, accounts }: { form: PoolForm; accounts: AccountOption[] }) {
  return (
    <form.AppField
      name="rules"
      mode="array"
      children={(field) => {
        const rules = field.state.value
        return (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Rules, first match wins</legend>
            <p className="text-xs text-muted-foreground">
              A file must meet every condition you fill in. A rule without conditions takes all
              files. If its account has no room, the pool uses priority order.
            </p>
            {rules.length > 0 && (
              <ol className="divide-y rounded-lg border">
                {rules.map((_, i) => (
                  // Every input is controlled by the form, so the position is a safe key.
                  <li key={i} className="space-y-3 p-3">
                    <div className="flex items-center gap-1">
                      <span className="flex-1 text-sm font-medium">Rule {i + 1}</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={action}
                        title="Move up"
                        aria-label={`Move rule ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => field.moveValue(i, i - 1)}
                      >
                        <IconArrowUp />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={action}
                        title="Move down"
                        aria-label={`Move rule ${i + 1} down`}
                        disabled={i === rules.length - 1}
                        onClick={() => field.moveValue(i, i + 1)}
                      >
                        <IconArrowDown />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className={action}
                        title="Remove rule"
                        aria-label={`Remove rule ${i + 1}`}
                        onClick={() => field.removeValue(i)}
                      >
                        <IconX />
                      </Button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <form.AppField
                        name={`rules[${i}].prefix`}
                        children={(f) => (
                          <f.TextField label="Path starts with" placeholder="photos/2026/" />
                        )}
                      />
                      <form.AppField
                        name={`rules[${i}].extensions`}
                        children={(f) => <f.TextField label="File types" placeholder="jpg, png" />}
                      />
                      <form.AppField
                        name={`rules[${i}].min_mb`}
                        children={(f) => (
                          <f.NumberField
                            label="Minimum size (MB)"
                            placeholder="Any"
                            allowNegative={false}
                          />
                        )}
                      />
                      <form.AppField
                        name={`rules[${i}].max_mb`}
                        children={(f) => (
                          <f.NumberField
                            label="Maximum size (MB)"
                            placeholder="Any"
                            allowNegative={false}
                          />
                        )}
                      />
                    </div>
                    <form.Subscribe
                      selector={({ values }) => values.members}
                      children={(members) => (
                        <form.AppField
                          name={`rules[${i}].account_id`}
                          children={(f) => (
                            <f.SelectField
                              label="Store on"
                              placeholder="Select an account in this pool"
                              asterisk
                              options={accounts
                                .filter((a) => members.some((m) => m.account_id === a.id))
                                .map((a) => ({ value: a.id, label: a.name, original: a }))}
                              itemRender={({ label, original }) => (
                                <AccountIdentity
                                  name={label}
                                  slug={original?.slug}
                                  brand={original?.brand}
                                  provider={original?.provider}
                                />
                              )}
                            />
                          )}
                        />
                      )}
                    />
                  </li>
                ))}
              </ol>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => field.pushValue(newRule())}
            >
              <IconPlus /> Add rule
            </Button>
            {field.state.meta.errors.length > 0 && <FieldError errors={field.state.meta.errors} />}
          </fieldset>
        )
      }}
    />
  )
}
