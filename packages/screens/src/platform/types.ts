/** Minimal socket interface returned by `platform.openSocket`. */
export interface LiveSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'error' | 'close', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { readonly data: unknown }) => void): void;
}

export type OpenSocket = (url: string, protocol: string) => LiveSocket;

/** What each platform module gives. The file of the same name in `web/` and in `native/` gives exactly this. */

/** `GET /config.json` on the web, and the build's own `extra` on a phone. */
export interface RunConfig {
  /** The origin of the API, with no slash at the end. */
  readonly apiOrigin: string;
  /** The public half of the key that web push is signed with. Null: this deployment has none. */
  readonly webPushKey: string | null;
  /** The payment provider's public page to cancel a purchase, read from `GET /products/me`. Null: nothing is sold yet. */
  readonly cancelUrl: string | null;
}

/** Text that a tab keeps until it is closed, a reload included. A phone keeps it until the app ends. */
export interface TabStore {
  get(name: string): string | null;
  set(name: string, value: string): void;
  remove(name: string): void;
}

/**
 * Text that a browser keeps for its next tab too, until the person signs out. Only what the design keeps "on the
 * device" goes here, and never the content of a record. Null on a phone, where nothing of the kind exists.
 */
export interface DeviceStore extends TabStore {
  /** Everything in it, at sign-out. */
  clear(): void;
}

/** What a phone keeps for the next opening with no connection. Null in a browser: nothing is left on a computer. */
export interface KeptStore {
  read(name: string): Promise<string | null>;
  /** Whole or not at all: a write that is cut short leaves what was there. */
  write(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Everything at once, at sign-out and at a switch of organization. */
  clear(): Promise<void>;
}

/**
 * The other tabs of this browser share its session, and so the organization that it is in. Told that something about
 * it changed, each asks the server where it is now. A phone has no other tab.
 */
export interface Tabs {
  tell(): void;
  onTold(work: () => void): () => void;
}

export type SecretName = 'session' | 'link_key';

/** The store of the system for secrets. Null in a browser, whose session is a cookie that no script can read. */
export interface SecretStore {
  read(name: SecretName): Promise<string | null>;
  write(name: SecretName, value: string): Promise<void>;
  clear(name: SecretName): Promise<void>;
}

/** `none`: the phone has no lock to open, so nothing proves who holds it. */
export type Unlocked = 'yes' | 'no' | 'none';

export interface Unlocker {
  /** Whether a yes on this platform waits for it. Chapter 24 section 4: on a phone. */
  readonly needed: boolean;
  unlock(reason: string): Promise<Unlocked>;
}

export interface PushRegistration {
  readonly kind: 'ios' | 'android' | 'web';
  readonly name: string;
  readonly push_address: string;
  readonly web_push_keys?: { readonly p256dh: string; readonly auth: string };
}

/** The names of the two channels, as the settings of an Android phone show them. */
export interface PushWords {
  readonly stop: string;
  readonly needs_you: string;
}

export type PushPermission = 'yes' | 'no' | 'not_asked' | 'impossible';

export interface Push {
  /** `impossible` also where this installation has no key to sign a push for a browser with. */
  permission(config: RunConfig): Promise<PushPermission>;
  /**
   * Asks the person where they were not asked, and gives this device's address, or null when they said no.
   * It throws where they said yes and the push service gave no address.
   */
  register(config: RunConfig, words: PushWords): Promise<PushRegistration | null>;
  /** The link of the notice that a person pressed: the one that opened the app, and each one after it. */
  onOpened(opened: (link: string) => void): () => void;
  /** Ends it on this device, at sign-out. */
  forget(): Promise<void>;
}

export interface Picked {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
  /** PUTs the bytes to the address that `file.upload_start` gave. */
  send(address: string, headers: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<void>;
}

/** A file at an address that the server gave, or one whose text was made in the page, such as a list on it. */
export type FileToSave = { readonly name: string; readonly contentType: string } & (
  | { readonly link: string }
  | { readonly text: string }
);

export interface Files {
  measureFolder?(): Promise<{ bytes: number; files: number } | null>;
  /** Null when the person chose nothing. */
  pick(contentTypes: readonly string[]): Promise<Picked | null>;
  /** Saves on a computer, and offers what a phone can do with it. */
  save(file: FileToSave): Promise<void>;
}

/** What came back from Google by way of the API. Null: the person closed the page. */
export type GoogleBack =
  | { readonly code: string; readonly verifier: string }
  | { readonly error: string; readonly detail: string | null; readonly retryAt: string | null };

export interface SignInWay {
  /** `browser`: the page leaves and comes back with a cookie. `phone`: the system browser gives back a code. */
  readonly kind: 'browser' | 'phone';
  /** Leaves this page for Google's. Only for `browser`. */
  leaveFor(address: string): void;
  /** Only for `phone`. */
  withGoogle(apiOrigin: string): Promise<GoogleBack | null>;
}

export interface Life {
  /** Null: the platform does not say, and only a call can tell. */
  isOnline(): boolean | null;
  /** The connection is back, or the person is: the moment to try again at once. */
  onBack(back: () => void): () => void;
  /** Called when the platform says that the connection is there or gone. */
  onChange(changed: () => void): () => void;
  /** Whether the page or the app is in front of the person. */
  isSeen(): boolean;
}

export interface Device {
  readonly name: string;
  /** The locales the person set, the first one first. */
  readonly locales: readonly string[];
  readonly timeZone: string;
}

export interface Outside {
  /** Opens an address that is not ours, without telling it where the person came from. */
  open(address: string): Promise<void>;
  /** Leaves this page for an external address in the same tab on web, or the system browser on native. */
  go(address: string): Promise<void>;
  /** Asks before the tab closes, while `ask` answers true. */
  beforeLeaving(ask: () => boolean): () => void;
  /** The name of the page in the tab and in the history. A phone shows it in its own header. */
  setTitle(title: string): void;
  /** To the title of a page that was just opened, for whoever hears the page or moves by keyboard. */
  focusTitle(): void;
  /** Starts the page again, for a part of it that an update of the app took away. */
  reload(): void;
}

/** The deployment does not say where its API is. */
export class ConfigFault extends Error {
  constructor(cause?: unknown) {
    super('The address of the API is not known', { cause });
    this.name = 'ConfigFault';
  }
}

export function readOrigin(value: unknown): string {
  if (typeof value !== 'string' || !URL.canParse(value)) throw new ConfigFault();
  const { protocol, origin } = new URL(value);
  if (protocol !== 'https:' && protocol !== 'http:') throw new ConfigFault();
  return origin;
}
