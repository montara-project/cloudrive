import {
  Button,
  FieldError,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@cloudrive/shared/ui'
import { IconPlus } from '@tabler/icons-react'

import { AccountIdentity } from '@/components/layout/account-identity'
import { newRule } from '@/lib/api/dtos/virtual-pools'

import type { AccountOption, PoolForm } from './form'

import { DialogField } from '../common/settings-form-dialog'
import { addButton, inputStyle, PoolInput, RowActions } from './form-parts'

export function RulesField({ form, accounts }: { form: PoolForm; accounts: AccountOption[] }) {
  return (
    <form.AppField
      name="rules"
      mode="array"
      children={(field) => {
        const rules = field.state.value
        return (
          <fieldset className="min-w-0 space-y-3 border-t pt-[18px]">
            <legend className="sr-only">Rules</legend>
            <div>
              <h3 className="text-base font-extrabold">Rules</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                The first match wins. A file must meet every condition you fill in. A rule without
                conditions takes all files. If its account has no room, the pool uses priority
                order.
              </p>
            </div>
            {rules.length > 0 && (
              <ol className="divide-y rounded-xl border">
                {rules.map((_, i) => (
                  // Every input is controlled by the form, so the position is a safe key.
                  <li key={i} className="space-y-4 p-4">
                    <div className="flex items-center gap-3">
                      <h4 className="flex-1 text-[15px] font-extrabold">Rule {i + 1}</h4>
                      <RowActions
                        name={`rule ${i + 1}`}
                        index={i}
                        count={rules.length}
                        move={field.moveValue}
                        remove={field.removeValue}
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <form.AppField
                        name={`rules[${i}].prefix`}
                        children={() => (
                          <PoolInput label="Path starts with" optional placeholder="photos/2026/" />
                        )}
                      />
                      <form.AppField
                        name={`rules[${i}].extensions`}
                        children={() => (
                          <PoolInput label="File types" optional placeholder="jpg, png" />
                        )}
                      />
                      <form.AppField
                        name={`rules[${i}].min_mb`}
                        children={() => (
                          <PoolInput label="Minimum size" unit="MB" optional placeholder="Any" />
                        )}
                      />
                      <form.AppField
                        name={`rules[${i}].max_mb`}
                        children={() => (
                          <PoolInput label="Maximum size" unit="MB" optional placeholder="Any" />
                        )}
                      />
                    </div>
                    <form.Subscribe
                      selector={({ values }) => values.members}
                      children={(members) => (
                        <form.AppField
                          name={`rules[${i}].account_id`}
                          children={(f) => (
                            <DialogField id={f.name} label="Store on" errors={f.state.meta.errors}>
                              <Select
                                value={f.state.value}
                                onValueChange={f.handleChange}
                                indicatorPosition="right"
                              >
                                <SelectTrigger
                                  id={f.name}
                                  aria-invalid={!!f.state.meta.errors.length}
                                  aria-describedby={
                                    f.state.meta.errors.length ? f.name + '-error' : undefined
                                  }
                                  className={inputStyle}
                                >
                                  <SelectValue placeholder="Select an account in this pool" />
                                </SelectTrigger>
                                <SelectContent>
                                  {accounts
                                    .filter((a) => members.some((m) => m.account_id === a.id))
                                    .map(({ id, ...account }) => (
                                      <SelectItem key={id} value={id}>
                                        <AccountIdentity {...account} />
                                      </SelectItem>
                                    ))}
                                </SelectContent>
                              </Select>
                            </DialogField>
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
              className={addButton}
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
