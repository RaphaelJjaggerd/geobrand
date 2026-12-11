// A labelled input of the sign-in forms.
import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<'input'>, 'onChange'> & {
  label: string
  onChange: (value: string) => void
}

export function Field({ label, onChange, ...props }: Props) {
  return (
    <label className="grid gap-1 text-sm font-bold">
      {label}
      <input
        required
        onChange={(event) => onChange(event.target.value)}
        className="h-12 rounded-xl border-3 border-ink px-3 text-base font-normal"
        {...props}
      />
    </label>
  )
}

/** A password being chosen; 8 is Better Auth's minimum. */
export function NewPasswordField(props: Omit<Props, 'type' | 'autoComplete' | 'minLength'>) {
  return <Field type="password" autoComplete="new-password" minLength={8} {...props} />
}
