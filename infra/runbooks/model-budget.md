# A model budget runs out

## When this applies

- The notice at 80%, and then runs that end as `stopped_budget`.
- A page: spending in the last hour is over three times the usual.

## What the platform does by itself

- Runs under that budget stop, and give what they have, marked as partial.
- 5% is kept back, so that replies are still sorted and a text of your own is still checked.
- Nothing that was approved is held back: sending costs no model call.
- A day's budget begins again at midnight in the organization's time zone. The budget of a standing approval is its own: when it is spent, the
  standing approval pauses itself (`budget`) and waits for a person.

## What you do

1. **After the page, first look for a loop.** On Runs order by cost. One run that spent far more than others of its kind, or one agent with run after
   run, is no busy day. Stop it: "Stop" on the run, or all agents of the organization, **Server**:

   ```
   docker compose run --rm ops call kill.org_agents --org_id <id> --on --reason 'Spending' --confirm
   ```

   Read the run. Then look at the route of its task: a dear model where a small one is meant is a wrong route.

   ```
   docker compose run --rm ops read model.route_get --task <task, such as drafter.write>
   docker compose run --rm ops call model.route_rollback --task <task> --confirm
   ```

2. **Which budget is it?** The organization's, on Control: the ledger there says which agent and which task. Or the platform's own at the provider:

   ```
   docker compose run --rm ops read provider.list
   ```

3. **A normal busy day.** An admin raises the day's budget on Control. For the platform's own, in millionths of a dollar, here $40 a day:

   ```
   docker compose run --rm ops call provider.budget_set --provider anthropic --day_budget_micros 40000000 --confirm
   ```

   Or let it be until midnight. Nothing breaks.
4. A standing approval that paused for its budget is given a new one or ended, on its page.

## It is over when

The budget is raised or the day has turned, and the agents that supervise have started the stopped runs again. An hour's spending is back at
the usual on the dashboard "Models and what they cost".
