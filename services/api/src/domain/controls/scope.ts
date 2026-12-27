import type { ReadContext } from '../../context.ts';

/** The organizations a platform admin may see, for a `uuid[]` that means every one when it is null. */
export const scopeOf = ({ scopeOrgIds }: ReadContext): string[] | null =>
  scopeOrgIds === null ? null : [...scopeOrgIds];
