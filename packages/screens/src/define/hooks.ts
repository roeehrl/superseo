/**
 * The hooks of one screen, typed by its line of the screen list:
 *
 *   const { useRead, useReadPages, useAct, useForm, useParams, useGo } = screenHooks('Lessons');
 *
 * An operation that the line does not name is a type error, so the list stays true. What a screen needs and its
 * line lacks is a change of `src/gui/screens.ts`.
 */
import type { AdminScreenName, MainScreenName } from '@superseo/api-contract/screens';
import type { ActOptions, OptimisticOperation } from '../data/act.ts';
import type { DependsOn } from '../data/events.ts';
import {
  type PagesOptions,
  type Read,
  type ReadPages,
  useReadOperation,
  useReadPagesOperation,
} from '../data/read.ts';
import { type Act, roleReaches, useActOperation, useRole } from '../data/use-act.ts';
import { type Form, type FormOptions, useFormOperation } from '../form/use-form.ts';
import { addressOf, type ParamValue, readParams } from './address.ts';
import { screenOf } from './app.ts';
import { type GoOptions, useEngine } from './engine.ts';
import { usePlace } from './place.tsx';
import type {
  AnyOperation,
  DataOf,
  GivenParams,
  InputOf,
  LinkArgs,
  OperationOf,
  PageName,
  ParamsOf,
  Server,
  ServerOf,
  ShellOperation,
} from './types.ts';

/** The names that one app may link to. */
export type PageOf<Of extends Server> =
  | Exclude<PageName, MainScreenName | AdminScreenName>
  | (Of extends 'main' ? MainScreenName : never)
  | (Of extends 'admin' ? AdminScreenName : never);

/** A list operation: it takes a cursor, and answers rows. */
type Listing<Of extends Server, Operation extends string> = Operation extends string
  ? DataOf<Of, Operation> extends { readonly items: readonly unknown[] }
    ? Operation
    : unknown extends DataOf<Of, Operation>
      ? Operation
      : never
  : never;

type Shows<Of extends Server, Operation, Input> = Operation extends OptimisticOperation
  ? {
      /** What the readings show before the answer came. Only the four lines of the design may. */
      readonly shows?: (input: Input) => readonly {
        [Name in AnyOperation<Of>]: {
          readonly operation: Name;
          readonly change: (data: DataOf<Of, Name>) => DataOf<Of, Name>;
        };
      }[AnyOperation<Of>][];
    }
  : Record<never, never>;

export type ActOptionsOf<Of extends Server, Operation extends string> = Omit<
  ActOptions<DataOf<Of, Operation>, InputOf<Of, Operation>>,
  'refresh' | 'shows'
> & { readonly refresh?: readonly AnyOperation<Of>[] } & Shows<Of, Operation, InputOf<Of, Operation>>;

type IdOf<Data> = Data extends { readonly items: readonly (infer Item)[] }
  ? { readonly idOf?: (item: Item) => string }
  : Record<never, never>;

export interface Hooks<Of extends Server, Operations extends string> {
  /** One reading. `events` say what makes it old. A null input asks nothing yet. */
  useRead<Operation extends Operations>(
    operation: Operation,
    input: InputOf<Of, Operation> | null,
    on: DependsOn,
  ): Read<DataOf<Of, Operation>>;
  /** A list, page after page. */
  useReadPages<Operation extends Listing<Of, Operations>>(
    operation: Operation,
    input: Omit<InputOf<Of, Operation>, 'cursor'> | null,
    options: Omit<PagesOptions, 'idOf'> & IdOf<DataOf<Of, Operation>>,
  ): ReadPages<DataOf<Of, Operation>>;
  useAct<Operation extends Operations>(
    operation: Operation,
    options?: ActOptionsOf<Of, Operation>,
  ): Act<DataOf<Of, Operation>, InputOf<Of, Operation>>;
  /** A form over the input of an operation. `src/form` says how. */
  useForm<Operation extends Operations>(
    operation: Operation,
    options: FormOptions<InputOf<Of, Operation>, DataOf<Of, Operation>> & {
      readonly refresh?: readonly AnyOperation<Of>[];
    },
  ): Form<InputOf<Of, Operation>, DataOf<Of, Operation>>;
  useGo(): Go<Of>;
}

