/**
 * What a screen is typed by. Its address, parameters, role, marks and operations are lines of the screen list
 * (`apps/<app>/src/gui/screens.ts`), and nothing here says them again. Chapter 01 section 11, 18a section 4.
 *
 * The manifests are imported as types alone. Their values hold the lists of both apps, and the build of the main
 * app must not hold a word of the admin app.
 */
import type {
  AdminContractOf,
  AdminData,
  AdminInput,
  MainContractOf,
  MainData,
  MainInput,
} from '@superseo/api-contract/ops/typed';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';
import type {
  AdminScreenName,
  adminScreenManifest,
  MainScreenName,
  mainScreenManifest,
} from '@superseo/api-contract/screens';
import type { OutsidePageName, outsidePages } from './outside-pages.ts';

export type Server = 'main' | 'admin';
export type ScreenName = MainScreenName | AdminScreenName;
/** A screen of the list, or one of the pages before a session. */
export type PageName = ScreenName | OutsidePageName;

export type ServerOf<Name extends PageName> = Name extends MainScreenName
  ? 'main'
  : Name extends AdminScreenName
    ? 'admin'
    : Server;

type MainEntry = (typeof mainScreenManifest)['screens'][number];
type AdminEntry = (typeof adminScreenManifest)['screens'][number];
export type EntryOf<Name extends ScreenName> = Extract<MainEntry | AdminEntry, { name: Name }>;

/* Parameters. */

interface AnyParam {
  readonly name: string;
  readonly type: string;
  readonly values?: readonly string[];
  readonly default?: string;
  readonly two_dates?: boolean;
  readonly required?: boolean;
}

/** `2027-01-01..2027-01-12`: two dates in place of a listed window (18a section 4). */
export type TwoDates = `${string}..${string}`;

type ValueOf<Param extends AnyParam> = Param extends { type: 'number' }
  ? number
  : Param extends { type: 'boolean' }
    ? boolean
    : Param extends { values: infer Values extends readonly string[] }
      ? Values[number] | (Param extends { two_dates: true } ? TwoDates : never)
      : string;

/** What a screen reads. One that has a default or is required is always there. */
type Read<Param extends AnyParam> = Param extends { default: string } | { required: true }
  ? ValueOf<Param>
  : ValueOf<Param> | null;

type ParamsIn<Params extends readonly AnyParam[]> = {
  readonly [Param in Params[number] as Param['name']]: Read<Param>;
};
type GivenIn<Params extends readonly AnyParam[]> = {
  readonly [Param in Params[number] as Param extends { required: true }
    ? Param['name']
    : never]: ValueOf<Param>;
} & {
  readonly [Param in Params[number] as Param extends { required: true } ? never : Param['name']]?:
    | ValueOf<Param>
    | null
    | undefined;
};

type ParamListOf<Name extends PageName> = Name extends OutsidePageName
  ? Extract<(typeof outsidePages)[number], { name: Name }>['params']
  : Name extends ScreenName
    ? EntryOf<Name>['params']
    : never;

/** The parameters as the screen reads them. */
export type ParamsOf<Name extends PageName> = ParamsIn<ParamListOf<Name>>;
/** The parameters as a link gives them. */
export type GivenParams<Name extends PageName> = GivenIn<ParamListOf<Name>>;
/** Null where every parameter may be left out. */
export type LinkArgs<Name extends PageName> =
  Record<never, never> extends GivenParams<Name> ? [params?: GivenParams<Name>] : [params: GivenParams<Name>];

/* Operations. */

type MainShell = (typeof mainScreenManifest)['shell_operations'][number];
type AdminShell = (typeof adminScreenManifest)['shell_operations'][number];

/** The operations that a screen may call: those that its line names, and those of the frame around it. */
export type OperationOf<Name extends PageName> = Name extends MainScreenName
  ? Extract<EntryOf<Name>['operations'][number] | MainShell, MainOperationName>
  : Name extends AdminScreenName
    ? Extract<EntryOf<Name>['operations'][number] | AdminShell, AdminOperationName>
    : never;

export type AnyOperation<Of extends Server> = Of extends 'main' ? MainOperationName : AdminOperationName;
export type ShellOperation<Of extends Server> = Of extends 'main'
  ? Extract<MainShell, MainOperationName>
  : Extract<AdminShell, AdminOperationName>;

export type InputOf<Of extends Server, Operation extends string> = Of extends 'main'
  ? Operation extends MainOperationName
    ? MainInput<Operation>
    : never
  : Operation extends AdminOperationName
    ? AdminInput<Operation>
    : never;
export type DataOf<Of extends Server, Operation extends string> = Of extends 'main'
  ? Operation extends MainOperationName
    ? MainData<Operation>
    : never
  : Operation extends AdminOperationName
    ? AdminData<Operation>
    : never;
export type ContractOf<Of extends Server, Operation extends string> = Of extends 'main'
  ? Operation extends MainOperationName
    ? MainContractOf<Operation>
    : never
  : Operation extends AdminOperationName
    ? AdminContractOf<Operation>
    : never;
