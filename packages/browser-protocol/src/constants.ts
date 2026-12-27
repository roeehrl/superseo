/** What both ends know before they speak. Chapter 04 section 7, chapter 24 sections 10 and 11. */

/** Raised when a message changes so that the other end would misread it. The two ends have to agree on it. */
export const protocolVersion = 1;
export const subprotocol = `superseo.browser.v${protocolVersion}`;

/** Where each one dials in, on the runners' address of the main server. */
export const dialPaths = { runner: '/runner', broker: '/broker' } as const;
export type Dialer = keyof typeof dialPaths;

/** The largest message, in bytes: one picture of 3 MB in base64 and what stands around it. */
export const messageBytesMost = 6 * 1024 * 1024;
/** One piece of a recording that is pulled from a runner. */
export const recordingPieceBytes = 256 * 1024;

export const timing = {
  /** The whole dial-in has to be over by then. */
  dial_in_ms: 10_000,
  /** The server asks for a sign of life so often. */
  beat_ms: 10_000,
  /** With nothing from the other side for so long, the socket is dead whatever the network says. */
  silence_ms: 30_000,
  /** The waits before the next try after a drop. The last one repeats. A third is added or taken at random. */
  reconnect_ms: [500, 1_000, 2_000, 4_000, 8_000, 15_000],
  /** An answer is waited for so long when the message says nothing else. */
  answer_ms: 30_000,
} as const;

/** The limits of one session that the broker holds: chapter 22 section 2 and chapter 21 section 14. */
export const sessionLimits = {
  actions_most: 60,
  working_ms: 15 * 60_000,
  no_progress_ms: 3 * 60_000,
  /** A page that does not answer for so long is dead, and the session is closed. */
  dead_page_ms: 3 * 60_000,
  code_tries_most: 2,
} as const;

/** The live view: 5 pictures a second at most, one on its way at a time, the newest first. */
export const liveLimits = { frames_per_second: 5, width_most: 1280, quality: 60 } as const;

/** Why a socket was closed, as its code. A dialer reads from it whether it may come back. */
export const closeCodes = {
  /** The server restarts. Dial in again. */
  going_away: 1001,
  /** Not this protocol, or not a message of it. */
  bad_message: 4400,
  /** The proof, the code or the key was not good. Trying again changes nothing. */
  refused: 4401,
  /** The runner was revoked: it keeps nothing and does not come back. */
  revoked: 4403,
  /** The dial-in took too long, or the other side fell silent. */
  too_slow: 4408,
  /** The same identity dialled in again, and the newer connection is the one that counts. */
  replaced: 4409,
  /** The platform cannot serve now. Dial in again. */
  not_now: 4503,
} as const;
