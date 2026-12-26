/** People, organizations and who belongs to them: the tables of migration 0010, and the platform's staff. */
import { createHash } from 'node:crypto';
import type {
  Devices,
  GuiPrefs,
  Identities,
  Invitations,
  Memberships,
  NotificationDeliveries,
  NotificationPrefs,
  NotificationRules,
  NotificationSchedules,
  Notifications,
  Organizations,
  OrgSettings,
  PlatformStaff,
  WeeklyReviews,
} from '@superseo/db';
import type { Build, Given } from './build.ts';

const day = 86_400_000;
export const hashOfToken = (value: string): Buffer => createHash('sha256').update(value).digest();

export function buildIdentity(build: Build, values: Given<Identities> = {}) {
  const n = build.next();
  return build.row('identities', {
    email: `person${n}@people.example`,
    name: `Person ${n}`,
    email_verified_at: build.at(),
    ...values,
  });
}

/** An organization with its settings, which every organization has from its first moment. */
export async function buildOrganization(
  build: Build,
  values: Given<Organizations> = {},
  settings: Given<OrgSettings> = {},
) {
  const organization = await build.row('organizations', { name: `Organization ${build.next()}`, ...values });
  await build.row('org_settings', { level_ceiling: 'full', ...settings, org_id: organization.id });
  return organization;
}

export const buildMembership = (build: Build, values: Given<Memberships, 'org_id' | 'identity_id'>) =>
  build.row('memberships', { role: 'member', ...values });

export function buildInvitation(build: Build, values: Given<Invitations, 'org_id'>) {
  const n = build.next();
  return build.row('invitations', {
    email: `invited${n}@people.example`,
    role: 'member',
    token_hash: hashOfToken(`invitation-${n}`),
    expires_at: build.at(7 * day),
    ...values,
  });
}

export const buildGuiPrefs = (build: Build, values: Given<GuiPrefs, 'identity_id'>) =>
  build.row('gui_prefs', { app: 'app', mode: values.app === 'admin' ? null : 'simple', ...values });

/** A web device needs its two keys: `web_push_keys`. */
export const buildDevice = (build: Build, values: Given<Devices, 'identity_id'>) =>
  build.row('devices', { kind: 'ios', name: 'A phone', push_address: `push-${build.next()}`, ...values });

export const buildNotification = (
  build: Build,
  values: Given<Notifications, 'org_id' | 'record_kind' | 'record_id'>,
) => build.row('notifications', { event: 'standing.paused', urgency: 'stop', ...values });

export const buildNotificationRule = (build: Build, values: Given<NotificationRules, 'event'>) =>
  build.row('notification_rules', {
    urgency: 'fyi',
    channels: ['in_app', 'digest'],
    reaches: 'approvers',
    ...values,
  });

export const buildNotificationDelivery = (
  build: Build,
  values: Given<NotificationDeliveries, 'org_id' | 'notification_id' | 'membership_id'>,
) =>
  build.row('notification_deliveries', { channel: 'in_app', step: 'first', due_at: build.at(), ...values });

export const buildNotificationPref = (
  build: Build,
  values: Given<NotificationPrefs, 'org_id' | 'membership_id'>,
) =>
  build.row('notification_prefs', { event: 'standing.released', channel: 'email', is_on: false, ...values });

export const buildNotificationSchedule = (
  build: Build,
  values: Given<NotificationSchedules, 'org_id' | 'membership_id'>,
) => build.row('notification_schedules', values);

/** `week_start` is a Monday. */
export const buildWeeklyReview = (build: Build, values: Given<WeeklyReviews, 'org_id' | 'membership_id'>) =>
  build.row('weekly_reviews', { week_start: '2027-01-04', ...values });

/** One person of the platform's own team. */
export function buildPlatformStaff(build: Build, values: Given<PlatformStaff, 'identity_id'>) {
  return build.row('platform_staff', {
    email: `staff${build.next()}@people.example`,
    role: 'admin',
    state: 'active',
    joined_at: build.at(),
    ...values,
  });
}
