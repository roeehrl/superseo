/** What an operation would cost, where its group has a line that says so without running anything. 18b section 4.5. */
import { isBuiltContract } from '@superseo/api-contract/ops/contract';
import { Text } from '@superseo/ui';
import { useEffect, useState } from 'react';
import { useReadOperation } from '../data/read.ts';
import { type AppDefinition, contractOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';

/** `sample.estimate` for `sample.run`: a read that takes every field that the operation takes. */
export async function estimateFor(app: AppDefinition, operation: string): Promise<string | null> {
  const [group = ''] = operation.split('.');
  const name = `${group}.estimate`;
  if (app.operations[name]?.[0] !== 'READ' || app.operations[operation]?.[0] === 'READ') return null;
  const [own, estimate] = await Promise.all([contractOf(app, operation), contractOf(app, name)]);
  if (!isBuiltContract(own) || !isBuiltContract(estimate)) return null;
  const [has, takes] = [own.input.shape, estimate.input.shape];
  const isEnough = Object.entries(takes).every(([field, one]) => field in has || one.isOptional());
  return isEnough && Object.keys(has).every((field) => field in takes) ? name : null;
}

export function EstimateOf({
  operation,
  input,
}: {
  operation: string;
  input: Readonly<Record<string, unknown>>;
}) {
  const { app, words } = useEngine();
  const [asks, setAsks] = useState<{ readonly name: string; readonly input: object } | null>(null);
  useEffect(() => {
    let isHere = true;
    void (async () => {
      const name = await estimateFor(app, operation);
      if (name === null) return;
      const contract = await contractOf(app, name);
      // While the form is not filled in there is nothing to ask about.
      const isWhole = isBuiltContract(contract) && contract.input.safeParse(input).success;
      if (isHere) setAsks(isWhole ? { name, input } : null);
    })();
    return () => {
      isHere = false;
    };
  }, [app, operation, input]);
  const read = useReadOperation(asks?.name ?? operation, asks?.input ?? null, { events: [] });
  const cost = (read.data as { readonly cost_micros?: number } | null)?.cost_micros;
  // It says no cost where none was read: the operation says it before it runs anyway.
  if (asks === null || cost === undefined) return null;
  return <Text weight={600}>{words('answer.confirm_costs', { cost: words.format.money(cost) })}</Text>;
}
