import { createContext, type ReactNode, useContext, useId, useMemo } from 'react';
import { View } from 'react-native';
import { Label } from '#platform/Label.tsx';
import { Icon } from '../icons/Icon.tsx';
import { Text } from '../text/Text.tsx';
import { face } from '../theme/fonts.ts';
import { useTheme } from '../theme/ThemeProvider.tsx';

interface FieldSetting {
  readonly id: string;
  readonly label: string;
  readonly labelledBy: string;
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
  readonly disabled: boolean;
}
const Context = createContext<FieldSetting | null>(null);

export interface FieldProps {
  label: string;
  /** After the label, such as "optional". */
  note?: string;
  hint?: string | undefined;
  /** What is wrong with it. It is said when it appears. */
  error?: string | undefined;
  disabled?: boolean;
  /** For a group of choices: a segmented choice, radio buttons or several boxes. */
  group?: boolean;
  children: ReactNode;
}

/** A control with its label over it, and its hint or what is wrong under it. */
export function Field({ label, note, hint, error, disabled = false, group = false, children }: FieldProps) {
  const theme = useTheme();
  const id = useId();
  const under = [
    error === undefined ? undefined : `${id}-error`,
    hint === undefined ? undefined : `${id}-hint`,
  ]
    .filter((one) => one !== undefined)
    .join(' ');
  const setting = useMemo<FieldSetting>(
    () => ({
      id,
      label,
      labelledBy: `${id}-label`,
      describedBy: under === '' ? undefined : under,
      invalid: error !== undefined,
      disabled,
    }),
    [id, label, under, error, disabled],
  );
  return (
    <View style={{ gap: 4, minWidth: 0 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}>
        <Label
          id={setting.labelledBy}
          field={group ? undefined : id}
          style={{ ...face('text', 600), ...theme.steps.small, color: theme.colors.ink2 }}
        >
          {label}
        </Label>
        {note ? (
          <Text size="small" tone="faint">
            {note}
          </Text>
        ) : null}
      </View>
      <Context value={setting}>{children}</Context>
      {error === undefined ? null : (
        <View role="alert" style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
          <View style={{ paddingTop: 2 }}>
            <Icon name="alert" size={12} tone="foul" />
          </View>
          <Text size="small" tone="foul" id={`${id}-error`}>
            {error}
          </Text>
        </View>
      )}
      {hint === undefined ? null : (
        <Text size="small" tone="faint" id={`${id}-hint`}>
          {hint}
        </Text>
      )}
    </View>
  );
}

export interface Named {
  /** What it is called, where there is no `Field` around it. */
  label?: string | undefined;
  disabled?: boolean | undefined;
}

/** What a control takes from the field around it. */
export function useField({ label, disabled }: Named) {
  const around = useContext(Context);
  const own = useId();
  return {
    id: around?.id ?? own,
    label: around?.label ?? label ?? '',
    labelledBy: around?.labelledBy,
    describedBy: around?.describedBy,
    invalid: around?.invalid ?? false,
    disabled: disabled ?? around?.disabled ?? false,
  };
}
