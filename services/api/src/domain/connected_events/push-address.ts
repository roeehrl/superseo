/**
 * Where a push may go: Expo's push service for a phone, and the push services of the browsers. Chapter 05
 * section 6.7. The address comes from a page, and the worker posts to it, so no other host is taken
 * (24 section 9). A device that no push can reach would also count as a way to a person who has none.
 */
export type DeviceKind = 'ios' | 'android' | 'web';

const phoneToken = /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

const browserServices = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/,
];

function isBrowserService(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username, password } = new URL(address);
  return (
    protocol === 'https:' &&
    port === '' &&
    username === '' &&
    password === '' &&
    browserServices.some((host) => host.test(hostname))
  );
}

const base64url = /^[A-Za-z0-9_-]+={0,2}$/;
const bytesOf = (text: string): Buffer | null =>
  base64url.test(text) ? Buffer.from(text, 'base64url') : null;

export interface PushTarget {
  readonly kind: DeviceKind;
  readonly push_address: string;
  readonly web_push_keys?: { readonly p256dh: string; readonly auth: string } | undefined;
}

/** What is wrong with the address or the keys of a device, or null. */
export function pushTargetProblem({
  kind,
  push_address,
  web_push_keys: keys,
}: PushTarget): { field: 'push_address' | 'web_push_keys'; text: string } | null {
  if (kind !== 'web') {
    if (!phoneToken.test(push_address)) {
      return { field: 'push_address', text: "The phone's Expo push token, such as ExponentPushToken[...]." };
    }
    return keys === undefined
      ? null
      : { field: 'web_push_keys', text: 'Only a browser has these keys. Leave them out for a phone.' };
  }
  if (!isBrowserService(push_address)) {
    return { field: 'push_address', text: "The endpoint of the browser's push subscription." };
  }
  // RFC 8291: a point of P-256 that is not compressed, and 16 bytes.
  const point = bytesOf(keys?.p256dh ?? '');
  const isWhole = point?.length === 65 && point[0] === 4 && bytesOf(keys?.auth ?? '')?.length === 16;
  return isWhole
    ? null
    : { field: 'web_push_keys', text: "The two keys of the browser's push subscription, as it gives them." };
}
