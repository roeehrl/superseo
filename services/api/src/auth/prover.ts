/**
 * Who someone is, proved. The rest of the platform sees this interface and never the library behind it, so
 * the library can be replaced (chapter 00 section 2). A prover keeps no account and no session: those are
 * ours, in ./sessions.ts.
 */

/** What a completed sign-in proves about a person. */
export interface Proof {
  readonly method: 'google' | 'email_link';
  /** In small letters. */
  readonly email: string;
  /** Empty when the way in does not say it. */
  readonly name: string;
  readonly google: null | {
    readonly sub: string;
    /** Google itself runs the mailbox, so its word about the address is good today. */
    readonly runs_mailbox: boolean;
  };
}

/** Headers of the kind `set-cookie` that go to the browser as they are. */
export type SetCookies = readonly string[];

export type GoogleOutcome =
  | { readonly ok: true; readonly proof: Proof; readonly carried: string; readonly cookies: SetCookies }
  | {
      readonly ok: false;
      /** The key of the reason, as Google or the library gave it. */
      readonly error: string;
      readonly detail: string | null;
      /** Null when the browser does not hold what was started: nothing about the start is known. */
      readonly carried: string | null;
      readonly cookies: SetCookies;
    };

export interface Prover {
  /** `carried` comes back with the outcome. The browser holds it and can neither read nor change it. */
  startGoogle(carried: string): Promise<{ url: string; cookies: SetCookies }>;
  /** `url` is the whole address Google sent the browser to, `cookie` the header of that request. */
  finishGoogle(url: string, cookie: string): Promise<GoogleOutcome>;
  /** Keeps a link for an address. `token` is what the link carries: only its hash is kept. */
  keepLink(email: string, token: string): Promise<void>;
  /** Uses a link up. Undefined for one that is unknown, used or past its time. */
  useLink(token: string): Promise<Proof | undefined>;
}
