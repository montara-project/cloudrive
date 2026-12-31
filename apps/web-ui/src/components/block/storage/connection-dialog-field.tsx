import type { ComponentType, Dispatch, ReactNode, SetStateAction } from 'react'

import { cn } from '@cloudrive/shared/lib'
import { Button, Input } from '@cloudrive/shared/ui'
import { Eye, EyeOff, type LucideIcon } from 'lucide-react'

import { connectionFields, inputStyle, s3Endpoint } from './connection-fields'

export const labelStyle = 'text-[14.5px] font-extrabold leading-5'
export const required = (
  <span className="text-[#B72D3C] dark:text-red-400" aria-hidden>
    *
  </span>
)

type ConnectionFieldApi = {
  state: { value: string }
  handleChange: (value: string) => void
  handleBlur: () => void
}

type ConnectionFieldComponent = ComponentType<{
  name: keyof typeof connectionFields
  children: (input: ConnectionFieldApi) => ReactNode
}>

export type ConnectionField = ReturnType<typeof createConnectionField>

export function createConnectionField({
  Field,
  visible,
  setVisible,
  error,
  clearError,
  clearTestResult,
}: {
  Field: ConnectionFieldComponent
  visible: boolean
  setVisible: Dispatch<SetStateAction<boolean>>
  error: string
  clearError: () => void
  clearTestResult: () => void
}) {
  return function field(
    name: keyof typeof connectionFields,
    label: string,
    Icon: LucideIcon,
    placeholder: string,
    optional = false
  ) {
    const secret = name === 'password' || name === 'secret_access_key'
    const type =
      secret && !visible
        ? 'password'
        : name === 'account_email'
          ? 'email'
          : name === 'port'
            ? 'number'
            : 'text'
    return (
      <Field name={name} key={name}>
        {(input) => (
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelStyle} htmlFor={'connect-' + name}>
              {label} {!optional && required}
            </label>
            <div className="relative flex items-center">
              <Icon
                className="pointer-events-none absolute left-[13px] size-[17px] text-[#526781] dark:text-muted-foreground"
                aria-hidden
              />
              <Input
                id={'connect-' + name}
                name={name}
                type={type}
                value={input.state.value}
                placeholder={placeholder}
                required={!optional}
                autoComplete={secret ? 'new-password' : 'off'}
                min={name === 'port' ? 1 : undefined}
                max={name === 'port' ? 65535 : undefined}
                title={
                  name === 'share'
                    ? 'Enter the share name only. Set a subfolder under Advanced settings.'
                    : name === 'host'
                      ? 'Enter a server name or IP address without a path.'
                      : undefined
                }
                onInvalid={(event) => {
                  const section = event.currentTarget.closest('details')
                  if (section) section.open = true
                }}
                aria-invalid={name === 'endpoint' && error ? true : undefined}
                pattern={
                  name === 'share' || name === 'host'
                    ? '(?=.*\\S)[^\\x2f\\x5c]+'
                    : !optional && !secret
                      ? '.*\\S.*'
                      : undefined
                }
                onChange={(e) => {
                  input.handleChange(e.target.value)
                  clearTestResult()
                  if (name === 'endpoint') clearError()
                }}
                onBlur={input.handleBlur}
                className={cn(inputStyle, 'pl-10', secret && 'pr-11')}
              />
              {secret && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
                  className="absolute right-0 size-11 text-[#526781] dark:text-muted-foreground"
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </Button>
              )}
            </div>
            {name === 'endpoint' && error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {name === 'endpoint' && s3Endpoint(input.state.value)?.secure === false && (
              <p className="text-sm text-amber-800 dark:text-amber-300">
                HTTP does not encrypt traffic to this endpoint.
              </p>
            )}
          </div>
        )}
      </Field>
    )
  }
}
