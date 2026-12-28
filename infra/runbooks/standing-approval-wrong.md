# A standing approval released something wrong

## When this applies

- Somebody says that a post, an answer or an email should not have gone.
- A trip says it: `removed`, `complaint` or `account_warning`.
- **A page: something left under a standing approval that was not active.** That is a fault of the platform. Begin with the switch for everybody.

## What the platform does by itself

On a trip the standing approval pauses itself, a `stop` goes to the person it belongs to, and nothing more leaves under it. Its other items wait
as ordinary requests. **Without a trip the platform does not know, and goes on.**

## What you do

**1. Stop the sending, before you read anything.** One organization: "Pause all outbound work" on Control. It stops standing releases too. When
the fault may be in the release itself, or more than one organization is touched, **Server**:

```
docker compose run --rm ops call kill.outbound --on --reason 'A wrong release' --confirm
```

When that does not answer, **Mac**: `infra/deploy.sh --switch OUTBOUND off`.

**2. Find all of it, and not only what was reported.** The page of the standing approval (`standing.release_list`) lists every item that left under it,
each with its approval and its fingerprint. Placements shows where each one is now, and its draft what the eight checks and the second
reader said.

**3. Deal with each at its place.** Take a post down or correct it by hand. Write to the person whom an email reached: it cannot be taken
back, so say so and be short. Whoever asks not to be written to goes onto the do-not-contact list.

**4. Decide about the standing approval**, on its page:

| | |
|---|---|
| End it (`standing.end`) | When it should not have been given like this |
| Make it stricter (`standing.tighten`) | Lower caps, an earlier end, or a hold in minutes, so that each item can be seen before it leaves |
| Withdraw the fact (`fact.retire`), on the product's profile | When a fact was wrong. Every standing approval whose drafts rest on it pauses then (`fact_changed`) |

**5. Find what should have caught it.** Open the run of the item on RunDetail. Which of the eight checks, or the second reader, let it pass, and why?
Did it have the text that left? That case becomes a test, with this text, **before sending is turned on again** ([chapter 26](../../docs/design/26-testing.md)).

## It is over when

Each wrong item is dealt with at its place. The standing approval is ended, or made stricter and resumed by a person. The case is a test, and it passes.
Then sending goes on: "Resume outbound work" on Control, and, where you used it:

```
docker compose run --rm ops call kill.outbound --on false --reason 'Mended, and tested' --confirm
```

The first hour after it, read each item that leaves.
