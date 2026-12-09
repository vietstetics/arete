// npm run validation:exercise-coverage [-- --json]
// Every exercise in the logger → its tracking profile (docs/exercise-tracking-registry.md) and what the
// camera measures today. Exits 1 if any exercise has no profile.
import { loggerExerciseNames } from './lib/logger-exercises.mjs';
import { coverageRows, coverageSummary } from '../features/velocity/services/trackingCoverage.js';
import { REGISTRY_VERSION } from '../features/velocity/data/trackingRegistry.js';

const rows = coverageRows(loggerExerciseNames());
if (process.argv.includes('--json')) { console.log(JSON.stringify({ version: REGISTRY_VERSION, rows }, null, 2)); process.exit(rows.some((r) => r.status === 'no-profile') ? 1 : 0); }

const sum = coverageSummary(rows);
console.log(`Exercise tracking registry ${REGISTRY_VERSION}: ${rows.length} exercises in the logger`);
console.log(Object.entries(sum).map(([k, v]) => `${k} ${v}`).join(' · '));
const ORDER = ['no-profile', 'different-point', 'no-camera', 'matches', 'isometric', 'unsupported'];
for (const status of ORDER) {
  const list = rows.filter((r) => r.status === status);
  if (!list.length) continue;
  console.log(`\n${status} (${list.length})`);
  for (const r of list) {
    const now = r.cam?.page ? `${r.cam.mode} → ${r.cam.point}` : 'none';
    console.log(`  ${r.name.padEnd(40)} ${String(r.mode || '').padEnd(12)} measure ${String(r.primary || '').padEnd(14)} ${String(r.quantity || '').padEnd(22)} now: ${now}${r.variants ? ` · ${r.variants} variants` : ''}`);
  }
}
process.exit(sum['no-profile'] ? 1 : 0);
