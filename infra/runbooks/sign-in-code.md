# The broker could not enter a sign-in code

## When this applies

A session that should have signed in by itself is a hand-off, though the account has an authenticator secret or the mail rule.

## What the platform does by itself

The session waits for you as every hand-off does: a `stop` at once, 60 minutes, three tries. A new kind of challenge at the sign-in also pauses the standing approvals of that
account (`account_warning`).

## What you do

1. Take the hand-off, and look what the site asks. Type the code yourself, and hand it back.
2. By what you saw:

   | | |
   |---|---|
   | It refused the right kind of code | The secret is an old one: set up the authenticator at the site anew, and enter the new secret on Accounts, for the cloud and for the runner. Both have their own |
   | The code came by email, and was not found | The site writes another mail than the rule knows. Correct the sender or the words of the rule on Accounts |
   | It asks for something else now: a CAPTCHA, a device, an SMS | No setting helps. It stays a hand-off |

3. **It happens again for this account.** An admin sets the source of its codes to "none", on Accounts (`account.code_source_set`). Every sign-in there is then a hand-off, and nothing is
   tried that makes the site suspicious.
4. Read the site's messages to the account: a warning there matters more than the code. When there is one, let the account rest.

## It is over when

The next sign-in of that account ends well, by itself or by you, and you have resumed the standing approvals that paused for it.
