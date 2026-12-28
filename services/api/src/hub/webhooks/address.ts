/**
 * Where a webhook may point. An address that an organization types is called from inside our network, so it
 * must not reach what is only there: another service of the platform, the server itself, its provider's
 * metadata. The name is checked when it is saved, and what it resolves to is checked at every call.
 */
import { isIP } from 'node:net';
import { isPublicIp } from '@superseo/connectors';

/** Names that never leave the machine or the local network. */
const localName = /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|corp|private|home\.arpa)$/;

/** What is wrong with an address that a person typed, or null. For `event.webhook_save`. */
export function webhookAddressProblem(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return 'Give a full address, such as https://hooks.example.com/superseo.';
  }
  if (url.protocol !== 'https:') return 'The address must begin with https://.';
  if (url.username !== '' || url.password !== '') {
    return 'Leave the name and the password out of the address. Each delivery is signed.';
  }
  if (url.hash !== '') return 'Leave out the part after #. It is never sent.';
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host) !== 0) {
    return isPublicIp(host) ? null : 'This address is not on the public internet.';
  }
  if (!host.includes('.') || localName.test(host)) return 'This name is not on the public internet.';
  return null;
}
