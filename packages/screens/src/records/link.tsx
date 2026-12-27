/**
 * A record by its kind and id, as a link to the screen that shows it. A kind is a table of chapter 27, `drafts`, or
 * the word that the audit log and a decision have for one of its records, `draft`.
 */
import { Link, Text } from '@superseo/ui';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';

/** The screen that shows a kind, and the parameter that the id is. The kind by its table, and as a log names one. */
const kinds: readonly (readonly [table: string, one: string, screen: string, param: string])[] = [
  ['approvals', 'approval', 'ApprovalDetail', 'approval'],
  ['standing_approvals', 'standing_approval', 'StandingApprovalDetail', 'standing'],
  ['drafts', 'draft', 'Draft', 'draft'],
  ['placements', 'placement', 'Placements', 'placement'],
  ['threads', 'thread', 'Inbox', 'thread'],
  ['mail_threads', 'mail_thread', 'Inbox', 'thread'],
  ['chat_threads', 'chat_thread', 'Chats', 'thread'],
  ['leads', 'lead', 'LeadDetail', 'lead'],
  ['sequences', 'sequence', 'SequenceDetail', 'sequence'],
  ['mailboxes', 'mailbox', 'Mailboxes', 'mailbox'],
  ['opportunities', 'opportunity', 'Opportunities', 'opportunity'],
  ['insights', 'insight', 'Insights', 'insight'],
  ['revisions', 'revision', 'Revision', 'revision'],
  ['lessons', 'lesson', 'Lessons', 'lesson'],
  ['org_lessons', 'org_lesson', 'Lessons', 'lesson'],
  ['plan_items', 'plan_item', 'ProductPlan', 'item'],
  ['campaigns', 'campaign', 'Campaign', 'campaign'],
  ['audiences', 'audience', 'ProductProfile', 'audience'],
  ['product_profiles', 'product_profile', 'ProductProfile', 'profile'],
  ['prompt_sets', 'prompt_set', 'ProductAIAnswers', 'prompt_set'],
  ['knowledge_items', 'knowledge_item', 'Knowledge', 'item'],
  ['runs', 'run', 'RunDetail', 'run'],
  ['venues', 'venue', 'VenueDetail', 'venue'],
  ['browser_sessions', 'browser_session', 'BrowserSession', 'session'],
  ['connections', 'connection', 'Connections', 'connection'],
  ['accounts', 'account', 'Accounts', 'account'],
];
const places = new Map(
  kinds.flatMap(([table, one, ...place]) => [
    [table, place],
    [one, place],
  ]),
);

export interface RecordAddressOptions {
  /** The product key, required when the target screen lives under `/p/[product]`. */
  readonly product?: string | undefined;
}

/** The address of a record, or null where no screen of this app shows its kind. */
export function useRecordAddress(): (
  kind: string,
  id: string,
  options?: RecordAddressOptions,
) => string | null {
  const { app } = useEngine();
  return (kind, id, options) => {
    const [name, param] = places.get(kind) ?? [];
    const screen = name === undefined ? undefined : screenOf(app, name);
    if (screen === undefined || param === undefined) return null;
    const needsProduct = screen.params.some((one) => one.name === 'product' && one.required === true);
    const product = options?.product;
    if (needsProduct && (product === undefined || product === '')) return null;
    const extra = needsProduct && product !== undefined ? { product } : {};
    // A screen that takes no such parameter would open without the record, and seem to show it.
    if (!screen.params.some((one) => one.name === param)) {
      const isList = screen.params.every(
        (one) => one.name === 'product' || (one.required !== true && one.in !== 'path'),
      );
      return isList ? addressOf(screen, extra) : null;
    }
    return addressOf(screen, { ...extra, [param]: id });
  };
}

export interface RecordLinkProps {
  readonly kind: string;
  readonly id: string;
  /** The product key, where the target screen is under `/p/[product]`. */
  readonly product?: string | undefined;
  /** The name of the record. */
  readonly children: string;
  readonly anchor?: string | undefined;
}

export function RecordLink({ kind, id, product, children, anchor }: RecordLinkProps) {
  const address = useRecordAddress()(kind, id, product === undefined ? undefined : { product });
  if (address === null) return <Text>{children}</Text>;
  return (
    <Link href={address} {...(anchor === undefined ? {} : { anchor })}>
      {children}
    </Link>
  );
}
