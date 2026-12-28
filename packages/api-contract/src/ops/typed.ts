/** The input and the answer of an operation by its name, for a client and for a call inside the server. */
import type { z } from 'zod';
import type { Answer } from '../primitives/answer.ts';
import type { AdminOperationName, MainOperationName } from '../registry/index.ts';
import type { AdminContracts } from './admin/index.generated.ts';
import type { OperationContract } from './contract.ts';
import type { MainContracts } from './main/index.generated.ts';

type GroupOf<Name extends string> = Name extends `${infer Group}.${string}` ? Group : never;

type ContractIn<Contracts, Name extends string> =
  GroupOf<Name> extends infer Group extends keyof Contracts
    ? Contracts[Group] extends { readonly operations: infer Operations }
      ? Name extends keyof Operations
        ? Operations[Name]
        : never
      : never
    : never;

export type MainContractOf<Name extends MainOperationName> = ContractIn<MainContracts, Name>;
export type AdminContractOf<Name extends AdminOperationName> = ContractIn<AdminContracts, Name>;

/** An operation that nobody has built takes any record and answers anything. */
type InputIn<Contract> =
  Contract extends OperationContract<infer Input, z.ZodType>
    ? z.input<Input>
    : Readonly<Record<string, unknown>>;
type DataIn<Contract> =
  Contract extends OperationContract<z.ZodObject, infer Output> ? z.output<Output> : unknown;

export type MainInput<Name extends MainOperationName> = InputIn<MainContractOf<Name>>;
export type MainData<Name extends MainOperationName> = DataIn<MainContractOf<Name>>;
export type MainAnswer<Name extends MainOperationName> = Answer<MainData<Name>>;
export type AdminInput<Name extends AdminOperationName> = InputIn<AdminContractOf<Name>>;
export type AdminData<Name extends AdminOperationName> = DataIn<AdminContractOf<Name>>;
export type AdminAnswer<Name extends AdminOperationName> = Answer<AdminData<Name>>;
