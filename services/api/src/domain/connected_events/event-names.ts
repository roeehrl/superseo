/** The names by which `event.list` and a webhook ask for events. Chapter 01 section 8. */
import { events } from '@superseo/api-contract/manifest/events';
import { mainOperations } from '@superseo/api-contract/registry';

/** A change with no event of its own writes one with the name of its operation. A READ writes none. */
const written: readonly string[] = [
  ...events.map(({ key }) => key),
  ...mainOperations.filter(({ effect }) => effect !== 'READ').map(({ name }) => name),
];

/**
 * The operations whose events belong to one person: their page, their notices and their tokens. The hub gives
 * them to that person alone, so they never leave the organization.
 */
const isPersonal = (name: string): boolean => /^(gui|notification)\.|^mcp\.token_/.test(name);
const sentOut = written.filter((name) => !isPersonal(name));

const isAmong = (names: readonly string[], name: string): boolean =>
  name.endsWith('.*') ? names.some((one) => one.startsWith(name.slice(0, -1))) : names.includes(name);

/** What is wrong with the name of an event that a caller wants to read, or null. */
export const eventNameProblem = (name: string): string | null =>
  isAmong(written, name) ? null : `There is no event ${name}.`;

/** What is wrong with one of the events that a webhook asks for, or null. */
export const webhookEventProblem = (name: string): string | null =>
  eventNameProblem(name) ??
  (isAmong(sentOut, name) ? null : `${name} belongs to one person, and is sent to no webhook.`);
