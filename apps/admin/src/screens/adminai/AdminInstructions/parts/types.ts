/** Shared types and word tables for AdminInstructions. Chapter 18b section 5.11. */
import type { DataOf } from '@superseo/screens/define';

export type InstructionList = DataOf<'admin', 'instruction.list'>;
export type InstructionLayer = InstructionList['layers'][number];
export type InstructionVersion = DataOf<'admin', 'instruction.get'>;
export type PlaybookList = DataOf<'admin', 'playbook.list'>;
export type PlaybookEntry = PlaybookList['playbooks'][number];
export type PlaybookVersion = DataOf<'admin', 'playbook.get'>;
export type EvalRunDetail = DataOf<'admin', 'evaluation.run_get'>;
export type ProductType = PlaybookEntry['product_type'];

export const productTypeWords = {
  store_app: 'adminInstructions.product_type.store_app',
  browser_extension: 'adminInstructions.product_type.browser_extension',
  desktop_plugin: 'adminInstructions.product_type.desktop_plugin',
  open_source: 'adminInstructions.product_type.open_source',
  appliance: 'adminInstructions.product_type.appliance',
  business_platform: 'adminInstructions.product_type.business_platform',
} as const satisfies Record<ProductType, string>;

export const instructionStateWords = {
  draft: 'adminInstructions.state.draft',
  current: 'adminInstructions.state.current',
  superseded: 'adminInstructions.state.superseded',
} as const;

export const playbookStateWords = {
  draft: 'adminInstructions.state.draft',
  in_evaluation: 'adminInstructions.state.in_evaluation',
  in_shadow: 'adminInstructions.state.in_shadow',
  live: 'adminInstructions.state.live',
  retired: 'adminInstructions.state.retired',
} as const;

export const viewWords = {
  changes: 'adminInstructions.open.view_changes',
  whole: 'adminInstructions.open.view_whole',
  side_by_side: 'adminInstructions.open.view_side_by_side',
} as const;

export type OpenTarget =
  | { readonly kind: 'layer'; readonly layer: InstructionLayer }
  | { readonly kind: 'playbook'; readonly playbook: PlaybookEntry };

export function stateTone(state: string): 'fair' | 'magenta' | 'sea' | 'watch' | 'foul' | 'plain' {
  switch (state) {
    case 'live':
    case 'current':
      return 'fair';
    case 'in_shadow':
      return 'sea';
    case 'in_evaluation':
      return 'watch';
    case 'retired':
    case 'superseded':
      return 'plain';
    default:
      return 'magenta';
  }
}

export function productTypeIcon(type: ProductType) {
  switch (type) {
    case 'store_app':
      return 'store' as const;
    case 'browser_extension':
      return 'globe' as const;
    case 'desktop_plugin':
      return 'screen' as const;
    case 'open_source':
      return 'branch' as const;
    case 'appliance':
      return 'shield' as const;
    case 'business_platform':
      return 'building' as const;
  }
}
