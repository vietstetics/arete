// The exercise names the workout logger offers under "Add exercise" (workouts.html renderExList):
// js/fitness.js's built-in library (EXERCISE_NAMES) plus the machine database's exercises (NEW_EXERCISES).
// The user's own custom names live only on their phone and are not included. Node-only (reads files).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NEW_EXERCISES } from '../../features/machines/data/exercises.js';

export function loggerExerciseNames() {
  const src = readFileSync(fileURLToPath(new URL('../../js/fitness.js', import.meta.url)), 'utf8');
  const win = {}, store = { getItem: () => null, setItem() {}, removeItem() {} };
  new Function('window', 'localStorage', 'document', src)(win, store, undefined);
  const F = Object.values(win).find((v) => v && Array.isArray(v.EXERCISE_NAMES));
  if (!F) throw new Error('js/fitness.js no longer exposes EXERCISE_NAMES');
  return [...new Set([...F.EXERCISE_NAMES, ...Object.keys(NEW_EXERCISES)])].sort((a, b) => a.localeCompare(b));
}
