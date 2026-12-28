# "Runs alone until" is wrong

## When this applies

- Work stopped before the date that Today showed.
- A `stop` named a first stop that is not real.
- The alert that `runway.compute` has not run.

## What the platform does by itself

The date is worked out again after every event that can move it, and once a day. An old one corrects itself. **Nothing is sent and nothing is held
back because of this number**: it only informs. So there is no hurry.

## What you do

1. Read the parts of it, on Today or as `queue.runway_get` for the product: its streams, the date of each, and what stops first.
2. The date of a stream is the earliest of five. Find the one that is wrong:

   | It ends when | Where the truth is |
   |---|---|
   | The standing approval that it runs under ends | StandingApprovalDetail |
   | Its planned items have no approval left | ProductPlan |
   | Its budget is spent | Control |
   | A connection or a sign-in that it needs lapses | Connections, Accounts. **Most often this one: a connection with no known end** |
   | A decision keeps waiting and holds it up | `decision.list`, or the item on Today |

3. The product's date is the earliest of its running streams. The first stop of the organization is the earliest of its products, and "Runs alone
   until" the latest.
4. Mend the record that is wrong, such as by "Check" on the connection. The date follows within minutes.
5. The job does not run. **Server:**

   ```
   docker compose run --rm ops read job.list --kind runway.compute
   docker compose run --rm ops read job.schedule_list
   ```

   Then it is [A queue backs up](queue-backs-up.md).
6. A false `stop` that went out is answered with "Leave it until", and the case becomes a test.

## It is over when

`queue.runway_get` agrees with the five, and the job has run at its hour.
