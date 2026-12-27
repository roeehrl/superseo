/** The field for a reason or a note, which every act that asks for one begins with. */
import { Field, Input } from '@superseo/ui';

export function ReasonField({
  label,
  hint,
  field,
  anchor,
}: {
  label: string;
  hint: string;
  field: {
    readonly value: string | undefined;
    readonly onChange: (value: string) => void;
    readonly error: string | undefined;
  };
  anchor: string;
}) {
  return (
    <Field label={label} hint={hint} error={field.error}>
      <Input value={field.value ?? ''} onChange={field.onChange} maxLength={1000} anchor={anchor} />
    </Field>
  );
}
