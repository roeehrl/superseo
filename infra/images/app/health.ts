/** The health check of the three programs that stay: whether this container's own server answers that it is ready. */
const path = process.argv[2] ?? '/readyz';
const answer = await fetch(`http://127.0.0.1:8080${path}`, { signal: AbortSignal.timeout(4_000) }).catch(
  () => null,
);
process.exitCode = answer?.ok ? 0 : 1;
