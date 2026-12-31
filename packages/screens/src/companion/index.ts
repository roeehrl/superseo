/** System-wide Companion Chat: persistent store, live page context snapshot, presence, and panel UI. */
export { type SnapshotInput, snapshotCompanionContext } from './context-snapshot.ts';
export { MarkdownProse } from './markdown.tsx';
export { CompanionButton, CompanionProvider, CompanionSurface, useCompanionDockedOpen } from './panel.tsx';
export { useCompanionHost, useCompanionPageOpen } from './presence.ts';
export {
  type CompanionAnchor,
  type CompanionAnchorKind,
  type CompanionOpen,
  type CompanionProductRef,
  type CompanionState,
  clearCompanionFocus,
  companionStore,
  markCompanionUnread,
  minimizeCompanion,
  type OpenCompanionOptions,
  openCompanion,
  rememberCompanionProduct,
  resetCompanionStore,
  scopeKeyOf,
  setCompanionDocked,
  setCompanionDraft,
  setCompanionHistoryOpen,
  setCompanionOpen,
  setCompanionScopeOverride,
  setCompanionThread,
  startNewCompanionChat,
  toggleCompanion,
  useCompanionState,
} from './store.ts';
