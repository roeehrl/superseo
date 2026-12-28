/** Shared types and formatting helpers for AdminSupport. */
import type { DataOf } from '@superseo/screens/define';

export type ViewAsList = DataOf<'admin', 'support.view_as_list'>;
export type ViewAsSession = ViewAsList['items'][number];
export type SupportFilter = 'all' | 'read_only' | 'with_writes';
export type CustomerList = DataOf<'admin', 'customer.list'>;
export type StaffList = DataOf<'admin', 'staff.list'>;
export type StaffMember = StaffList['items'][number];

export const refresh = ['support.view_as_list'] as const;

export const filterWords = {
  all: 'adminSupport.filter.all',
  read_only: 'adminSupport.filter.read_only',
  with_writes: 'adminSupport.filter.with_writes',
} as const satisfies Record<SupportFilter, string>;

export const mainRoleWords = {
  owner: 'adminSupport.role.owner',
  admin: 'adminSupport.role.admin',
  member: 'adminSupport.role.member',
  viewer: 'adminSupport.role.viewer',
} as const satisfies Record<ViewAsSession['reads_as']['role'], string>;

export const adminRoleWords = {
  owner: 'adminSupport.admin_role.owner',
  admin: 'adminSupport.admin_role.admin',
  scoped: 'adminSupport.admin_role.scoped',
  support: 'adminSupport.admin_role.support',
} as const satisfies Record<StaffMember['role'], string>;

export const staffStateWords = {
  invited: 'adminSupport.staff_state.invited',
  active: 'adminSupport.staff_state.active',
  removed: 'adminSupport.staff_state.removed',
} as const satisfies Record<StaffMember['state'], string>;

export const dot = ' · ';
