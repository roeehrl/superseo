/**
 * What the four pages of one product share. None of it has words of its own: the words of a screen are loaded with
 * that screen alone, so each page hands them over.
 */
import { Reading } from '@superseo/screens/answer';
import { useEngine, useHold } from '@superseo/screens/define';
import { type Product, useAllProducts } from '@superseo/screens/shell';
import {
  Announce,
  Button,
  Empty,
  Field,
  Input,
  type InputProps,
  Modal,
  type ModalProps,
  Note,
  PageHead,
  Progress,
  type ProgressProps,
  Row,
  Stack,
  Text,
  Textarea,
} from '@superseo/ui';
import { type ReactNode, useState } from 'react';

export const separator = ' · ';

/** The product of the address, by its key. Until it is known the page has its title and the shape of its parts. */
export function OfProduct({
  address,
  title,
  gone,
  children,
}: {
  address: string;
  title: string;
  /** For a key that no product of the organization has. */
  gone: { says: string; action: string; href: string };
  children: (product: Product) => ReactNode;
}) {
  const products = useAllProducts();
  const product = products.data?.items.find(({ key }) => key === address);
  if (product !== undefined) return children(product);
  return (
    <Stack gap={24}>
      <PageHead title={title} />
      <Reading read={products}>
        {() => (
          <Empty
            icon="box"
            anchor="no-product"
            action={<Button label={gone.action} href={gone.href} anchor="all-products" />}
          >
            {gone.says}
          </Empty>
        )}
      </Reading>
    </Stack>
  );
}

/** A dialog of a page. While it is open no agent moves the page away. */
export function Asking({
  about,
  children,
  ...dialog
}: Omit<ModalProps, 'open' | 'closeLabel'> & { about?: string | undefined }) {
  const { words } = useEngine();
  useHold('dialog', true);
  return (
    <Modal open closeLabel={words('answer.close')} {...dialog}>
      <Stack gap={12}>
        {about === undefined ? null : (
          <Text size="small" tone="dim">
            {about}
          </Text>
        )}
        {children}
      </Stack>
    </Modal>
  );
}

/** What a form gives for a field of words, whether the operation takes null there or not. */
export interface WordsField {
  readonly value: string | null | undefined;
  readonly onChange: (value: string) => void;
  readonly error: string | undefined;
}

export function WordsInput({
  field,
  label,
  hint,
  note,
  rows,
  ...input
}: {
  field: WordsField;
  label: string;
  hint?: string | undefined;
  note?: string | undefined;
  /** More than one line. */
  rows?: number | undefined;
  anchor: string;
} & Pick<InputProps, 'maxLength' | 'type' | 'placeholder' | 'autoFocus'>) {
  const { type, ...rest } = input;
  const value = field.value ?? '';
  return (
    <Field label={label} hint={hint} error={field.error} {...(note === undefined ? {} : { note })}>
      {rows === undefined ? (
        <Input value={value} onChange={field.onChange} {...rest} {...(type === undefined ? {} : { type })} />
      ) : (
        <Textarea value={value} onChange={field.onChange} rows={rows} {...rest} />
      )}
    </Field>
  );
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** A list, one entry on each line. What is typed stays as it is typed, and the list is what it says. */
export function LinesInput({
  field,
  label,
  hint,
  rows = 4,
  anchor,
}: {
  field: {
    readonly value: readonly string[] | undefined;
    readonly onChange: (value: string[]) => void;
    readonly error: string | undefined;
  };
  label: string;
  hint?: string | undefined;
  rows?: number;
  anchor: string;
}) {
  const lines = field.value ?? [];
  const [typed, setTyped] = useState(lines.join('\n'));
  const text = linesOf(typed).join('\n') === lines.join('\n') ? typed : lines.join('\n');
  return (
    <Field label={label} hint={hint} error={field.error}>
      <Textarea
        value={text}
        onChange={(next) => {
          setTyped(next);
          field.onChange(linesOf(next));
        }}
        rows={rows}
        anchor={anchor}
      />
    </Field>
  );
}

/** A bar with its name and its figure over it. The bar alone says them only to a screen reader. */
export function Bar(bar: ProgressProps) {
  return (
    <Stack gap={4}>
      <Row justify="spread">
        <Text size="small" tone="dim">
          {bar.label}
        </Text>
        <Text size="small" face="mono">
          {bar.value}
        </Text>
      </Row>
      <Progress {...bar} />
    </Stack>
  );
}

/** What was done, in a place that stays after its button or its dialog went. */
export function useTold(): readonly [ReactNode, (says: string) => void] {
  const [says, setSays] = useState<string | null>(null);
  return [
    <Announce key="told">
      {says === null ? null : <Note state="fair" icon="check" title={says} anchor="told" />}
    </Announce>,
    setSays,
  ];
}
