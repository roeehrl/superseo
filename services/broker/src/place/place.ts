/**
 * What differs between the cloud and a person's machine: whose sessions it takes, where the profiles and their keys
 * are, who opens a sealed secret, and what becomes of a film. Everything else of this program is the same in both.
 * The composition root makes one, and nothing else asks which it is.
 */
import type {
  BrokerAsks,
  Dialer,
  Handlers,
  Holds,
  KeyPair,
  MachineAbout,
  PinnedPassKey,
  SessionToOpen,
  Welcome,
} from '@superseo/browser-protocol';

export interface VaultEntry {
  readonly id: string;
  readonly kind: 'password' | 'totp_seed';
  readonly origin: string;
  /** The value, at the moment of typing. It is kept nowhere. */
  open(): Promise<string>;
}

export interface ProfileFile {
  /** The full path on the volume. */
  readonly path: string;
  /** 32 bytes, asked for at each use and forgotten after it. */
  key(): Uint8Array | Promise<Uint8Array>;
}

export interface Film {
  readonly recording_id: string;
  readonly session_id: string;
  /** In the session's own directory, which is gone afterwards. */
  readonly path: string;
  readonly content_type: 'video/webm';
  readonly size_bytes: number;
}

/** What the platform asks about what lies here. The cloud has profiles alone, and refuses the rest. */
export type OwnHandlers = Pick<
  Handlers<BrokerAsks>,
  | 'recording_read'
  | 'vault_set'
  | 'vault_remove'
  | 'profile_reset'
  | 'recording_delete'
  | 'update'
  | 'revoked'
>;

/** What the broker knows of itself, and no place has to say. */
export type Measured = 'health' | 'sessions_most' | 'is_draining';

export interface Place {
  readonly dialer: Dialer;
  /** The Ed25519 pair that it proves itself with, and the public half that secrets are sealed to. */
  readonly identity: KeyPair;
  readonly sealing_key: Uint8Array;
  /** The keys whose passes it takes, from its enrolment or its configuration and never from the line. */
  readonly pass_keys: readonly PinnedPassKey[];
  /** The platform's keys changed, and one that was trusted vouched for the next. Called when they differ. */
  passKeysChanged?(keys: readonly PinnedPassKey[]): void;
  /** The one-time code of a machine that is not enrolled yet. */
  readonly enroll_code?: string;
  /** Read at each dial-in. The broker adds what it measures. */
  about(): Omit<MachineAbout, Measured>;
  /** More values for the health of the machine, at most ten. */
  health?(): MachineAbout['health'];
  /** What lies here and the platform may have removed meanwhile. */
  holds(): Holds;
  /** Whom a pass has to name to be taken here. Null: nobody knows yet, so none is. */
  audience(): string | null;
  /** The machine's own list of sites, which no pass widens. Null: it has none. */
  sites(): readonly string[] | null;
  /** The dial-in was taken. Called before any question of the platform is answered. */
  welcomed(welcome: Welcome): void;
  /** Where the profile of the session is. Null: the session has none. Throws when its key does not open. */
  profile(open: SessionToOpen): ProfileFile | null;
  vault(open: SessionToOpen): readonly VaultEntry[];
  /** A code that came by mail, sealed to this machine for this session. */
  mailedCode(sealed: string, session_id: string): string;
  /** Takes the film before its directory goes. `upload` puts it where the platform says. */
  keepFilm(film: Film, upload: () => Promise<void>): Promise<void>;
  /** After `revoked`, the sessions are gone already when it is called. */
  readonly own: OwnHandlers;
}
