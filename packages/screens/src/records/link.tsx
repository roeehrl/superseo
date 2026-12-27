/** A record by its kind and id, as a link to the screen that shows it. The kinds are the tables of chapter 27. */
import { Link, Text } from '@superseo/ui';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';

/** The screen of each kind, and the parameter that its id is. */
const places: Readonly<Record<string, readonly [screen: string, param: string]>> = {
  approvals: ['ApprovalDetail', 'approval'],
  standing_approvals: ['StandingApprovalDetail', 'standing'],
  drafts: ['Draft', 'draft'],
  placements: ['Placements', 'placement'],
  threads: ['Inbox', 'thread'],
  chat_threads: ['Chats', 'thread'],
  leads: ['LeadDetail', 'lead'],
  sequences: ['SequenceDetail', 'sequence'],
  mailboxes: ['Mailboxes', 'mailbox'],
  opportunities: ['Opportunities', 'opportunity'],
  insights: ['Insights', 'insight'],
  revisions: ['Revision', 'revision'],
  lessons: ['Lessons', 'lesson'],
  knowledge_items: ['Knowledge', 'item'],
  runs: ['RunDetail', 'run'],
  venues: ['VenueDetail', 'venue'],
  browser_sessions: ['BrowserSession', 'session'],
  connections: ['Connections', 'connection'],
  accounts: ['Accounts', 'account'],
};

/** The address of a record, or null where no screen of this app shows its kind. */
export function useRecordAddress(): (kind: string, id: string) => string | null {
  const { app } = useEngine();
  return (kind, id) => {
    const [name, param] = places[kind] ?? [];
    const screen = name === undefined ? undefined : screenOf(app, name);
    if (screen === undefined || param === undefined) return null;
    // A screen that takes no such parameter would open without the record, and seem to show it.
    if (!screen.params.some((one) => one.name === param)) {
      const isList = screen.params.every((one) => one.required !== true && one.in !== 'path');
      return isList ? addressOf(screen) : null;
    }
    return addressOf(screen, { [param]: id });
  };
}

export interface RecordLinkProps {
  readonly kind: string;
  readonly id: string;
  /** The name of the record. */
  readonly children: string;
  readonly anchor?: string | undefined;
}

export function RecordLink({ kind, id, children, anchor }: RecordLinkProps) {
  const address = useRecordAddress()(kind, id);
  if (address === null) return <Text>{children}</Text>;
  return (
    <Link href={address} {...(anchor === undefined ? {} : { anchor })}>
      {children}
    </Link>
  );
}
