# A model provider is down

## When this applies

- The alert says that a provider fails, or that calls go to the second in the row.
- On AdminAI the fallbacks rise. Runs wait as "no model".

## What the platform does by itself

- The pair of provider and model is marked down for 60 seconds at a time, and routes skip it. Runs go on with the next pair.
- A task with no other pair waits as "no model", and is tried every 5 minutes for 6 hours.
- **Nothing leaves under a standing approval**: the second reader is never moved to the provider that wrote the text. Those
  items wait. A person can still approve one at a time.

## What you do

1. Look which one it is, and whether it is us. **Server:**

   ```
   docker compose run --rm ops read provider.list
   docker compose run --rm ops call provider.check --provider anthropic
   docker compose run --rm ops call provider.check --provider gemini
   ```

   "The key was refused" is not an outage: make a new key at the provider, and set it. Paste it, press Enter, then Ctrl-D:

   ```
   docker compose run --rm ops call provider.key_set --provider <anthropic or gemini>
   ```

   A budget or an allowance that is used up is the runbook [A model budget runs out](model-budget.md).
2. Read the provider's own page: status.claude.com, or Google's status page for the Gemini API.
3. When it lasts longer than half an hour, turn the provider off, so that nothing waits on it. The first line says how many routes it is
   about:

   ```
   docker compose run --rm ops call provider.disable --provider <anthropic or gemini>
   docker compose run --rm ops call provider.disable --provider <anthropic or gemini> --reason 'Its status page says so' --confirm
   ```

4. Look which tasks have only this provider. They wait, whatever you do:

   ```
   docker compose run --rm ops read model.task_list --show all
   ```

5. Reviews now run on the writer's provider, and the trace of a run shows it. Read the next drafts with more care.

## It is over when

The check passes, and you turned the provider on again:

```
docker compose run --rm ops call provider.check --provider <anthropic or gemini>
docker compose run --rm ops call provider.enable --provider <anthropic or gemini> --confirm
```

Waiting runs go on by themselves. On Runs none says "no model" any more, and items of standing approvals leave again.
