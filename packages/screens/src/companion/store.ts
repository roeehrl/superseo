/**
 * Persistent Companion state across screen navigation: open/minimized height, docked vs floating mode,
 * active thread per scope (`product:<id>` or `org`), focused record anchor, and unsent drafts.
 */
import type { anchorKindSchema } from '@superseo/api-contract/ops/main/chat';
import type { z } from 'zod';
import { createStore, useStore } from '../define/store.ts';

export type CompanionOpen = 'closed' | 'half' | 'full';
export type CompanionAnchorKind = z.infer<typeof anchorKindSchema>;

export interface CompanionAnchor {
  readonly kind: CompanionAnchorKind;
  readonly id: string;
  readonly name: string | null;
}

export interface CompanionProductRef {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

export interface CompanionState {
  readonly open: CompanionOpen;
  readonly docked: boolean;
  readonly historyOpen: boolean;
  readonly scopeOverride: 'org' | null;
  readonly lastActiveProductId: string | null;
  readonly knownProducts: Readonly<Record<string, CompanionProductRef>>;
  readonly threadByScope: Readonly<Record<string, string>>;
  readonly draftByScope: Readonly<Record<string, string>>;
  readonly focusedAnchor: (CompanionAnchor & { readonly productId: string | null }) | null;
  readonly unread: boolean;
}

const initial: CompanionState = {
  open: 'closed',
  docked: true,
  historyOpen: false,
  scopeOverride: null,
  lastActiveProductId: null,
  knownProducts: {},
  threadByScope: {},
  draftByScope: {},
  focusedAnchor: null,
  unread: false,
};

export const companionStore = createStore<CompanionState>(initial);

export const scopeKeyOf = (productId: string | null): string =>
  productId === null ? 'org' : `product:${productId}`;

export interface OpenCompanionOptions {
  readonly productId?: string | null;
  readonly anchor?: {
    readonly kind: CompanionAnchorKind;
    readonly id: string;
    readonly name?: string | null;
  };
  readonly threadId?: string | null;
  readonly prompt?: string;
  readonly fresh?: boolean;
  readonly phoneHalf?: boolean;
}

/** Opens the Companion in-place without navigating away from the current screen. */
export function openCompanion(options: OpenCompanionOptions = {}): void {
  const now = companionStore.get();
  const hasProduct = options.productId !== undefined;
  const scopeKey = hasProduct ? scopeKeyOf(options.productId ?? null) : null;
  const nextThreads = { ...now.threadByScope };
  if (scopeKey !== null) {
    if (options.threadId !== undefined && options.threadId !== null) {
      nextThreads[scopeKey] = options.threadId;
    } else if (options.fresh === true) {
      delete nextThreads[scopeKey];
    }
  }
  const nextDrafts = { ...now.draftByScope };
  if (scopeKey !== null && options.prompt !== undefined) {
    nextDrafts[scopeKey] = options.prompt;
  }
  companionStore.set({
    ...now,
    open: options.phoneHalf ? 'half' : 'full',
    historyOpen: false,
    unread: false,
    scopeOverride: options.productId === null ? 'org' : null,
    lastActiveProductId: typeof options.productId === 'string' ? options.productId : now.lastActiveProductId,
    threadByScope: nextThreads,
    draftByScope: nextDrafts,
    focusedAnchor:
      options.anchor !== undefined
        ? {
            kind: options.anchor.kind,
            id: options.anchor.id,
            name: options.anchor.name ?? null,
            productId: options.productId ?? now.focusedAnchor?.productId ?? null,
          }
        : null,
  });
}

export function rememberCompanionProduct(product: CompanionProductRef): void {
  const now = companionStore.get();
  const prev = now.knownProducts[product.id];
  const nextLast = now.scopeOverride === 'org' ? now.lastActiveProductId : product.id;
  if (
    prev !== undefined &&
    prev.key === product.key &&
    prev.name === product.name &&
    now.lastActiveProductId === nextLast
  ) {
    return;
  }
  companionStore.set({
    ...now,
    lastActiveProductId: nextLast,
    knownProducts: {
      ...now.knownProducts,
      [product.id]: { id: product.id, key: product.key, name: product.name },
    },
  });
}

export function startNewCompanionChat(scopeKey: string, onOrgScreen: boolean): void {
  const now = companionStore.get();
  const targetScope = onOrgScreen ? 'org' : scopeKey;
  const next = { ...now.threadByScope };
  delete next[targetScope];
  companionStore.set({
    ...now,
    threadByScope: next,
    focusedAnchor: null,
    historyOpen: false,
    ...(onOrgScreen ? { scopeOverride: 'org' as const } : {}),
  });
}

export function minimizeCompanion(): void {
  const now = companionStore.get();
  if (now.open === 'closed') return;
  companionStore.set({ ...now, open: 'closed' });
}

export function toggleCompanion(phoneHalf = false): void {
  const now = companionStore.get();
  if (now.open === 'closed') {
    companionStore.set({ ...now, open: phoneHalf ? 'half' : 'full', unread: false });
  } else {
    companionStore.set({ ...now, open: 'closed' });
  }
}

export function setCompanionOpen(open: CompanionOpen): void {
  const now = companionStore.get();
  companionStore.set({ ...now, open, ...(open === 'closed' ? {} : { unread: false }) });
}

export function setCompanionDocked(docked: boolean): void {
  const now = companionStore.get();
  companionStore.set({ ...now, docked });
}

export function setCompanionHistoryOpen(historyOpen: boolean): void {
  const now = companionStore.get();
  companionStore.set({ ...now, historyOpen });
}

export function setCompanionScopeOverride(scopeOverride: 'org' | null): void {
  const now = companionStore.get();
  companionStore.set({ ...now, scopeOverride, historyOpen: false });
}

export function setCompanionThread(scopeKey: string, threadId: string | null): void {
  const now = companionStore.get();
  const next = { ...now.threadByScope };
  if (threadId === null) delete next[scopeKey];
  else next[scopeKey] = threadId;
  companionStore.set({ ...now, threadByScope: next, historyOpen: false });
}

export function setCompanionDraft(scopeKey: string, text: string): void {
  const now = companionStore.get();
  companionStore.set({
    ...now,
    draftByScope: { ...now.draftByScope, [scopeKey]: text },
  });
}

export function clearCompanionFocus(): void {
  const now = companionStore.get();
  companionStore.set({ ...now, focusedAnchor: null });
}

export function markCompanionUnread(): void {
  const now = companionStore.get();
  if (now.open === 'closed' && !now.unread) {
    companionStore.set({ ...now, unread: true });
  }
}

/** Resets Companion state (used by tests). */
export function resetCompanionStore(): void {
  companionStore.set(initial);
}

export const useCompanionState = (): CompanionState => useStore(companionStore);
