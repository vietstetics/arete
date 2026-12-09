// The algorithm version: a hash of the tracking code's source files, so any change to how reps are found
// or speed is measured gives a new version by itself (no number to remember to bump). The camera page
// fetches the same files and hashes them in the browser, so a live recording and a replay on the laptop
// name the same version when the code is the same.

export const ALGORITHM_FILES = [
  'features/standard/services/liftFeatures.js',
  'features/standard/services/liftTrackers.js',
  'features/standard/services/liftSession.js',
  'features/standard/services/repEngine.js',
  'features/standard/services/velocity.js',
  'features/validation/replay.js',
  // Which point each exercise is measured at (VBT 2.0): a change here is a change in what is measured.
  'features/velocity/data/trackingRegistry.js',
  'features/velocity/services/cameraPlan.js',
];

/** readText(path) → file text. Line endings are normalised so Windows and phone copies hash alike. */
export async function algorithmVersion(readText) {
  const parts = [];
  for (const f of ALGORITHM_FILES) parts.push(`${f}\n${String(await readText(f)).replace(/\r\n/g, '\n')}`);
  const bytes = new TextEncoder().encode(parts.join('\n\u0000\n'));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return 'alg-' + [...h.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** In the browser: fetch the files from the same site. null if any is unreachable (offline, cached page). */
export async function browserAlgorithmVersion(base = '') {
  try { return await algorithmVersion(async (f) => { const r = await fetch(`${base}${f}`, { cache: 'no-store' }); if (!r.ok) throw new Error(f); return r.text(); }); }
  catch { return null; }
}
