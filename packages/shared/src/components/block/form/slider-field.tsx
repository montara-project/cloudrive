import { useSelector } from '@tanstack/react-form'

import { useFieldContext } from '../../../hooks/form-context'
import { Field, FieldError, FieldLabel } from '../../ui/field'
import { Slider as SliderComponent } from '../../ui/slider'

interface SwitchFieldProps {
  label?: string
  asterisk?: boolean
}

export default function SliderField({ label, asterisk = false }: SwitchFieldProps) {
  const field = useFieldContext<number>()
  const errors = useSelector(field.store, (state) => state.meta.errors)

  const isInvalid = !!errors?.length

  return (
    <Field data-invalid={isInvalid}>
      <FieldLabel htmlFor={field.name} className="gap-1">
        {label}
        {asterisk && <span className="text-destructive">*</span>}
      </FieldLabel>
      <SliderComponent
        id={label}
        onBlur={field.handleBlur}
        value={[field.state.value]}
        onValueChange={(value) => field.handleChange(value[0])}
      />
      {isInvalid && <FieldError errors={field.state.meta.errors} />}
    </Field>
  )
}