export interface Way {
  readonly href: string;
  readonly disabled: boolean;
  readonly reason: string | undefined;
}

export interface Go<Of extends Server> {
  /** `go('Lessons', { lesson: id })`. */
  <Name extends PageOf<Of>>(name: Name, ...params: LinkArgs<Name>): void;
  /** The address, for the `href` of a link. */
  to<Name extends PageOf<Of>>(name: Name, ...params: LinkArgs<Name>): string;
  /**
   * What a `Button` takes for a link that goes to a page with a higher role than this one: its address, and for whom it
   * is out of reach that it is off and why (18a section 5). `<Button label={...} {...go.way('AccessLog')} />`.
   */
  way<Name extends PageOf<Of>>(name: Name, ...params: LinkArgs<Name>): Way;
  /** To an address that the server gave, or one with options. */
  address(address: string, options?: GoOptions): void;
  back(): void;
}

export interface ScreenHooks<Name extends PageName> extends Hooks<ServerOf<Name>, OperationOf<Name>> {
  /** The parameters of the address. The other half changes them, in place unless it is told to `push`. */
  useParams(): readonly [
    ParamsOf<Name>,
    (change: Partial<GivenParams<Name>>, options?: { readonly push?: boolean }) => void,
  ];
}

export function useGoTo(): Go<Server> {
  const engine = useEngine();
  const role = useRole();
  const named = (name: string) => {
    const screen = screenOf(engine.app, name);
    if (screen === undefined) throw new Error(`There is no screen ${name}`);
    return screen;
  };
  const to = (name: string, params: Readonly<Record<string, ParamValue | undefined>> = {}) =>
    addressOf(named(name), params);
  const way = (name: string, params?: Readonly<Record<string, ParamValue | undefined>>): Way => {
    const { role: lowest } = named(name);
    const isOpen = roleReaches(engine.app.server, role, lowest);
    const reason = isOpen ? undefined : engine.words('refused.role', { role: engine.words.role(lowest) });
    return { href: to(name, params), disabled: !isOpen, reason };
  };
  return Object.assign(
    (name: string, params?: Readonly<Record<string, ParamValue | undefined>>) => engine.go(to(name, params)),
    {
      to,
      way,
      address: (address: string, options?: GoOptions) => engine.go(address, options),
      back: () => engine.back(engine.app.home),
    },
  ) as unknown as Go<Server>;
}

function useParamsOf(name: string) {
  const engine = useEngine();
  const { raw } = usePlace();
  const screen = screenOf(engine.app, name);
  if (screen === undefined) throw new Error(`There is no screen ${name}`);
  const { params } = readParams(screen, raw);
  const change = (
    some: Readonly<Record<string, ParamValue | undefined>>,
    options?: { readonly push?: boolean },
  ) => engine.go(addressOf(screen, { ...params, ...some }), { replace: options?.push !== true });
  return [params, change] as const;
}

const shared = {
  useRead: useReadOperation,
  useReadPages: useReadPagesOperation,
  useAct: useActOperation,
  useForm: useFormOperation,
  useGo: useGoTo,
};

/** The types stand for the one implementation of all screens: an answer was made by the contract they come from. */
export const screenHooks = <const Name extends PageName>(name: Name): ScreenHooks<Name> =>
  ({ ...shared, useParams: () => useParamsOf(name) }) as unknown as ScreenHooks<Name>;

/** For the frame around the screens, which has lines of its own in the screen list. */
export const shellHooks = <const Of extends Server>(_server: Of): Hooks<Of, ShellOperation<Of>> =>
  shared as unknown as Hooks<Of, ShellOperation<Of>>;
