/** `member` of the main registry: The people of the organization and their roles */
import { z } from 'zod';
import { mainRoleSchema } from '../../manifest/access.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { languageSchema } from './task.ts';

/** An address that somebody types. It is kept in small letters. */
export const emailAddressSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const signInMethodSchema = z.enum(['google', 'email_link']);

/** One person of the organization, as everybody in it sees them. Chapter 18b section 4.2. */
export const memberSchema = z.strictObject({
  membership_id: idSchema,
  name: z.string(),
  email: z.string(),
  role: mainRoleSchema,
  state: z.enum(['active', 'removed']),
  /** The account was closed for every organization, so nobody signs in with it. */
  is_disabled: z.boolean(),
  is_you: z.boolean(),
  /**
   * What the approver rule lets them say yes to today (D45). `own_accounts`: only what leaves from an account
   * of theirs, and for an admin also what leaves from one of the organization itself. An operation whose line
   * needs a higher role than theirs is not theirs to approve under any rule.
   */
  approves: z.enum(['everything', 'own_accounts', 'nothing']),
  signs_in_with: signInMethodSchema,
  last_sign_in_at: timestampSchema.nullable(),
  /** The last use of a session that is still open and looks at this organization. */
  last_active_at: timestampSchema.nullable(),
  joined_at: timestampSchema,
});

/** An open invitation. The link is in the mail alone, and in no answer. */
export const invitationSchema = z.strictObject({
  id: idSchema,
  email: z.string(),
  role: mainRoleSchema,
  /** Null: no member of the organization invited them. */
  invited_by: actorSchema.nullable(),
  /** When it was sent last. */
  sent_at: timestampSchema,
  expires_at: timestampSchema,
});

/** What a lower role or a removal changed besides the person. */
const alsoChanged = {
  /** Standing approvals that paused, because the person who gave them may no longer approve (24 section 7). */
  standing_approvals_paused: z.int().min(0),
  /** They were the backup person of the notices. Nobody is now, until `settings.backup_person_set` names one. */
  was_backup_person: z.boolean(),
};

/** What a person sets about themselves. It is the same in every organization of theirs. */
export const profileSchema = z.strictObject({
  name: z.string(),
  email: z.string(),
  /** Null: the language of the device. */
  locale: z.string().nullable(),
  /** Null: that of the organization. */
  time_zone: z.string().nullable(),
});

/** One sign-in of the caller in the main app. */
export const sessionSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(['browser', 'phone']),
  device_name: z.string(),
  signed_in_with: signInMethodSchema,
  signed_in_at: timestampSchema,
  last_used_at: timestampSchema,
  /** When it ends if nobody uses it again. */
  expires_at: timestampSchema,
  /** The session of this call. Never true for an agent, which has a login of its own. */
  is_current: z.boolean(),
});

const people = { screen: 'Settings', params: { section: 'people' } } as const;
const account = { screen: 'Settings', params: { section: 'account' } } as const;
const invitationInput = z.strictObject({ invitation_id: idSchema });

export default mainContracts('member', {
  'member.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Also those who left, who still have a name on what they decided. */
      include_removed: z.boolean().default(false),
    }),
    output: pageOf(memberSchema).extend({
      /** The open invitations, the newest first. They come with the first page. */
      invitations: z.array(invitationSchema),
    }),
    show: { result: people },
  }),
  'member.invite': operation({
    input: z.strictObject({
      email: emailAddressSchema,
      /** Only an owner invites an owner. */
      role: mainRoleSchema,
    }),
    output: invitationSchema,
    show: { result: people },
  }),
  'member.invite_cancel': operation({
    input: invitationInput,
    output: z.strictObject({ id: idSchema, email: z.string(), state: z.literal('cancelled') }),
    show: { result: people },
  }),
  'member.invite_resend': operation({
    input: invitationInput,
    output: invitationSchema,
    show: { result: people },
  }),
  'member.invite_accept': operation({
    /** What the link of the mail carries. */
    input: z.strictObject({ token: z.string().min(1).max(200) }),
    output: z.strictObject({
      org_id: idSchema,
      org_name: z.string(),
      membership_id: idSchema,
      role: mainRoleSchema,
    }),
  }),
  'member.role_set': operation({
    input: z.strictObject({ membership_id: idSchema, role: mainRoleSchema }),
    output: memberSchema.extend(alsoChanged),
    show: { result: people },
  }),
  'member.remove': operation({
    input: z.strictObject({ membership_id: idSchema }),
    output: memberSchema.extend({
      ...alsoChanged,
      /** Their agent logins and API tokens in this organization that ended. */
      logins_ended: z.int().min(0),
      tokens_ended: z.int().min(0),
    }),
    show: { result: people },
  }),
  'member.profile_update': operation({
    input: z
      .strictObject({
        name: z.string().trim().min(1).max(120).optional(),
        locale: languageSchema.nullable().optional(),
        time_zone: z.string().max(100).nullable().optional(),
      })
      .refine((input) => Object.values(input).some((value) => value !== undefined), {
        error: 'Name at least one thing to change',
      }),
    output: profileSchema,
    show: { result: account },
  }),
  'member.session_list': operation({
    input: z.strictObject({}),
    /** The last used first. A session that is over is not there. */
    output: z.strictObject({ sessions: z.array(sessionSchema) }),
    show: { result: account },
  }),
  'member.session_end': operation({
    input: z.strictObject({ session_id: idSchema }),
    output: z.strictObject({
      id: idSchema,
      device_name: z.string(),
      state: z.literal('ended'),
      /** The caller signed themselves out. */
      was_current: z.boolean(),
    }),
    show: { result: account },
  }),
});
