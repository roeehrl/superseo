/** What the generator writes about an app, in the form that the engine reads. */
import type { AnyContract, GroupContracts } from '@superseo/api-contract/ops';
import type { Effect, Release } from '@superseo/api-contract/registry';
import type { ScreenManifestParam } from '@superseo/api-contract/screens';
import type { WordLoader } from '@superseo/i18n';
import type { ComponentType, ReactNode } from 'react';
import type { ScreenDefinition } from './define-screen.ts';
import type { Server } from './types.ts';

/** One screen of an app, or one page before a session. */
export interface ScreenInfo {
  readonly name: string;
  /** The folder of its mockup, and of the screen. */
  readonly group: string;
  readonly shell: 'desktop' | 'phone';
  readonly frame: 'main' | 'bare' | 'phone' | 'admin';
  /** Every pattern that opens it, the main one first. */
  readonly addresses: readonly string[];
  readonly params: readonly ScreenManifestParam[];
  /** The lowest role that may open it. `anyone` needs no session. */
  readonly role: string;
  /** The lowest role that may use its controls that write, where the chapter names one. */
  readonly acts_as: string | null;
  readonly power_mode: boolean;
  readonly agent_may_show: boolean;
  /** False for the pages that no agent may show, mark or read. */
  readonly registers_view: boolean;
  readonly agent_bar: string | null;
  readonly marks: readonly string[];
  readonly parent: string | null;
  readonly tab: string | null;
  readonly step: number | null;
  readonly mirrors: string | null;
}

/** The effect of an operation, how it is released, and the lowest role that may call it. */
export type OperationRule = readonly [effect: Effect, release: Release, role: string];

/** When an operation needs a recent sign-in: always, or unless a field has one of these values. */
export type FreshRule = 'always' | { readonly field: string; readonly not_for: readonly string[] };

export type ScreenLoader = () => Promise<{ readonly default: ScreenDefinition }>;
export type ContractLoader = () => Promise<{
  readonly default: Pick<GroupContracts, 'group'> & {
    readonly operations: Readonly<Record<string, AnyContract>>;
  };
}>;

export interface FrameProps {
  /** Null while no address has been read, and at an address that no screen has. */
  readonly screen: ScreenInfo | null;
  readonly children: ReactNode;
}

export interface AppDefinition {
  readonly server: Server;
  /** What `/` opens. */
  readonly home: string;
  readonly screens: readonly ScreenInfo[];
  /** The screens that have a folder. A release has all of them. */
  readonly registry: Readonly<Record<string, ScreenLoader>>;
  /** The words of each screen, read with its code. */
  readonly words: Pick<WordLoader, 'load'>;
  readonly operations: Readonly<Record<string, OperationRule>>;
  /** The operations that need a fresh sign-in (chapter 24 section 4). */
  readonly fresh: Readonly<Record<string, FreshRule>>;
  readonly contracts: Readonly<Record<string, ContractLoader>>;
  /** What stands around every screen: `packages/screens/src/shell`. */
  readonly Frame: ComponentType<FrameProps> | null;
}

export const screenOf = (app: AppDefinition, name: string): ScreenInfo | undefined =>
  app.screens.find((screen) => screen.name === name);

/** The contract of one operation, read when it is needed: a form asks for it, and most screens do not. */
export async function contractOf(app: AppDefinition, operation: string): Promise<AnyContract> {
  const [group = ''] = operation.split('.');
  const loaded = await app.contracts[group]?.();
  const contract = loaded?.default.operations[operation];
  if (contract === undefined) throw new Error(`There is no contract of ${operation}`);
  return contract;
}
