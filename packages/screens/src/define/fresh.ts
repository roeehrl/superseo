/**
 * What needs a recent sign-in: chapter 24 section 4, as `services/api/src/pipeline/access.ts` holds
 * it. The server refuses it anyway. The page asks first, so that nothing a person typed is lost on the way. Only
 * the generator reads this list, because the build of the main app holds no word of the admin app.
 */
import type { FreshRule } from './app.ts';
import type { Server } from './types.ts';

export const freshRules: Readonly<Record<Server, Readonly<Record<string, FreshRule>>>> = {
  main: {
    'mcp.token_create': 'always',
    'mcp.login_approve': { field: 'level', not_for: ['read_only', 'operate'] },
    'browser.vault_set': 'always',
    'runner.enroll_start': 'always',
    'member.role_set': 'always',
    'member.remove': 'always',
    'org.delete': 'always',
  },
  admin: {
    'support.view_as_start': 'always',
    'approval.approve': 'always',
    'staff.invite': 'always',
    'staff.role_set': 'always',
    'staff.remove': 'always',
  },
};
