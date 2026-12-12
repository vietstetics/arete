// Runs inside workouts.html (window.Fitness loaded). Seeds a believable demo lifter:
// a Push/Pull/Legs plan since 2 Nov 2026, six weeks of logged sessions, today's food, weigh-ins.
(async () => {
  const keep = localStorage.getItem('arete_session');
  localStorage.clear();
  localStorage.setItem('arete_session', keep);
  const F = window.Fitness;
  const { saveStore } = await import('./features/training/repositories/planStore.js');
  const pad = (n) => String(n).padStart(2, '0');
  const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const r25 = (x) => Math.round(x / 2.5) * 2.5;
  let n = 0; const uid = () => 'd' + (++n).toString(36) + 'x';

  const S = (name, sets, repMin, repMax, rir) => ({ id: uid(), name, sets, repMin, repMax, rir });
  const routines = [
    { id: 'r-push', name: 'Push', exercises: [S('Bench Press', 3, 5, 8, 1), S('Overhead Press', 3, 6, 10, 1), S('Incline Bench', 2, 6, 10, 1), S('Lateral Raise', 3, 10, 15, 0), S('Tricep Pushdown', 2, 10, 12, 0)] },
    { id: 'r-pull', name: 'Pull', exercises: [S('Lat Pulldown', 3, 6, 10, 1), S('Cable Row', 3, 8, 12, 1), S('Face Pull', 2, 12, 15, 0), S('Barbell Curl', 2, 8, 12, 0), S('Hammer Curl', 2, 10, 12, 0)] },
    { id: 'r-legs', name: 'Legs', exercises: [S('Squat', 3, 4, 6, 1), S('Romanian Deadlift', 3, 6, 10, 1), S('Leg Press', 2, 8, 12, 1), S('Leg Curl', 2, 10, 12, 0), S('Calf Raise', 3, 10, 15, 0)] },
  ];
  const start = '2026-11-02';
  saveStore({ versions: [{ planId: 'plan-ppl', splitId: 'ppl', name: 'Push / Pull / Legs', mode: 'weekly', rotation: 'continue', days: [1, 2, 3, 4, 5, 6], assignments: {}, startDate: start, routines, id: 'pv-1', effectiveFrom: start, createdAt: Date.parse('2026-11-01T10:00:00') }] });

  // kg at week 0 and the weekly gain
  const LOAD = { 'Bench Press': [82.5, 1.25], 'Overhead Press': [50, 0.6], 'Incline Bench': [67.5, 1], 'Lateral Raise': [10, 0.3], 'Tricep Pushdown': [32.5, 0.8],
    'Lat Pulldown': [72.5, 1.2], 'Cable Row': [70, 1.2], 'Face Pull': [25, 0.5], 'Barbell Curl': [35, 0.6], 'Hammer Curl': [16, 0.4],
    'Squat': [115, 2], 'Romanian Deadlift': [100, 1.8], 'Leg Press': [180, 5], 'Leg Curl': [45, 1], 'Calf Raise': [80, 1.5] };
  const workouts = [];
  const today = '2026-12-12';
  const skip = new Set(['2026-11-14', '2026-11-26']); // two missed days, like real life
  let idx = 0;
  for (let d = new Date(start + 'T12:00:00'); key(d) < today; d.setDate(d.getDate() + 1)) {
    const k = key(d), wd = d.getDay();
    if (wd === 0) continue;
    const r = routines[idx % 3]; idx++;
    if (skip.has(k)) continue;
    const week = Math.floor((new Date(k) - new Date(start)) / (7 * 864e5));
    const t0 = Date.parse(k + 'T17:40:00');
    let t = t0 + 6 * 60e3;
    const exercises = r.exercises.map((x) => {
      const m = F.EXERCISE_MUSCLES[x.name] || { primary: [], secondary: [] };
      const [base, gain] = LOAD[x.name];
      const kg = r25(base + gain * week);
      const sets = Array.from({ length: x.sets }, (_, i) => {
        t += 150e3;
        const reps = Math.max(x.repMin, x.repMax - i - ((week + i) % 2));
        return { id: uid(), type: 'working', weight: kg, unit: 'kg', reps, rpe: '', rir: i === x.sets - 1 ? x.rir : x.rir + 1, completed: true, completedAt: t };
      });
      return { id: uid(), name: x.name, primaryMuscles: m.primary, secondaryMuscles: m.secondary, targetSets: x.sets, targetReps: `${x.repMin}–${x.repMax}`, targetRir: x.rir, sets };
    });
    workouts.push({ id: 'w-' + uid(), name: r.name, startedAt: t0, completedAt: t + 120e3, date: k, status: 'completed', notes: '',
      planId: 'plan-ppl', planVersionId: 'pv-1', routineId: r.id, scheduledFor: k, exercises });
  }
  localStorage.setItem('jarvis_workouts', JSON.stringify(workouts));

  // Food: today so far, plus a few earlier days.
  const E = (meal, name, serving, qty, kcal, protein, carbs, fat, time) => ({ id: uid(), foodId: 'demo-' + uid(), name, meal, time, qty, serving, kcal, protein, carbs, fat });
  const todayFood = [
    E('breakfast', 'Greek yoghurt, 2% fat', '200 g', 1, 146, 20, 8, 4, '07:45'),
    E('breakfast', 'Rolled oats', '60 g', 1, 228, 8, 39, 4, '07:45'),
    E('breakfast', 'Blueberries', '100 g', 1, 57, 1, 14, 0, '07:45'),
    E('lunch', 'Chicken breast, grilled', '200 g', 1, 330, 62, 0, 7, '12:30'),
    E('lunch', 'White rice, cooked', '250 g', 1, 325, 7, 71, 1, '12:30'),
    E('lunch', 'Olive oil', '1 tbsp', 1, 119, 0, 0, 14, '12:30'),
    E('snacks', 'Whey protein shake', '1 scoop', 1, 120, 24, 3, 2, '16:00'),
    E('snacks', 'Banana', '1 medium', 1, 105, 1, 27, 0, '16:00'),
  ];
  const log = { [today]: todayFood };
  for (const k of ['2026-12-09', '2026-12-10', '2026-12-11']) log[k] = todayFood.map((e) => ({ ...e, id: uid() })).concat([E('dinner', 'Salmon fillet', '180 g', 1, 367, 37, 0, 23, '19:30'), E('dinner', 'Potatoes, boiled', '300 g', 1, 261, 6, 60, 0, '19:30')]);
  localStorage.setItem('jarvis_nutrition_log', JSON.stringify(log));
  localStorage.setItem('jarvis_water', JSON.stringify({ [today]: 1750 }));

  // Weigh-ins: a slow lean gain.
  const weighins = [];
  for (let d = new Date('2026-11-02T08:00:00'), i = 0; key(d) <= today; d.setDate(d.getDate() + 1), i++) {
    if (i % 2) continue;
    weighins.push({ date: key(d), kg: Math.round((81.2 + i * 0.022 + Math.sin(i * 1.7) * 0.35) * 10) / 10 });
  }
  localStorage.setItem('arete_weighins', JSON.stringify(weighins));
  return { workouts: workouts.length, last: workouts.at(-1).name, weighins: weighins.length };
})();
