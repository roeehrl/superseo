# The runner goes offline

## When this applies

- "Offline" on Accounts and on AdminRunners.
- Accounts that moved say "in the cloud: runner offline since ...". Tasks of the others say "waits for the runner".

## What the platform does by itself

- After 5 minutes signed-in work goes on in the cloud, for each account that has a cloud profile and within the 2 sessions there. No profile
  moves: the one in the cloud is another, made by its own sign-in.
- Accounts set to "Runner only", or without a cloud profile, wait. A session that was running fails, and its task is tried again.
- Tasks by hand, and all that needs no browser, go on.

## What you do

Nothing at once, for accounts that work in the cloud. Then, **on the Mac mini**:

1. Is it on, and is it on the internet? After a power cut it starts by itself, and the machine inside with it.
2. The machine, and the runner in it:

   ```
   limactl list
   limactl start superseo
   limactl shell superseo sudo superseo-runner status
   limactl shell superseo sudo superseo-runner logs
   ```

3. `status` says what is wrong. The table "When something is wrong" in [services/broker/README.md](../../services/broker/README.md) has each sentence.
   Most often:

   ```
   limactl shell superseo sudo superseo-runner start
   ```

   After an update that did not stay: `limactl shell superseo sudo superseo-runner retry`.
4. Every runner is offline at once: then it is the server. `curl -sS <RUNNER_ORIGIN>/readyz` (`https://runner.<base-domain>/readyz` by default) has to answer 200.
5. **An account waits that may not wait**: sign it in in the cloud, on Accounts. **The machine is gone for long**: revoke it on Accounts, set up another
   by part 14 of [FIRST-SETUP.md](../FIRST-SETUP.md), and sign in to each account there again.
6. Meanwhile look at the challenges of the cloud profiles on Accounts. A site that asks for a proof at each visit does not like the address of
   the server: let that account wait.

## It is over when

Accounts says "online", and the queue of the runner is empty. New sessions start on the runner again by themselves. A session that was cut
after its cookies had changed begins with a fresh sign-in, as a hand-off to you.
