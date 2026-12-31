/** System-wide Companion Chat: persistent store, live page context snapshot, presence, and panel UI. */
export { type SnapshotInput, snapshotCompanionContext } from './context-snapshot.ts';
export { CompanionButton, CompanionProvider, CompanionSurface } from './panel.tsx';
export { useCompanionHost, useCompanionPageOpen } from './presence.ts';
export {
  type CompanionAnchor,
  type CompanionAnchorKind,
  type CompanionOpen,
  type CompanionState,
  clearCompanionFocus,
  companionStore,
  markCompanionUnread,
  minimizeCompanion,
  type OpenCompanionOptions,
  openCompanion,
  resetCompanionStore,
  scopeKeyOf,
  setCompanionDocked,
  setCompanionDraft,
  setCompanionHistoryOpen,
  setCompanionOpen,
  setCompanionScopeOverride,
  setCompanionThread,
  toggleCompanion,
  useCompanionState,
} from './store.ts';
