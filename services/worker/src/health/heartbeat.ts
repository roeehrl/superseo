/**
 * The worker's word to a checker that is not part of the platform: a server cannot report its own death. Its
 * silence for 10 minutes pages the owner. Chapter 25 section 9.
 */
export interface HeartbeatChecker {
  /** Throws when the checker did not take it. */
  beat(): Promise<void>;
}

/** Posts to the address that the checker gave. The address is a secret, so no error holds it. */
export function createHeartbeatChecker(address: string, call: typeof fetch): HeartbeatChecker {
  const url = new URL(address);
  if (url.protocol !== 'https:') throw new Error('The address of the heartbeat checker is not https');
  return {
    async beat() {
      let status: number;
      try {
        const answer = await call(url, { method: 'POST', signal: AbortSignal.timeout(10_000) });
        await answer.body?.cancel();
        status = answer.status;
      } catch {
        throw new Error('The heartbeat checker did not answer');
      }
      if (status < 200 || status > 299) throw new Error(`The heartbeat checker answered ${status}`);
    },
  };
}
