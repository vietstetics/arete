// npm run validation:exercise-coverage [-- --json]
// Every exercise in the logger (and each variant) → its tracking profile (docs/exercise-tracking-registry.md)
// and what the camera plan does with it. Exits 1 if any exercise has no profile.
import { loggerExerciseNames } from './lib/logger-exercises.mjs';
import { coverageRows, coverageSummary } from '../features/velocity/services/trackingCoverage.js';
import { REGISTRY_VERSION } from '../features/velocity/data/trackingRegistry.js';

const names = loggerExerciseNames();
const rows = coverageRows(names);
const bad = rows.some((r) => r.status === 'no-profile');
if (process.argv.includes('--json')) { console.log(JSON.stringify({ version: REGISTRY_VERSION, rows }, null, 2)); process.exit(bad ? 1 : 0); }

const sum = coverageSummary(rows);
console.log(`Exercise tracking registry ${REGISTRY_VERSION}: ${names.length} exercises in the logger, ${rows.length} exercise/variant setups`);
console.log(Object.entries(sum).map(([k, v]) => `${k} ${v}`).join(' · '));
for (const status of ['no-profile', 'reps-only', 'no-camera', 'speed', 'isometric', 'unsupported']) {
  const list = rows.filter((r) => r.status === status);
  if (!list.length) continue;
  console.log(`\n${status} (${list.length})`);
  for (const r of list) {
    const n = r.variantLabel ? `${r.name} · ${r.variantLabel}` : r.name;
    const cam = r.ex ? `camera ${r.ex} → ${r.measured}` : r.why || '';
    console.log(`  ${n.padEnd(52)} measure ${String(r.target || '').padEnd(14)} ${String(r.quantity || '').padEnd(22)} ${cam}`);
  }
}
process.exit(bad ? 1 : 0);
