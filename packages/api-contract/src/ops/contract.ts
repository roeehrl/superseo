/**
 * How an operation is declared. Chapter 01 section 2 and chapter 20 section 1.
 *
 * The registry holds the line: its name, effect, release, role and sentence. The contract of the operation
 * stands beside it, in src/ops/<main|admin>/<group>.ts: what goes in, what comes out, the observability
 * subjects its answer can hold and where the work is seen. Nobody chooses an address: `./address.ts` makes
 * it from the name and the effect.
 */
import type { z } from 'zod';
import type { ObservabilitySubject } from '../manifest/guardrails.ts';
import type { adminOperations, mainOperations } from '../registry/index.ts';
import type { AdminScreenName, MainScreenName } from '../screens/index.ts';

export type Server = 'main' | 'admin';

/** `input.product_id` and `data.product.key` read a value of the call. Anything else is the value itself. */
export type ShowParam = `input.${string}` | `data.${string}` | (string & {});

export interface ShowTarget<Screen extends string = MainScreenName | AdminScreenName> {
  readonly screen: Screen;
  readonly params?: Readonly<Record<string, ShowParam>>;
}

/** Where the work and its result are seen. Without a hint the screen of the registry line is used. */
export interface ShowHint<Screen extends string = MainScreenName | AdminScreenName> {
  readonly while?: ShowTarget<Screen>;
  readonly result?: ShowTarget<Screen>;
}

export interface OperationContract<
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodType = z.ZodType,
> {
  readonly input: Input;
  readonly output: Output;
  /**
   * The observability subjects of the blocks that `material()` marks in `output`. The contract test compares
   * the two, and allows them only for the groups of chapter 20 section 1.
   */
  readonly subjects?: readonly ObservabilitySubject[];
  readonly show?: ShowHint;
}

/** The mark of an operation that nobody has built. src/routes/unbuilt.generated.json lists them. */
export const unbuiltContract = { unbuilt: true } as const;
export type UnbuiltContract = typeof unbuiltContract;

export const isBuiltContract = (contract: AnyContract): contract is OperationContract =>
  !('unbuilt' in contract);
export type AnyContract = OperationContract | UnbuiltContract;

/** Declares one operation. It is here so that the schemas keep their exact types. */
export function operation<Input extends z.ZodObject, Output extends z.ZodType>(
  contract: OperationContract<Input, Output>,
): OperationContract<Input, Output> {
  return contract;
}

type MainEntry = (typeof mainOperations)[number];
type AdminEntry = (typeof adminOperations)[number];
export type MainGroupName = MainEntry['group'];
export type AdminGroupName = AdminEntry['group'];
export type MainOperationOf<Group extends MainGroupName> = Extract<MainEntry, { group: Group }>['name'];
export type AdminOperationOf<Group extends AdminGroupName> = Extract<AdminEntry, { group: Group }>['name'];

export interface GroupContracts<
  Of extends Server = Server,
  Group extends string = string,
  Operations extends Readonly<Record<string, AnyContract>> = Readonly<Record<string, AnyContract>>,
> {
  readonly server: Of;
  readonly group: Group;
  readonly operations: Operations;
}

/** Every line of the group, and no other name. */
type Exactly<Names extends string, Operations> = { readonly [Name in Names]: AnyContract } & {
  readonly [Name in Exclude<keyof Operations, Names>]: never;
};

/** The default export of src/ops/main/<group>.ts. */
export function mainContracts<
  const Group extends MainGroupName,
  const Operations extends Exactly<MainOperationOf<Group>, Operations>,
>(group: Group, operations: Operations): GroupContracts<'main', Group, Operations> {
  return { server: 'main', group, operations };
}

/** The default export of src/ops/admin/<group>.ts. */
export function adminContracts<
  const Group extends AdminGroupName,
  const Operations extends Exactly<AdminOperationOf<Group>, Operations>,
>(group: Group, operations: Operations): GroupContracts<'admin', Group, Operations> {
  return { server: 'admin', group, operations };
}

export type InputOf<Contract> =
  Contract extends OperationContract<infer Input, z.ZodType> ? z.output<Input> : never;
/** What a caller may leave out is optional here. */
export type CallInputOf<Contract> =
  Contract extends OperationContract<infer Input, z.ZodType> ? z.input<Input> : never;
export type OutputOf<Contract> =
  Contract extends OperationContract<z.ZodObject, infer Output> ? z.output<Output> : never;

/**
 * What a handler may answer where the contract says a string: also a Date, which becomes ISO 8601 text on
 * the way out, so a row of the database can be returned as it was read.
 */
export type Wire<Value> = Value extends string
  ? string extends Value
    ? Value | Date
    : Value
  : Value extends readonly (infer Item)[]
    ? readonly Wire<Item>[]
    : Value extends object
      ? { readonly [Key in keyof Value]: Wire<Value[Key]> }
      : Value;
