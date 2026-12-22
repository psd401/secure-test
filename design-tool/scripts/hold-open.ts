// Keeps a one-off task alive while a laptop forwards a port through it:
//   infra/scripts/query-aurora.sh starts one, tunnels psql to the cluster
//   through it, and stops it on exit (infra/README.md "Ad-hoc psql from a
//   laptop").
//
// It opens no connection and listens on nothing. The task ends by itself
// after the given minutes (default 15, at most 60), so a run that was cut off
// before it could stop its task leaves nothing behind for long.
const raw = process.argv[2] ?? "15";
const minutes = Number(raw);
if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
  console.error(`hold-open: minutes must be a whole number from 1 to 60, got "${raw}"`);
  process.exit(2);
}
// As the container's PID 1, node gets no default SIGTERM action, and without
// this `aws ecs stop-task` would wait out its 30 s before killing it.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => process.exit(0));
}
console.log(`hold-open: up for ${minutes} min`);
setTimeout(() => process.exit(0), minutes * 60_000);

export {};
